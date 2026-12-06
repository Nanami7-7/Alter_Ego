#!/usr/bin/env python3
"""Publish a small, anonymous Linux resource snapshot for Nginx to serve."""
import argparse
from datetime import datetime, timezone
import json
import logging
import os
from pathlib import Path
import platform
import shutil
import signal
import threading


def read_cpu(path=Path("/proc/stat")):
    values = path.read_text().splitlines()[0].split()
    if not values or values[0] != "cpu" or len(values) < 5:
        raise ValueError("Cannot read aggregate CPU counters")
    # guest and guest_nice are already included in user/nice: never count twice.
    counters = [int(value) for value in values[1:9]]
    return sum(counters), counters[3] + (counters[4] if len(counters) > 4 else 0)


def cpu_usage(previous, current):
    total = current[0] - previous[0]
    idle = current[1] - previous[1]
    if total <= 0 or idle < 0:
        return 0.0
    return round(min(100.0, max(0.0, 100.0 * (total - idle) / total)), 2)


def read_memory(path=Path("/proc/meminfo")):
    values = {}
    for line in path.read_text().splitlines():
        key, value = line.split(":", 1)
        values[key] = int(value.split()[0]) * 1024
    total = values["MemTotal"]
    if total <= 0:
        raise ValueError("Invalid memory total")
    available = min(total, max(0, values["MemAvailable"]))
    used = total - available
    return {"usage": round(used / total * 100, 2), "usedBytes": used,
            "totalBytes": total, "availableBytes": available}


def snapshot(previous, current):
    disk = shutil.disk_usage("/")
    system_name = platform.freedesktop_os_release().get("PRETTY_NAME", "Linux")
    return {
        "ok": True,
        "timestamp": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "cpu": {"usage": cpu_usage(previous, current), "cores": os.cpu_count() or 1,
                "load1": round(os.getloadavg()[0], 2)},
        "memory": read_memory(),
        "disk": {"usage": round(disk.used / disk.total * 100, 2),
                 "usedBytes": disk.used, "totalBytes": disk.total,
                 "availableBytes": disk.free},
        "system": {"name": system_name, "kernel": platform.release(),
                   "arch": platform.machine()},
    }


def write_snapshot(output, data):
    temporary = output.with_name(output.name + ".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temporary.chmod(0o644)
    temporary.replace(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("/run/nanami-server-status/status.json"))
    parser.add_argument("--interval", type=float, default=5.0)
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    if args.interval < 1:
        parser.error("interval must be at least one second")
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    stopped = threading.Event()
    for signum in (signal.SIGTERM, signal.SIGINT):
        signal.signal(signum, lambda *_: stopped.set())
    previous = read_cpu()
    if stopped.wait(1):
        return
    while not stopped.is_set():
        try:
            current = read_cpu()
            write_snapshot(args.output, snapshot(previous, current))
            previous = current
        except (OSError, ValueError, KeyError):
            logging.exception("Resource snapshot failed")
            if args.once:
                raise
        if args.once or stopped.wait(args.interval):
            break


if __name__ == "__main__":
    main()
