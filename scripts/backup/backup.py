#!/usr/bin/env python3
"""Private, verified snapshots. Restore rehearsals never write to production paths."""
import argparse
import hashlib
import json
import os
import re
import shutil
import sqlite3
import stat
import sys
import tarfile
import tempfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

ROOT = Path("/var/backups/nanami")
SITE = Path("/www/wwwroot/nanami7-7.cn")
DATABASE = Path("/var/lib/nanami-waline/waline.sqlite")
CONFIG_FILES = (
    "/etc/nanami-waline.env",
    "/etc/systemd/system/nanami-waline.service",
    "/etc/systemd/system/nanami-server-status.service",
    "/etc/systemd/system/nanami-backup.service",
    "/etc/systemd/system/nanami-backup.timer",
    "/opt/nanami-waline/start.cjs",
    "/opt/nanami-waline/patch-admin.py",
    "/opt/nanami-waline/package.json",
    "/opt/nanami-waline/pnpm-lock.yaml",
    "/usr/local/sbin/nanami-waline-configure-mail",
    "/usr/local/lib/nanami-server-status/collect.py",
    "/usr/local/lib/nanami-backup/backup.py",
    "/www/server/nginx/conf/nginx.conf",
    "/www/server/panel/vhost/nginx/html_nanami7-7.cn.conf",
    "/www/server/panel/vhost/rewrite/html_nanami7-7.cn.conf",
    "/www/server/panel/vhost/nginx/well-known/nanami7-7.cn.conf",
)
CONFIG_DIRS = (
    "/opt/nanami-waline/admin-assets",
    "/www/server/panel/vhost/nginx/extension/nanami7-7.cn",
    "/www/server/panel/vhost/cert/nanami7-7.cn",
)
NAME = re.compile(r"(?:daily|full)-\d{8}T\d{12}Z\Z")


def sha256(file):
    with Path(file).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def plain_path(path):
    path = Path(path).absolute()
    if path.resolve() != path:
        raise ValueError("Refusing a symbolic link: " + str(path))
    return path


def private_root(root):
    root = plain_path(root)
    if root == SITE or SITE in root.parents:
        raise ValueError("Backups must be outside the website directory")
    root.mkdir(parents=True, mode=0o700, exist_ok=True)
    info = root.stat()
    if info.st_uid != os.geteuid() or stat.S_IMODE(info.st_mode) != 0o700:
        raise ValueError("Backup directory must belong to the operator and have mode 0700")
    return root


def copy_file(source, destination):
    source = plain_path(source)
    if not source.is_file():
        raise ValueError("Expected a regular input file: " + str(source))
    destination.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
    shutil.copyfile(source, destination)
    destination.chmod(0o600)


def copy_tree(source, destination):
    source = plain_path(source)
    for current, dirs, files in os.walk(source, followlinks=False):
        for name in dirs:
            plain_path(Path(current) / name)
        for name in files:
            file = Path(current) / name
            copy_file(file, destination / file.relative_to(source))


def database_snapshot(source, destination):
    source = plain_path(source)
    destination.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
    with sqlite3.connect(source.as_uri() + "?mode=ro", uri=True) as live:
        with sqlite3.connect(destination) as snapshot:
            live.backup(snapshot, pages=128, sleep=0.05)
            result = snapshot.execute("PRAGMA integrity_check").fetchall()
            if result != [("ok",)]:
                raise ValueError("SQLite backup failed its integrity check")
    destination.chmod(0o600)


def sqlite_report(file):
    with sqlite3.connect(Path(file).as_uri() + "?mode=ro", uri=True) as database:
        if database.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("Restored SQLite database is not intact")
        tables = {row[0] for row in database.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        table = next((name for name in tables if name.lower() == "wl_comment"), None)
        count = database.execute('SELECT COUNT(*) FROM "' + table + '"').fetchone()[0] if table else None
        return {"integrity": "ok", "comments": count}


def build_archive(payload, archive, metadata):
    files = {}
    for file in sorted(payload.rglob("*")):
        if file.is_file():
            files[file.relative_to(payload).as_posix()] = {"bytes": file.stat().st_size, "sha256": sha256(file)}
    manifest = {"format": 1, **metadata, "files": files}
    manifest_file = payload / "MANIFEST.json"
    manifest_file.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    manifest_file.chmod(0o600)
    with tarfile.open(archive, "w:gz", compresslevel=1) as bundle:
        for name in ["MANIFEST.json", *files]:
            bundle.add(payload / name, arcname=name, recursive=False)
    Path(archive).chmod(0o600)
    return manifest


def archive_name(name):
    parts = PurePosixPath(name).parts
    if (not parts or name.startswith("/") or "\\" in name or
            str(PurePosixPath(name)) != name or any(part in (".", "..") for part in parts)):
        raise ValueError("Unsafe archive path")
    return name


def verify_archive(archive, restore_into=None):
    with tarfile.open(archive, "r:gz") as bundle:
        members = bundle.getmembers()
        names = [archive_name(member.name) for member in members]
        if len(names) != len(set(names)) or any(not member.isfile() for member in members):
            raise ValueError("Archive contains duplicate paths or non-regular files")
        if "MANIFEST.json" not in names or bundle.getmember("MANIFEST.json").size > 16 * 1024 * 1024:
            raise ValueError("Missing or oversized manifest")
        manifest = json.load(bundle.extractfile("MANIFEST.json"))
        files = manifest.get("files") if isinstance(manifest, dict) else None
        if (not isinstance(files, dict) or manifest.get("format") != 1 or
                manifest.get("kind") not in ("daily", "full") or
                set(names) != {"MANIFEST.json", *files}):
            raise ValueError("Archive does not match its manifest")
        for name, expected in files.items():
            archive_name(name)
            if (not isinstance(expected, dict) or type(expected.get("bytes")) is not int or
                    expected["bytes"] < 0 or not isinstance(expected.get("sha256"), str) or
                    not re.fullmatch(r"[0-9a-f]{64}", expected["sha256"])):
                raise ValueError("Invalid backup checksum record")
            member = bundle.getmember(name)
            digest = hashlib.sha256()
            output = None
            try:
                if restore_into is not None:
                    target = Path(restore_into) / name
                    if Path(restore_into).resolve() not in target.resolve().parents:
                        raise ValueError("Restore destination escaped its sandbox")
                    target.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
                    output = target.open("xb")
                    target.chmod(0o600)
                with bundle.extractfile(member) as source:
                    while chunk := source.read(1024 * 1024):
                        digest.update(chunk)
                        if output is not None:
                            output.write(chunk)
            finally:
                if output is not None:
                    output.close()
            if member.size != expected["bytes"] or digest.hexdigest() != expected["sha256"]:
                raise ValueError("Backup checksum mismatch: " + name)
    return manifest


def restore_test(archive, root):
    # A newly allocated, private directory is the only extraction destination.
    with tempfile.TemporaryDirectory(prefix=".restore-test-", dir=root) as directory:
        manifest = verify_archive(archive, directory)
        report = sqlite_report(Path(directory) / "data/waline.sqlite")
        site = Path(directory) / "site"
        if manifest["kind"] == "full":
            if not (site / "index.html").is_file() or not (site / "gallery/index.html").is_file():
                raise ValueError("Restored website is incomplete")
            if not (site / "index.html").stat().st_size:
                raise ValueError("Restored homepage is empty")
        return {"ok": True, "kind": manifest["kind"], "files": len(manifest["files"]), "database": report}


def snapshots(root, kind):
    return sorted((p for p in root.iterdir() if NAME.fullmatch(p.name) and
                   p.name.startswith(kind + "-") and p.is_dir() and not p.is_symlink() and
                   (p / "snapshot.tar.gz").is_file()), key=lambda p: p.name)


def prune(root, kind, keep):
    if keep < 1:
        raise ValueError("Retention must keep at least one snapshot")
    for old in snapshots(root, kind)[:-keep]:
        if old.parent != root or old.resolve() != old:
            raise ValueError("Unexpected retention target")
        shutil.rmtree(old)


def make_snapshot(root, site, database, kind, config_files=CONFIG_FILES, config_dirs=CONFIG_DIRS):
    if kind not in ("daily", "full"):
        raise ValueError("Unexpected snapshot kind")
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    final = root / (kind + "-" + stamp)
    staging = Path(tempfile.mkdtemp(prefix=".pending-", dir=root))
    payload = staging / "payload"
    payload.mkdir(mode=0o700)
    try:
        database_snapshot(database, payload / "data/waline.sqlite")
        missing = []
        for name in config_files:
            source = Path(name)
            if source.exists():
                copy_file(source, payload / "config" / source.relative_to("/"))
            else:
                missing.append(name)
        for name in config_dirs:
            source = Path(name)
            if source.exists():
                copy_tree(source, payload / "config" / source.relative_to("/"))
        if kind == "full":
            copy_tree(site, payload / "site")
        metadata = {"kind": kind, "createdAt": datetime.now(timezone.utc).isoformat(),
                    "siteRoot": str(site), "optionalFilesAbsent": missing}
        archive = staging / "snapshot.tar.gz"
        build_archive(payload, archive, metadata)
        # Every completed backup has been both verified and restored in isolation.
        report = restore_test(archive, root)
        (staging / "report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        (staging / "SHA256SUMS").write_text(sha256(archive) + "  snapshot.tar.gz\n", encoding="ascii")
        shutil.rmtree(payload)
        os.rename(staging, final)
        return {**report, "archive": str(final / "snapshot.tar.gz"), "bytes": (final / "snapshot.tar.gz").stat().st_size}
    except BaseException:
        shutil.rmtree(staging)
        raise


def health_report(root):
    warnings = []
    ages = {}
    for kind, limit in (("daily", 48), ("full", 216)):
        available = snapshots(root, kind)
        if not available:
            warnings.append(kind + " snapshot is missing")
            continue
        stamp = datetime.strptime(available[-1].name.split("-", 1)[1], "%Y%m%dT%H%M%S%fZ").replace(tzinfo=timezone.utc)
        hours = (datetime.now(timezone.utc) - stamp).total_seconds() / 3600
        ages[kind] = round(hours, 2)
        if hours > limit or hours < -0.25:
            warnings.append(kind + " snapshot is stale or has a future timestamp")
    last_file = root / "last-run.json"
    last = json.loads(last_file.read_text()) if last_file.is_file() else None
    if not last or not last.get("ok"):
        warnings.append("latest backup run failed or has not been recorded")
    return {"ok": not warnings, "checkedAt": datetime.now(timezone.utc).isoformat(),
            "ageHours": ages, "warnings": warnings, "lastRun": last}


def record_run(root, report):
    root = private_root(root)
    target = root / "last-run.json"
    staging = root / ".last-run.pending"
    staging.write_text(json.dumps({"at": datetime.now(timezone.utc).isoformat(), **report}) + "\n")
    staging.chmod(0o600)
    os.replace(staging, target)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("snapshot", "verify", "restore-test", "latest-small", "latest-full", "status", "health"))
    parser.add_argument("archive", nargs="?")
    parser.add_argument("--full", action="store_true")
    parser.add_argument("--scheduled", action="store_true")
    args = parser.parse_args()
    if args.command == "verify":
        if not args.archive:
            parser.error("verify requires an archive")
        manifest = verify_archive(Path(args.archive))
        print(json.dumps({"ok": True, "kind": manifest["kind"], "files": len(manifest["files"])}))
        return
    if os.geteuid() != 0:
        raise ValueError("This operation requires the server administrator")
    os.umask(0o077)
    root = private_root(ROOT)
    if args.command in ("latest-small", "latest-full"):
        available = snapshots(root, "full" if args.command == "latest-full" else "daily")
        if not available:
            raise ValueError("No verified daily snapshot exists")
        print(available[-1] / "snapshot.tar.gz")
        return
    if args.command == "health":
        report = health_report(root)
        print(json.dumps(report))
        if not report["ok"]:
            sys.exit(1)
        return
    if args.command == "status":
        status = {kind: [{"name": p.name, "bytes": (p / "snapshot.tar.gz").stat().st_size}
                         for p in snapshots(root, kind)] for kind in ("daily", "full")}
        status["health"] = health_report(root)
        print(json.dumps(status, indent=2))
        return
    if args.command == "restore-test":
        if not args.archive:
            parser.error("restore-test requires an archive")
        print(json.dumps(restore_test(Path(args.archive), root)))
        return
    import fcntl
    with (root / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        reports = [make_snapshot(root, SITE, DATABASE, "daily")]
        # Server TZ is supplied by the service; a fresh installation gets a full snapshot too.
        if args.full or (args.scheduled and (datetime.now().weekday() == 6 or not snapshots(root, "full"))):
            reports.append(make_snapshot(root, SITE, DATABASE, "full"))
        prune(root, "daily", 14)
        prune(root, "full", 4)
        record_run(root, {"ok": True, "kinds": [report["kind"] for report in reports]})
        print(json.dumps({"ok": True, "snapshots": reports}))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        if len(sys.argv) > 1 and sys.argv[1] == "snapshot" and os.geteuid() == 0:
            try:
                record_run(ROOT, {"ok": False, "errorType": type(error).__name__})
            except Exception:
                pass
        print("Backup failed: " + str(error), file=sys.stderr)
        sys.exit(1)
