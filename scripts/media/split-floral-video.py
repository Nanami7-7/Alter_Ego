"""Split an alpha VP9 WebM into hardware-decodable color and mask WebMs.

No image re-encoding: preserve the compressed VP9 packets and their timestamps.
The mask range flag changes metadata only. Both outputs keep the original audio
clock; the browser MUST mute the mask. Requires ffmpeg (or imageio-ffmpeg).
"""
from __future__ import annotations

import argparse
from fractions import Fraction
import hashlib
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile


def vint(data: bytes, offset: int, *, identifier: bool = False):
    if offset >= len(data) or not data[offset]:
        raise ValueError("Invalid EBML variable integer")
    width = next(n for n in range(1, 9) if data[offset] & (1 << (8 - n)))
    if offset + width > len(data) or (identifier and width > 4):
        raise ValueError("Truncated or invalid EBML integer")
    value = int.from_bytes(data[offset:offset + width], "big")
    if not identifier:
        value &= (1 << (7 * width)) - 1
        if value == (1 << (7 * width)) - 1:
            value = None  # Unknown size is legal for a top-level Segment.
    return value, offset + width


def elements(data, start, end):
    while start < end:
        tag, body = vint(data, start, identifier=True)
        size, body = vint(data, body)
        if size is None and tag != 0x18538067:
            raise ValueError("Unsupported unknown-sized EBML element")
        finish = end if size is None else body + size
        if finish > end:
            raise ValueError("Truncated EBML element")
        yield tag, body, finish
        start = finish


def read_video(path):
    data = path.read_bytes()
    segments = [(s, e) for tag, s, e in elements(data, 0, len(data)) if tag == 0x18538067]
    if len(segments) != 1:
        raise ValueError("Expected one WebM Segment")
    children = list(elements(data, *segments[0]))
    scale, tracks, clusters = 1_000_000, [], []
    integer = lambda s, e: int.from_bytes(data[s:e], "big")
    for tag, s, e in children:
        if tag == 0x1549A966:  # Info
            for key, a, b in elements(data, s, e):
                if key == 0x2AD7B1:
                    scale = integer(a, b)
        elif tag == 0x1654AE6B:  # Tracks
            for key, a, b in elements(data, s, e):
                if key != 0xAE:
                    continue
                track = {}
                for field, c, d in elements(data, a, b):
                    if field == 0xD7: track["number"] = integer(c, d)
                    elif field == 0x83: track["type"] = integer(c, d)
                    elif field == 0x86: track["codec"] = data[c:d]
                    elif field == 0xE0:
                        for attr, f, g in elements(data, c, d):
                            if attr in (0xB0, 0xBA, 0x53C0):
                                track[attr] = integer(f, g)
                if track.get("type") == 1:
                    tracks.append(track)
        elif tag == 0x1F43B675:
            clusters.append((s, e))
    if len(tracks) != 1 or tracks[0].get("codec") != b"V_VP9":
        raise ValueError("Expected exactly one VP9 video track")
    track = tracks[0]
    width, height = track[0xB0], track[0xBA]
    if not scale or not (0 < width <= 65535 and 0 < height <= 65535):
        raise ValueError("Invalid timebase or dimensions")
    frames = []
    for s, e in clusters:
        entries = list(elements(data, s, e))
        clocks = [integer(a, b) for key, a, b in entries if key == 0xE7]
        if len(clocks) != 1:
            raise ValueError("Cluster requires one timestamp")
        for tag, a, b in entries:
            if tag not in (0xA0, 0xA3):
                continue
            parts = list(elements(data, a, b)) if tag == 0xA0 else [(0xA1, a, b)]
            block, alpha = None, None
            for field, c, d in parts:
                if field == 0xA1:
                    number, pos = vint(data, c)
                    if number != track["number"]:
                        continue
                    if pos + 3 > d or data[pos + 2] & 0x06:
                        raise ValueError("Truncated/laced video blocks are unsupported")
                    timestamp = clocks[0] + int.from_bytes(data[pos:pos + 2], "big", signed=True)
                    block = (timestamp, data[pos + 3:d])
                elif field == 0x75A1:
                    for key, f, g in elements(data, c, d):
                        if key != 0xA6: continue
                        more = list(elements(data, f, g))
                        add_id = next((integer(h, i) for k, h, i in more if k == 0xEE), 1)
                        if add_id == 1:
                            alpha = next((data[h:i] for k, h, i in more if k == 0xA5), None)
            if block:
                if not block[1] or block[0] < 0 or (frames and block[0] <= frames[-1][0]):
                    raise ValueError("Video timestamps must be nonnegative and increasing")
                frames.append((*block, alpha))
    if not frames:
        raise ValueError("No video frames")
    return width, height, scale, frames


def write_ivf(path, width, height, scale, frames, component):
    clock = Fraction(1_000_000_000, scale)
    with path.open("wb") as output:
        output.write(struct.pack("<4sHH4sHHIIII", b"DKIF", 0, 32, b"VP90", width, height,
                                 clock.numerator, clock.denominator, len(frames), 0))
        for frame in frames:
            packet = frame[component]
            output.write(struct.pack("<IQ", len(packet), frame[0]))
            output.write(packet)


def run(ffmpeg, args):
    subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y", *args], check=True)


def mask_samples(ffmpeg, path, count):
    # Check decoded pixels around transparency and the final frame, not just flags.
    selected = sorted({0, min(454, count - 1), count - 1})
    args = [ffmpeg, "-hide_banner", "-loglevel", "error", "-i", str(path), "-an",
            "-vf", "select=" + "+".join(f"eq(n\\,{n})" for n in selected) + ",extractplanes=y",
            "-fps_mode", "passthrough", "-pix_fmt", "gray", "-f", "framemd5", "-"]
    result = subprocess.run(args, check=True, capture_output=True, text=True).stdout
    return [line.rsplit(",", 1)[-1].strip() for line in result.splitlines() if line and not line.startswith("#")]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    default = Path(__file__).resolve().parents[2] / "src/assets/home-intro/floral-playback-4k.webm"
    parser.add_argument("--source", type=Path, default=default)
    parser.add_argument("--output-dir", type=Path)
    parser.add_argument("--ffmpeg")
    parser.add_argument("--replace", action="store_true", help="Explicitly replace existing generated streams")
    args = parser.parse_args()
    source = args.source.resolve(strict=True)
    target = (args.output_dir or source.parent).resolve()
    target.mkdir(parents=True, exist_ok=True)
    outputs = [target / f"floral-playback-{part}-4k.webm" for part in ("color", "alpha")]
    if source in outputs or (not args.replace and any(p.exists() for p in outputs)):
        parser.error("Outputs exist or overlap the source; choose another directory or --replace")
    ffmpeg = args.ffmpeg or shutil.which("ffmpeg")
    if not ffmpeg:
        import imageio_ffmpeg
        ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    width, height, scale, frames = read_video(source)
    if any(frame[2] is None for frame in frames):
        raise ValueError("Every video frame must have a VP9 alpha packet")
    with tempfile.TemporaryDirectory(prefix="floral-split-") as temporary:
        work = Path(temporary)
        generated = []
        for component, output in zip((1, 2), outputs):
            ivf, webm = work / f"{component}.ivf", work / output.name
            write_ivf(ivf, width, height, scale, frames, component)
            command = ["-i", str(ivf), "-i", str(source), "-map", "0:v:0", "-map", "1:a:0?",
                       "-c", "copy", "-map_metadata", "-1"]
            if component == 2:
                command += ["-bsf:v", "vp9_metadata=color_range=pc", "-color_range", "pc"]
            run(ffmpeg, [*command, str(webm)])
            out_width, out_height, out_scale, copied = read_video(webm)
            if (out_width, out_height) != (width, height) or len(copied) != len(frames):
                raise ValueError("Output dimensions/frame count changed")
            if any(a[0] * scale != b[0] * out_scale for a, b in zip(frames, copied)):
                raise ValueError("Output timestamps changed")
            if component == 1 and any(a[1] != b[1] for a, b in zip(frames, copied)):
                raise ValueError("Color packets changed")
            if component == 2 and mask_samples(ffmpeg, ivf, len(frames)) != mask_samples(ffmpeg, webm, len(frames)):
                raise ValueError("Decoded mask pixels changed")
            generated.append(webm)
        for webm, output in zip(generated, outputs):
            shutil.copyfile(webm, output)
    print(f"Verified {len(frames)} frames, {width}x{height}; color packets and sampled mask pixels unchanged.")
    for output in outputs:
        print(f"{output.name}: {output.stat().st_size} bytes; SHA256 {hashlib.sha256(output.read_bytes()).hexdigest()}")


if __name__ == "__main__":
    main()
