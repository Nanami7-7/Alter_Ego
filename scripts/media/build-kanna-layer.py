"""Extract Kanna without the television; keep gate projection in the browser.

Run through build-anime-openers.py --only kanna. The video stores RGB and alpha
side by side, so desktop/mobile reuse one small H.264 file with separate CSS
placement. No background or camera transform is baked into this character asset.
"""
from pathlib import Path
import json
import os
import subprocess
import tempfile

import cv2
import numpy as np
from PIL import Image


WIDTH, HEIGHT = 1280, 720
CROP_X, CROP_Y = 448, 80
CHARACTER_WIDTH, CHARACTER_HEIGHT = WIDTH - CROP_X, HEIGHT - CROP_Y


def extract_character(rgb):
    """Use Kanna's pale/pink silhouette; plain green keying retains the grey TV."""
    red, green, blue = [rgb[:, :, channel].astype(np.float32) for channel in range(3)]
    seed = ((red > 150) & (blue > 145) & ((red - green > 8) | (blue - green > 2))).astype(np.uint8) * 255
    seed[:, :453] = 0
    seed = cv2.morphologyEx(seed, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))

    # Reflect the cropped silhouette before filling it. This closes eyes and
    # dark horns/ribbons even when the character touches the right/bottom edge.
    padded = cv2.copyMakeBorder(seed, 0, HEIGHT, 0, WIDTH, cv2.BORDER_REFLECT)
    padded = cv2.copyMakeBorder(padded, 14, 14, 14, 14, cv2.BORDER_CONSTANT, value=0)
    padded = cv2.morphologyEx(padded, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    contours, _ = cv2.findContours(padded, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    filled = np.zeros_like(padded)
    cv2.drawContours(filled, [contour for contour in contours if cv2.contourArea(contour) > 2200], -1, 255, cv2.FILLED)
    mask = filled[14:14 + HEIGHT, 14:14 + WIDTH]
    crown = cv2.morphologyEx(seed, cv2.MORPH_CLOSE, np.ones((35, 67), np.uint8))
    mask[:307] = np.maximum(mask[:307], crown[:307])
    mask = cv2.dilate(mask, np.ones((3, 3), np.uint8))
    mask = cv2.GaussianBlur(mask, (3, 3), .45)
    green_screen = np.clip((green - np.maximum(red, blue) - 10) / 40, 0, 1)
    alpha = np.clip(mask * (1 - green_screen), 0, 255).astype(np.uint8)
    # The TV's neutral bottom bezel is not green. Remove only that background
    # band; the pale skin, pink sleeve and coloured hair remain intact.
    neutral = (np.maximum.reduce((red, green, blue)) - np.minimum.reduce((red, green, blue)) < 36)
    bezel = neutral & (np.maximum.reduce((red, green, blue)) < 210)
    alpha[678:, :850] = np.where(bezel[678:, :850], 0, alpha[678:, :850])
    color = rgb.copy()
    # Float arithmetic prevents uint8 overflow at bright hair highlights.
    color[:, :, 1] = np.minimum(green, np.maximum(red, blue) + 4).astype(np.uint8)
    return color[CROP_Y:, CROP_X:], alpha[CROP_Y:, CROP_X:]


def build_kanna(clip, source, output, exe):
    frame_bytes = WIDTH * HEIGHT * 3
    with tempfile.TemporaryDirectory(prefix="ae-kanna-", dir=output) as directory:
        temporary = Path(directory)
        video = temporary / "kanna.mp4"
        poster = temporary / "kanna.webp"
        decoder = subprocess.Popen([
            exe, "-hide_banner", "-loglevel", "error", "-ss", str(clip["start"]),
            "-i", str(source), "-t", str(clip["duration"]), "-an",
            "-vf", f"fps=30,scale={WIDTH}:{HEIGHT}:flags=lanczos,setsar=1",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1",
        ], stdout=subprocess.PIPE)
        encoder = subprocess.Popen([
            exe, "-y", "-hide_banner", "-loglevel", "error",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{CHARACTER_WIDTH * 2}x{CHARACTER_HEIGHT}",
            "-framerate", "30", "-i", "pipe:0", "-ss", str(clip["start"]), "-i", str(source),
            "-map", "0:v", "-map", "1:a?", "-t", str(clip["duration"]),
            "-c:v", "libx264", "-preset", "slow", "-crf", "21", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "64k", "-ac", "2", "-movflags", "+faststart",
            "-threads", "4", str(video),
        ], stdin=subprocess.PIPE)
        frames = 0
        try:
            while True:
                data = decoder.stdout.read(frame_bytes)
                if not data:
                    break
                if len(data) != frame_bytes:
                    raise RuntimeError("Incomplete Kanna source frame")
                rgb = np.frombuffer(data, dtype=np.uint8).reshape(HEIGHT, WIDTH, 3)
                color, alpha = extract_character(rgb)
                if frames == 0:
                    Image.fromarray(np.dstack((color, alpha))).save(poster, quality=90, method=6)
                packed = np.concatenate((color, np.repeat(alpha[:, :, None], 3, axis=2)), axis=1)
                encoder.stdin.write(packed.tobytes())
                frames += 1
            encoder.stdin.close()
            if decoder.wait() != 0 or encoder.wait() != 0:
                raise RuntimeError("Kanna media encoding failed")
            if frames < 90:
                raise RuntimeError(f"Kanna source was truncated: {frames} frames")
            os.replace(video, output / "kanna.mp4")
            os.replace(poster, output / "kanna.webp")
        finally:
            decoder.stdout.close()
            for process in (decoder, encoder):
                if process.poll() is None:
                    process.kill()
                process.wait()
        print(json.dumps({"id": "kanna", "composition": "character", "frames": frames,
                          "bytes": (output / "kanna.mp4").stat().st_size,
                          "posterBytes": (output / "kanna.webp").stat().st_size}), flush=True)
