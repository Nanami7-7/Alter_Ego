"""Build the four green-screen intro clips. Originals stay outside the repository.

Run: python scripts/media/build-anime-openers.py --source D:/MyWeb/OpenAnime
Requires Pillow, numpy, OpenCV and FFmpeg (or imageio-ffmpeg).
Subaru stores cropped RGB and alpha side by side; the browser places the character
independently over the unchanged full-screen gate. Use --only subaru to rebuild it.
Paimon optionally reads PAIMON.m4a alongside PAIMON.mp4. The source video starts
167 ms after the separate audio; trim that offset before muxing the sound.
"""
from pathlib import Path
import argparse
import json
import shutil
import subprocess
import sys
import tempfile

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
# Anchor is the branch centre in the composited 1280 x 720 picture.
CLIPS = [
    dict(id="anya", file="阿尼亚喜欢这个.mp4", start=0, duration=5.04, pause=3.4, anchor=(650, 280), scale=.40, resume=True),
    dict(id="kanna", file="康娜 看电视.mp4", start=3, duration=3.367, pause=None, anchor=(550, 310), scale=.55, resume=False),
    dict(id="subaru", file="正在介绍什么的安和昴.mp4", start=0, duration=4.64, pause=None, anchor=(780, 360), scale=.625, resume=False, character=True),
    dict(id="paimon", file="PAIMON.mp4", start=0, duration=10, pause=8.76, anchor=(643, 412), scale=.625, resume=True, fixed_gate=True, audio_offset=.167),
]


def build_fixed_gate(clip, source, output, gate, exe, temp):
    """Keep the original gate projection; move only the keyed foreground.

    Each device downloads one variant. The source close-up crops the hair;
    soften its outline with a narrow curved mask without inventing missing pixels.
    """
    sidecar = source.with_suffix(".m4a")
    audio_inputs = (["-ss", str(clip["start"] + clip["audio_offset"]), "-i", str(sidecar)]
                    if sidecar.is_file() else [])
    audio_map = "2:a:0" if audio_inputs else "0:a?"
    audio_filters = (["-af", f'apad,atrim=duration={clip["duration"]},asetpts=PTS-STARTPTS']
                     if audio_inputs else [])
    background = Path(temp) / "paimon-gate.png"
    Image.fromarray(gate).resize((1280, 720), Image.Resampling.LANCZOS).save(background)
    for suffix, width, height, x, y in [
        ("", 870, 490, 0, 230),
        ("-mobile", 436, 246, 414, 474),
    ]:
        target = output / f"paimon{suffix}.mp4"
        poster = output / f"paimon{suffix}.webp"
        filters = (
            "[0:v]fps=24,scale=1280:720,setsar=1,format=rgba,"
            "colorkey=0x00ff00:0.22:0.08,despill=type=green,split[color][a];"
            "[a]alphaextract,geq=lum='p(X,Y)*if(lt(X,520),"
            "clip((Y-100*(1-sqrt(max(0,1-pow((X-180)/340,2)))))/3,0,1),1)'[mask];"
            f"[color][mask]alphamerge,scale={width}:{height}[character];"
            f"[1:v][character]overlay={x}:{y}:shortest=1:format=auto,format=yuv420p[out]"
        )
        subprocess.run([
            exe, "-y", "-hide_banner", "-loglevel", "error",
            "-ss", str(clip["start"]), "-i", str(source),
            "-loop", "1", "-i", str(background), *audio_inputs, "-t", str(clip["duration"]),
            "-filter_complex_threads", "1", "-filter_complex", filters,
            "-map", "[out]", "-map", audio_map, *audio_filters, "-c:v", "libx264",
            "-preset", "slow", "-crf", "23", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "96k" if audio_inputs else "64k", "-ac", "2",
            "-movflags", "+faststart", "-threads", "4", str(target),
        ], check=True)
        subprocess.run([
            exe, "-y", "-hide_banner", "-loglevel", "error", "-i", str(target),
            "-frames:v", "1", "-c:v", "libwebp", "-quality", "90", str(poster),
        ], check=True)
        print(json.dumps({"id": f"paimon{suffix}", "bytes": target.stat().st_size,
                          "posterBytes": poster.stat().st_size}, ensure_ascii=False), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--ffmpeg", default=shutil.which("ffmpeg"))
    parser.add_argument("--anya-model", type=Path, help="Local U2Net model for Anya mobile matte")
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
            if clip["id"] == "anya":
                if not args.anya_model or not args.anya_model.is_file():
                    raise ValueError("Anya requires --anya-model /path/to/u2netp.onnx; use --only for other clips")
                subprocess.run([sys.executable, str(Path(__file__).with_name("build-anya-layers.py")),
                                "--source", str(args.source), "--model", str(args.anya_model),
                                "--ffmpeg", exe], check=True)
                continue
            if clip["id"] == "kanna":
                # Imported lazily so other clips keep their existing build path.
                import importlib.util
                spec = importlib.util.spec_from_file_location("kanna_layer", Path(__file__).with_name("build-kanna-layer.py"))
                module = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(module)
                module.build_kanna(clip, source, output, exe)
                continue
            if clip.get("fixed_gate"):
                build_fixed_gate(clip, source, output, gate, exe, temp)
                continue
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
