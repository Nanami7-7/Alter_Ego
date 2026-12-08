"""Build Anya's stationary TV layer and mobile character matte.

Originals and both segmentation models stay outside this repository.
Run with --source D:/MyWeb/OpenAnime --model /path/to/u2netp.onnx
--anime-model /path/to/isnetis.onnx. Model inference runs only during generation.
Use --mobile-only to refine the cutout without re-encoding the desktop room.
The mobile H.264 packs RGB above a greyscale alpha mask for browser compatibility.
"""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import warnings

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
CROP = (350, 230, 1440, 1080)
WIDTH, HEIGHT = 768, 600


class CharacterMatte:
    """Combine anime and general segmentation with the observed empty set."""

    def __init__(self, model, anime_model, reference):
        options = ort.SessionOptions()
        options.intra_op_num_threads = 4
        self.session = ort.InferenceSession(
            str(model), sess_options=options, providers=["CPUExecutionProvider"]
        )
        self.anime_session = ort.InferenceSession(
            str(anime_model), sess_options=options, providers=["CPUExecutionProvider"]
        )
        self.input_name = self.session.get_inputs()[0].name
        self.anime_input_name = self.anime_session.get_inputs()[0].name
        self.mean = np.array([.485, .456, .406], np.float32)
        self.std = np.array([.229, .224, .225], np.float32)
        self.neighborhood = np.ones((25, 25), np.uint8)
        margin = np.ones((29, 29), np.uint8)
        left, top, right, bottom = CROP
        frames, clear = [], []
        sample_times = sorted(set(
            [round(float(time), 2) for time in np.arange(0, 4.96, .25)]
            + [3.4, 4.6, 4.95]
        ))
        for index, time in enumerate(sample_times):
            rgb = reference(time)[top:bottom, left:right]
            general, anime = self.predict(rgb)
            prediction = np.maximum(general, anime)
            frames.append(rgb)
            clear.append(cv2.dilate((prediction > .035).astype(np.uint8), margin) == 0)
            if (index + 1) % 5 == 0:
                print(f"Background samples: {index + 1}/{len(sample_times)}", flush=True)
        frames, clear = np.array(frames), np.array(clear)
        self.valid = np.sum(clear, axis=0) >= 3
        self.plate = np.zeros(frames.shape[1:], np.float32)
        # Never invent the always-occluded background: it resembles the dress.
        for channel in range(3):
            colors = frames[:, :, :, channel].astype(np.float32)
            colors[~clear] = np.nan
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", RuntimeWarning)
                self.plate[:, :, channel] = np.nanmedian(colors, axis=0)
        self.plate = np.nan_to_num(self.plate)
        print(f"Observed background: {self.valid.mean():.1%}", flush=True)

    def predict(self, rgb):
        inp = (cv2.resize(rgb, (320, 320)).astype(np.float32) / 255 - self.mean) / self.std
        pred = self.session.run(
            None, {self.input_name: inp.transpose(2, 0, 1)[None]}
        )[0][0, 0]
        normalized = (pred - pred.min()) / max(float(pred.max() - pred.min()), 1e-6)
        height, width = rgb.shape[:2]
        general = cv2.resize(normalized, (width, height))

        # ISNet expects RGB / 255, with aspect ratio preserved and zero padding.
        scale = 1024 / max(height, width)
        resized_width, resized_height = int(width * scale), int(height * scale)
        left, top = (1024 - resized_width) // 2, (1024 - resized_height) // 2
        inp = np.zeros((1024, 1024, 3), np.float32)
        inp[top:top + resized_height, left:left + resized_width] = (
            cv2.resize(rgb, (resized_width, resized_height)).astype(np.float32) / 255
        )
        anime = self.anime_session.run(
            None, {self.anime_input_name: inp.transpose(2, 0, 1)[None]}
        )[0][0, 0]
        anime = cv2.resize(
            anime[top:top + resized_height, left:left + resized_width], (width, height)
        )
        return general, anime

    @staticmethod
    def largest_component(mask):
        count, labels, stats, _ = cv2.connectedComponentsWithStats(mask, 8)
        if count < 2:
            raise RuntimeError("No character found in source frame")
        return (labels == 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])).astype(np.uint8)

    def accessories(self, r, g, b, prediction, hair, delta):
        near_hair = cv2.dilate(hair.astype(np.uint8), np.ones((51, 51), np.uint8)) > 0
        gold = (
            (r > 110) & (g > 80) & (b < g * .83) & (r > g * 1.07)
            & (r < g * 1.65) & near_hair & (prediction > .10)
        )
        gold[int(gold.shape[0] * .64):] = False
        # Group the pieces of each crescent before recovering the dark cone.
        # Separate small regions otherwise bite into the accessory's outer tip.
        groups = cv2.dilate(gold.astype(np.uint8), np.ones((13, 13), np.uint8))
        count, labels, _, _ = cv2.connectedComponentsWithStats(groups, 8)
        protect = np.zeros(prediction.shape, np.uint8)
        dark = (
            (np.maximum.reduce([r, g, b]) < 90)
            & (np.maximum.reduce([r, g, b]) - np.minimum.reduce([r, g, b]) < 28)
        )
        changed = ~self.valid | (delta > 12)
        for index in range(1, count):
            ring = (labels == index) & gold
            points = cv2.findNonZero(ring.astype(np.uint8))
            if points is None or len(points) < 80:
                continue
            x, y, width, height = cv2.boundingRect(points)
            if width > 145 or height > 170:
                continue
            zone = np.zeros(prediction.shape, np.uint8)
            cv2.ellipse(
                zone, (int(x + width * .45), int(y + height * .5)),
                (max(14, int(height * .88), width), max(14, int(height * .78))),
                0, 0, 360, 1, -1,
            )
            dark_count, dark_labels, _, _ = cv2.connectedComponentsWithStats(
                (dark & changed & (zone > 0)).astype(np.uint8), 8
            )
            touching = cv2.dilate(ring.astype(np.uint8), np.ones((11, 11), np.uint8)) > 0
            cone = ring.astype(np.uint8)
            for dark_index in range(1, dark_count):
                hit = dark_labels == dark_index
                if np.any(hit & touching):
                    cone[hit] = 1
            cv2.fillConvexPoly(protect, cv2.convexHull(cv2.findNonZero(cone)), 1)
        # A stationary accessory may occur in the observed plate. Its recovered
        # silhouette must survive the later background-subtraction seeds.
        return cv2.morphologyEx(protect, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0

    def __call__(self, rgb):
        general, anime = self.predict(rgb)
        prediction = np.maximum(general, anime)
        r, g, b = [rgb[:, :, i].astype(np.float32) for i in range(3)]
        # A stronger key removes the green screen without punching out irises.
        green = (g > r + 65) & (g > b + 65) & (g > 165)
        delta = np.max(np.abs(rgb.astype(np.float32) - self.plate), axis=2)
        cloth = (
            (np.maximum.reduce([r, g, b]) - np.minimum.reduce([r, g, b]) < 20)
            & (np.maximum.reduce([r, g, b]) < 90)
        )
        hair = (r > g * 1.15) & (b > g * .90) & (r > 115)
        skin = (r > 175) & (g > 150) & (b > 120) & (r >= g) & (g >= b)
        character = cloth | hair | skin
        local = cv2.dilate((prediction > .12).astype(np.uint8), self.neighborhood) > 0
        protect = self.accessories(r, g, b, prediction, hair, delta)
        mask = np.full(prediction.shape, cv2.GC_PR_BGD, np.uint8)
        mask[prediction > .2] = cv2.GC_PR_FGD
        mask[local & character] = cv2.GC_PR_FGD
        mask[(prediction > .90) & ((delta > 15) | ~self.valid)] = cv2.GC_FGD
        mask[local & character & (prediction > .05) & ((delta > 15) | ~self.valid)] = cv2.GC_FGD
        mask[green | (self.valid & (delta < 8))] = cv2.GC_BGD
        mask[(general < .2) & (anime < .035) & ~hair & ~skin & ~protect] = cv2.GC_BGD
        mask[protect & ~green] = cv2.GC_FGD
        mask[~(local | protect)] = cv2.GC_BGD
        mask[:2, :] = cv2.GC_BGD
        mask[:, :2] = cv2.GC_BGD
        mask[:, -2:] = cv2.GC_BGD
        cv2.setRNGSeed(0)
        cv2.grabCut(
            cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), mask, None,
            np.zeros((1, 65)), np.zeros((1, 65)), 3, cv2.GC_INIT_WITH_MASK,
        )
        hard = self.largest_component(
            ((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD)).astype(np.uint8)
        )
        # Repair tiny enclosed pinholes without filling finger or arm gaps.
        count, holes, stats, _ = cv2.connectedComponentsWithStats(1 - hard, 8)
        height, width = hard.shape
        for index in range(1, count):
            x, y, w, h, area = stats[index]
            if area > 256 or x == 0 or y == 0 or x + w >= width or y + h >= height:
                continue
            hole = holes == index
            if (character & ~green)[hole].mean() > .7:
                hard[hole] = 1
        # Discard thin dark TV edges, keeping light hair tips and fingertips.
        distance = cv2.distanceTransform(hard, cv2.DIST_L2, 5)
        light = cv2.dilate((hair | skin).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
        thick = cv2.dilate(
            ((distance > 2.2) | light | protect).astype(np.uint8), np.ones((3, 3), np.uint8)
        ) > 0
        hard[~thick] = 0
        hard = self.largest_component(hard)
        alpha = cv2.GaussianBlur(hard.astype(np.float32), (3, 3), .55)
        return cv2.resize(alpha, (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--model", type=Path, required=True, help="General U2Netp ONNX model")
    parser.add_argument("--anime-model", type=Path, required=True, help="SkyTNT ISNet anime ONNX model")
    parser.add_argument("--ffmpeg", default=shutil.which("ffmpeg"))
    parser.add_argument("--mobile-only", action="store_true")
    parser.add_argument("--review-dir", type=Path, help="Optional masks and sampled composites, outside the website")
    args = parser.parse_args()
    if not args.ffmpeg:
        import imageio_ffmpeg
        args.ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    source = args.source / "阿尼亚喜欢这个.mp4"
    out = ROOT / "src/assets/home-intro/openers"
    base = [args.ffmpeg, "-hide_banner", "-loglevel", "error"]
    if args.review_dir:
        args.review_dir.mkdir(parents=True, exist_ok=True)

    def reference(time):
        data = subprocess.check_output(base + ["-ss", str(time), "-i", str(source), "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
        return np.frombuffer(data, np.uint8).reshape(1080, 1920, 3)

    cv2.setNumThreads(4)
    matte = CharacterMatte(args.model, args.anime_model, reference)
    left, top, right, bottom = CROP
    with tempfile.TemporaryDirectory(prefix="ae-anya-") as temp:
        temp = Path(temp)
        reader = subprocess.Popen(base + ["-i", str(source), "-vf", "fps=30", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
        writer = subprocess.Popen(base + ["-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{WIDTH}x{HEIGHT*2}", "-r", "30", "-i", "-", "-i", str(source), "-map", "0:v", "-map", "1:a?", "-shortest", "-c:v", "libx264", "-preset", "slow", "-crf", "21", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", "-threads", "4", str(temp / "anya-character.mp4")], stdin=subprocess.PIPE)
        count, measurements = 0, []
        try:
            while True:
                data = reader.stdout.read(1920 * 1080 * 3)
                if not data:
                    break
                if len(data) != 1920 * 1080 * 3:
                    raise RuntimeError("Incomplete source frame")
                rgb = np.frombuffer(data, np.uint8).reshape(1080, 1920, 3)[top:bottom, left:right]
                alpha = matte(rgb)
                color = cv2.resize(rgb, (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA).copy()
                # Remove green spill only along fractional-alpha boundary pixels.
                edge = (alpha > .001) & (alpha < .999)
                color[:, :, 1][edge] = np.minimum(color[:, :, 1][edge], np.maximum(color[:, :, 0][edge], color[:, :, 2][edge]))
                mask = np.rint(alpha * 255).astype(np.uint8)
                writer.stdin.write(np.concatenate([color, np.repeat(mask[:, :, None], 3, axis=2)], axis=0).tobytes())
                if count == 0:
                    Image.fromarray(np.dstack([color, mask])).save(temp / "anya-character.webp", quality=85)
                if args.review_dir:
                    Image.fromarray(mask).save(args.review_dir / f"mask-{count:03}.png")
                    measurements.append({"frame": count, "foregroundPixels": int((alpha > .5).sum())})
                    if count % 15 == 0 or count == 102:
                        bg = np.array([68, 111, 134], np.float32)
                        composite = color * alpha[:, :, None] + bg * (1 - alpha[:, :, None])
                        Image.fromarray(composite.astype(np.uint8)).save(args.review_dir / f"frame-{count:03}.jpg", quality=94)
                count += 1
                if count % 15 == 0:
                    print(f"Matted {count}/150 frames", flush=True)
        finally:
            reader.stdout.close()
            writer.stdin.close()
            reader_result, writer_result = reader.wait(), writer.wait()
        if reader_result or writer_result:
            raise RuntimeError("Character encoding failed")
        names = ["anya-character.mp4", "anya-character.webp"]
        if not args.mobile_only:
            subprocess.run(base + ["-y", "-i", str(source), "-vf", "fps=30,scale=1280:720,setsar=1", "-c:v", "libx264", "-preset", "slow", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", "-threads", "4", str(temp / "anya.mp4")], check=True)
            names.append("anya.mp4")
        for name in names:
            shutil.copy2(temp / name, out / name)
            print(name, (out / name).stat().st_size, flush=True)
        if args.review_dir:
            (args.review_dir / "frames.json").write_text(json.dumps(measurements, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
