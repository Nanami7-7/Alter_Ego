#!/usr/bin/env python3
"""Stage a verified snapshot in the dedicated Ubuntu recovery rootfs only."""
import importlib.util
import json
import os
import shutil
import subprocess
from pathlib import Path
LAB = Path("/var/lib/nanami-recovery-lab")
ROOT = LAB / "rootfs"
assert ROOT.is_dir() and not ROOT.is_symlink()
spec = importlib.util.spec_from_file_location("backup", "/usr/local/lib/nanami-backup/backup.py")
b = importlib.util.module_from_spec(spec); spec.loader.exec_module(b)
archive = Path(subprocess.check_output(["/usr/local/sbin/nanami-backup", "latest-full"],text=True).strip())
recovery = ROOT / "recovery"
recovery.mkdir(mode=0o700)
manifest = b.verify_archive(archive, recovery)
assert manifest["kind"] == "full"
site = ROOT / "www/wwwroot/nanami7-7.cn"
site.parent.mkdir(parents=True,exist_ok=True)
shutil.copytree(recovery / "site",site)
for path in (recovery / "config").rglob("*"):
    if path.is_file():
        target = ROOT / path.relative_to(recovery / "config")
        target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(path,target); target.chmod(0o600)
data = ROOT / "var/lib/nanami-waline"
data.mkdir(parents=True,mode=0o700)
shutil.copyfile(recovery / "data/waline.sqlite",data / "waline.sqlite")
(data / "waline.sqlite").chmod(0o600)
print(json.dumps({"ok":True,"stage":"snapshot restored","database":b.sqlite_report(data / "waline.sqlite"),"files":len(manifest["files"])}))
