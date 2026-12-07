#!/usr/bin/env python3
"""Delete only this task's completed disposable recovery environment."""
import json
import shutil
import subprocess
from pathlib import Path
root = Path("/var/lib/nanami-recovery-lab")
assert root.resolve() == root and root.is_dir() and not root.is_symlink()
report = json.loads((root / "rootfs/recovery-report.json").read_text())
assert report["ok"] is True
for unit in ("nanami-recovery-prepare", "nanami-recovery-deps", "nanami-recovery-install", "nanami-recovery-node", "nanami-recovery-runtime", "nanami-recovery-check"):
    state = subprocess.run(["systemctl","is-active",unit],capture_output=True,text=True).stdout.strip()
    assert state not in ("active","activating","deactivating"), unit
for line in Path("/proc/self/mountinfo").read_text().splitlines():
    point = line.split()[4]
    assert point != str(root) and not point.startswith(str(root) + "/"), "Lab still has a mount"
for entry in Path("/proc").iterdir():
    if entry.name.isdigit():
        try:
            process_root = str((entry / "root").resolve(strict=True))
            assert not process_root.startswith(str(root) + "/"), "Lab still has a process"
        except (FileNotFoundError, PermissionError):
            pass
size = sum(p.stat().st_size for p in root.rglob("*") if p.is_file() and not p.is_symlink())
shutil.rmtree(root)
print(json.dumps({"ok":True,"removedLab":str(root),"bytes":size}))
