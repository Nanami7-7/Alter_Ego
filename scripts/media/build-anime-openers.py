"""Build the four green-screen intro clips. Originals stay outside the repository.

Run: python scripts/media/build-anime-openers.py --source D:/MyWeb/OpenAnime
Requires Pillow, numpy, OpenCV and FFmpeg (or imageio-ffmpeg).
Subaru stores cropped RGB and alpha side by side; the browser places the character
independently over the unchanged full-screen gate. Use --only subaru to rebuild it.
"""
from pathlib import Path
import argparse
import json
import shutil
import subprocess
import tempfile

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
# Anchor is the branch centre in the composited 1280 x 720 picture.
CLIPS = [
    dict(id="anya", file="阿尼亚喜欢这个.mp4", start=0, duration=5.04, pause=3.0, anchor=(650, 280), scale=.40, resume=True),
    dict(id="kanna", file="康娜 看电视.mp4", start=3, duration=3.367, pause=None, anchor=(550, 310), scale=.55, resume=False),
    dict(id="subaru", file="正在介绍什么的安和昴.mp4", start=0, duration=4.64, pause=None, anchor=(780, 360), scale=.625, resume=False, character=True),
    dict(id="paimon", file="PAIMON.mp4", start=0, duration=10, pause=8.76, anchor=(850, 300), scale=.625, resume=True),
]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--ffmpeg", default=shutil.which("ffmpeg"))
    parser.add_argument("--only", nargs="+", choices=[clip["id"] for clip in CLIPS])
    args = parser.parse_args()
    exe = args.ffmpeg
    if not exe:
        import imageio_ffmpeg
        exe = imageio_ffmpeg.get_ffmpeg_exe()
    output = ROOT / "src/assets/home-intro/openers"
    output.mkdir(parents=True, exist_ok=True)
    gate = np.array(Image.open(ROOT / "public/assets/images/home-truncated/floral-gate.webp").convert("RGB").resize((2048, 1152), Image.Resampling.LANCZOS))
    with tempfile.TemporaryDirectory(prefix="ae-anime-") as temp:
        for clip in CLIPS:
            if args.only and clip["id"] not in args.only:
                continue
            source = args.source / clip["file"]
            if not source.is_file():
                raise FileNotFoundError(source)
            target = output / f'{clip["id"]}.mp4'
            poster = output / f'{clip["id"]}.webp'
            inputs = ["-ss", str(clip["start"]), "-i", str(source)]
            keyed = ("fps=30,scale=1280:720,setsar=1,"
                     + ("crop=576:720:0:0," if clip.get("character") else "")
                     + "format=rgba,colorkey=0x00ff00:0.22:0.08,despill=type=green")
            if clip.get("character"):
                # H.264 works without relying on browser-specific alpha-video support.
                # Left half is the despilled character; right half is its alpha mask.
                filters = (f"[0:v]{keyed},split[rgb][a];"
                           "[rgb]format=rgb24[color];[a]alphaextract,format=rgb24[mask];"
                           "[color][mask]hstack=inputs=2,format=yuv420p[out]")
            else:
                x, y = clip["anchor"]
                scale = clip["scale"]
                transform = np.float32([[scale, 0, x - 1028 * scale], [0, scale, y - 660 * scale]])
                backdrop = cv2.warpAffine(gate, transform, (1280, 720), borderMode=cv2.BORDER_REFLECT_101)
                bg = Path(temp) / f'{clip["id"]}.png'
                Image.fromarray(backdrop).save(bg)
                inputs += ["-loop", "1", "-i", str(bg)]
                filters = (f"[0:v]{keyed}[fg];"
                           "[1:v][fg]overlay=shortest=1:format=auto,format=yuv420p[out]")
            command = [exe, "-y", "-hide_banner", "-loglevel", "error", *inputs,
                       "-t", str(clip["duration"]), "-filter_complex_threads", "1",
                       "-filter_complex", filters, "-map", "[out]", "-map", "0:a?",
                       "-c:v", "libx264", "-preset", "slow", "-crf", "25", "-pix_fmt", "yuv420p",
                       "-c:a", "aac", "-b:a", "64k", "-ac", "2", "-movflags", "+faststart",
                       "-threads", "4", str(target)]
            subprocess.run(command, check=True)
            poster_input = ["-i", str(target)]
            if clip.get("character"):
                poster_input = ["-ss", str(clip["start"]), "-i", str(source), "-vf", keyed]
            subprocess.run([exe, "-y", "-hide_banner", "-loglevel", "error", *poster_input,
                            "-frames:v", "1", "-c:v", "libwebp", "-quality", "85", str(poster)], check=True)
            entry = {**clip, "bytes": target.stat().st_size, "posterBytes": poster.stat().st_size}
            print(json.dumps(entry, ensure_ascii=False), flush=True)
    # Settings and source offsets are documented here; temporary backdrops are automatically deleted.


if __name__ == "__main__":
    main()
