#!/usr/bin/env python3
"""Portable age backups and local health. No credentials are printed or sent."""
import argparse
import contextlib
import hashlib
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path

STAMP = "%Y%m%dT%H%M%S%fZ"
REMOTE_NAME = re.compile(r"(daily|full)-[0-9]{8}T[0-9]{12}Z\Z")
INPUT_NAME = re.compile(r"inputs-[0-9]{8}T[0-9]{12}Z\.zip\.age\Z")
FULL_NAME = re.compile(r"full-[0-9]{8}T[0-9]{12}Z\.tar\.gz\.age\Z")
SCRIPT_PATH = Path(__file__).resolve()
DEFAULT_CONFIG = (SCRIPT_PATH.parents[3] if len(SCRIPT_PATH.parents) > 3 else SCRIPT_PATH.parent) / "Backups" / "backup-config.json"
spec = importlib.util.spec_from_file_location("server_backup", Path(__file__).with_name("backup.py"))
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)


def now():
    return datetime.now(timezone.utc)


def iso():
    return now().isoformat()


def digest(path):
    with Path(path).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def atomic_json(path, value):
    path = Path(path)
    temporary = path.with_suffix(path.suffix + ".pending")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.chmod(0o600)
    os.replace(temporary, path)


def plain(path):
    path = Path(path).absolute()
    for item in (path, *path.parents):
        if item.exists() and (item.is_symlink() or getattr(item, "is_junction", lambda: False)()):
            raise ValueError("Refusing a linked backup path")
    return path


def run(arguments, timeout=90):
    result = subprocess.run([str(x) for x in arguments], capture_output=True, timeout=timeout)
    if result.returncode:
        # Tool stderr may contain private configuration: do not persist it in status.
        raise RuntimeError(Path(str(arguments[0])).name + " failed (exit " + str(result.returncode) + ")")
    return result.stdout.decode("utf-8-sig").strip()


@contextlib.contextmanager
def lock(root):
    with (root / ".portable.lock").open("a+b") as stream:
        stream.seek(0)
        stream.write(b"0")
        stream.flush()
        stream.seek(0)
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        try:
            yield
        finally:
            stream.seek(0)
            if os.name == "nt":
                msvcrt.locking(stream.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(stream, fcntl.LOCK_UN)


def remote_latest(config, kind):
    data = json.loads(run(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", config["sshHost"],
                           "/usr/local/sbin/nanami-backup", "status"]))
    if "health" in data and data["health"].get("ok") is not True:
        raise ValueError("Server backup health reports a failed or stale snapshot")
    records = data.get(kind, [])
    if not records:
        raise ValueError("No server " + kind + " snapshot")
    record = max(records, key=lambda x: x["name"])
    name = record["name"]
    if not REMOTE_NAME.fullmatch(name) or not name.startswith(kind + "-"):
        raise ValueError("Invalid server snapshot name")
    created = datetime.strptime(name.split("-", 1)[1], STAMP).replace(tzinfo=timezone.utc)
    age = (now() - created).total_seconds() / 3600
    if age < -0.25 or age > (48 if kind == "daily" else 216):
        raise ValueError("Server " + kind + " backup is stale")
    return name, created.isoformat()


def download(config, name, work, seed=None):
    if not REMOTE_NAME.fullmatch(name):
        raise ValueError("Invalid snapshot name")
    remote = config["sshHost"] + ":/var/backups/nanami/" + name + "/"
    options = ["scp", "-q", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15",
               "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3"]
    checksums = work / "SHA256SUMS"
    run([*options, remote + "SHA256SUMS", checksums])
    checksum = checksums.read_text(encoding="ascii").strip()
    match = re.fullmatch(r"([0-9a-f]{64})  snapshot\.tar\.gz", checksum)
    if not match:
        raise ValueError("Invalid remote checksum")
    target = work / "snapshot.tar.gz"
    if seed:
        shutil.copyfile(plain(seed), target)
    else:
        run([*options, remote + "snapshot.tar.gz", target], timeout=7200)
    if digest(target) != match[1]:
        raise ValueError("Downloaded snapshot checksum mismatch")
    manifest = server.verify_archive(target)
    if manifest["kind"] != name.split("-", 1)[0]:
        raise ValueError("Snapshot type mismatch")
    return target, match[1]


def entry_name(name):
    server.archive_name(name)
    for part in name.split("/"):
        if re.fullmatch(r"(?i)(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?", part) or any(ord(c) < 32 or c in '<>"|?*' for c in part):
            raise ValueError("Unsafe portable archive filename")
    if ":" in name or any(part.endswith((" ", ".")) for part in name.split("/")):
        raise ValueError("Unsafe portable archive path")


def verify_zip(path, destination=None):
    with zipfile.ZipFile(path) as bundle:
        names = bundle.namelist()
        for name in names:
            entry_name(name)
        if len(names) != len(set(x.casefold() for x in names)) or "MANIFEST.json" not in names:
            raise ValueError("Duplicate or missing portable manifest")
        if bundle.getinfo("MANIFEST.json").file_size > 16 * 1024 * 1024:
            raise ValueError("Oversized manifest")
        manifest = json.loads(bundle.read("MANIFEST.json"))
        if manifest.get("format") != 2 or set(names) != {"MANIFEST.json", *manifest["files"]}:
            raise ValueError("Invalid portable manifest")
        for name, record in manifest["files"].items():
            hasher = hashlib.sha256()
            size = 0
            with bundle.open(name) as stream:
                while chunk := stream.read(1024 * 1024):
                    hasher.update(chunk)
                    size += len(chunk)
            if size != record["bytes"] or hasher.hexdigest() != record["sha256"]:
                raise ValueError("Portable archive checksum mismatch")
        # Verify all content before writing any recovered files.
        if destination:
            for name in names:
                target = destination / name
                if destination.resolve() not in target.resolve().parents:
                    raise ValueError("Restore destination escaped")
                target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                with bundle.open(name) as source, target.open("xb") as output:
                    shutil.copyfileobj(source, output)
                target.chmod(0o600)
        return manifest


def pack_inputs(project, snapshot, output):
    project = plain(project)
    sources = [project / ".env.local"]
    for folder in ("src/config", "private-gallery"):
        source = plain(project / folder)
        if not source.is_dir():
            raise ValueError("Missing local backup input")
        for item in source.rglob("*"):
            plain(item)
            if item.is_file():
                sources.append(item)
    files = {"local/" + file.relative_to(project).as_posix(): plain(file) for file in sources}
    if snapshot:
        files["server/snapshot.tar.gz"] = snapshot
    manifest = {"format": 2, "createdAt": iso(), "serverIncluded": bool(snapshot), "files": {}}
    with zipfile.ZipFile(output, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=1) as bundle:
        for name, file in files.items():
            entry_name(name)
            manifest["files"][name] = {"bytes": file.stat().st_size, "sha256": digest(file)}
            bundle.write(file, name)
        bundle.writestr("MANIFEST.json", json.dumps(manifest, ensure_ascii=False))
    verify_zip(output)
    return manifest


def encrypt(config, source, destination, work, kind):
    pending = work / "sealed.age"
    run([config["age"], "-r", config["recipient"], "-o", pending, source], timeout=3600)
    checked = work / "roundtrip"
    run([config["age"], "-d", "-i", config["identity"], "-o", checked, pending], timeout=3600)
    if digest(source) != digest(checked):
        raise ValueError("Encrypted backup roundtrip mismatch")
    if kind == "full":
        server.verify_archive(checked)
    else:
        verify_zip(checked)
    checked.unlink()
    os.replace(pending, destination)
    return {"archive": destination.name, "bytes": destination.stat().st_size, "sha256": digest(destination)}


def prune(root, pattern, keep):
    if keep < 1:
        raise ValueError("Retention must keep at least one backup")
    candidates = sorted((p for p in root.iterdir() if pattern.fullmatch(p.name)), reverse=True)
    for old in candidates[keep:]:
        plain(old)
        if old.parent != root or not old.is_file():
            raise ValueError("Unsafe retention target")
        old.unlink()
        sidecar = old.with_suffix(old.suffix + ".json")
        if sidecar.exists():
            plain(sidecar).unlink()


def health(root, state=None):
    if state is None:
        status_file = root / "status.json"
        state = json.loads(status_file.read_text(encoding="utf-8")) if status_file.exists() else {}
    warnings = []
    for field, label, limit in (("dailyAt", "local daily backup", 48), ("fullAt", "off-server full backup", 216), ("serverDailyAt", "server daily backup", 48)):
        timestamp = state.get(field)
        if not timestamp or (now() - datetime.fromisoformat(timestamp)).total_seconds() / 3600 > limit:
            warnings.append(label + " missing or stale")
    if state.get("serverIncluded") is not True:
        warnings.append("latest daily backup does not include the server database/config")
    if state.get("lastAttemptOk") is not True:
        warnings.append("latest backup attempt failed or has not run")
    for field in ("dailyArchive", "fullArchive"):
        if state.get(field) and not (root / state[field]).is_file():
            warnings.append(field + " is missing")
    return {**state, "checkedAt": iso(), "ok": not warnings, "warnings": warnings}


def write_dashboard(root, state):
    atomic_json(root / "status.json", state)
    # Embedded state only: this private local page never makes network requests.
    data = json.dumps(state, ensure_ascii=True).replace("<", "\\u003c")
    html = """<!doctype html><meta charset=utf-8><title>Alter Ego 备份状态</title>
<style>body{font:18px system-ui;background:#f4f7fb;color:#22334a;max-width:900px;margin:5vh auto;padding:24px}main{background:white;padding:32px;border-radius:20px}h1{margin-top:0}pre{white-space:pre-wrap;overflow-wrap:anywhere}.bad{color:#b42318}.good{color:#067647}</style>
<main><h1>Alter Ego · 备份状态</h1><h2 id=result></h2><p id=warning></p><pre id=detail></pre><p>此页仅显示最近记录；电脑关机时不会取回备份。刷新页面可读取最新文件。</p></main><script>
const state=DATA; function render(){let warnings=[...(state.warnings||[])]; for(const [key,label,hours] of [['dailyAt','本机日备份',48],['fullAt','完整网站备份',216]]){if(!state[key]||(Date.now()-Date.parse(state[key]))/36e5>hours)warnings.push(label+'缺失或已过期');} if(!state.lastAttemptOk)warnings.push('最近一次备份未成功'); const bad=warnings.length>0; result.textContent=bad?'需要处理':'备份正常';result.className=bad?'bad':'good';warning.textContent=[...new Set(warnings)].join('；');detail.textContent=JSON.stringify(state,null,2);} render();setInterval(render,60000);
</script>""".replace("const state=DATA;", "const state=" + data + ";")
    (root / "备份状态.html").write_text(html, encoding="utf-8")


def backup(config, seed=None):
    project = plain(config["project"])
    root = plain(config["root"])
    if project == root or project in root.parents:
        raise ValueError("Store backups outside the repository")
    if not root.is_dir():
        raise ValueError("Initialize a private backup directory first")
    failures = []
    with lock(root), tempfile.TemporaryDirectory(prefix=".portable-", dir=root) as temp:
        state_file = root / "status.json"
        state = json.loads(state_file.read_text(encoding="utf-8")) if state_file.exists() else {}
        work = Path(temp)
        state.update(lastAttemptAt=iso(), lastAttemptOk=False)
        try:
            daily = None
            try:
                name, created = remote_latest(config, "daily")
                daily, _ = download(config, name, work)
                state["serverDailyAt"] = created
            except Exception as error:
                failures.append("daily fetch: " + str(error))
            raw = work / "inputs.zip"
            manifest = pack_inputs(project, daily, raw)
            target = root / ("inputs-" + now().strftime(STAMP) + ".zip.age")
            report = encrypt(config, raw, target, work, "inputs")
            atomic_json(target.with_suffix(target.suffix + ".json"), report)
            state.update(dailyAt=manifest["createdAt"], dailyArchive=target.name, serverIncluded=bool(daily))
            # Keep local-only backups on network failure, but never report them healthy.
            if daily:
                prune(root, INPUT_NAME, 30)
            try:
                name, created = remote_latest(config, "full")
                target = root / (name + ".tar.gz.age")
                if not target.exists():
                    raw_full, checksum = download(config, name, work, seed)
                    report = encrypt(config, raw_full, target, work, "full")
                    atomic_json(target.with_suffix(target.suffix + ".json"), {**report, "sourceSha256": checksum, "sourceCreatedAt": created})
                else:
                    metadata = json.loads(target.with_suffix(target.suffix + ".json").read_text())
                    if target.is_symlink() or metadata["sha256"] != digest(target):
                        raise ValueError("Existing full archive checksum mismatch")
                state.update(fullAt=created, fullArchive=target.name)
                prune(root, FULL_NAME, 4)
            except Exception as error:
                failures.append("full fetch: " + str(error))
            if failures:
                raise RuntimeError("; ".join(failures))
            state["lastAttemptOk"] = True
            state["lastSuccessAt"] = iso()
            state.pop("error", None)
        except Exception as error:
            state["error"] = str(error)
            raise
        finally:
            write_dashboard(root, health(root, state))
    return health(root)


def recover(archive, identity, age, destination):
    archive, identity, destination = plain(archive), plain(identity), plain(destination)
    if destination.exists():
        raise ValueError("Recovery destination must be a new directory")
    destination.mkdir(mode=0o700, parents=True)
    try:
        with tempfile.TemporaryDirectory(prefix=".decrypt-", dir=destination.parent) as temp:
            decoded = Path(temp) / "decoded"
            run([age, "-d", "-i", identity, "-o", decoded, archive], timeout=3600)
            if zipfile.is_zipfile(decoded):
                manifest = verify_zip(decoded, destination)
                server_archive = destination / "server/snapshot.tar.gz"
                if manifest["serverIncluded"]:
                    server.verify_archive(server_archive)
                return {"ok": True, "files": len(manifest["files"]), "serverIncluded": manifest["serverIncluded"]}
            manifest = server.verify_archive(decoded)
            server.verify_archive(decoded, destination)
            return {"ok": True, "kind": manifest["kind"], "files": len(manifest["files"]), "database": server.sqlite_report(destination / "data/waline.sqlite")}
    except BaseException:
        # Destination was created by this invocation, is private and never a production root.
        shutil.rmtree(destination)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("backup", "health", "recover"))
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--seed-full", type=Path)
    parser.add_argument("--archive", type=Path)
    parser.add_argument("--identity", type=Path)
    parser.add_argument("--age", default="age")
    parser.add_argument("--destination", type=Path)
    args = parser.parse_args()
    if args.command == "recover":
        if not all((args.archive, args.identity, args.destination)):
            parser.error("recover requires --archive, --identity and --destination")
        result = recover(args.archive, args.identity, args.age, args.destination)
    else:
        config = json.loads(args.config.read_text(encoding="utf-8-sig"))
        if args.command == "backup":
            result = backup(config, args.seed_full)
        else:
            root = plain(config["root"])
            with lock(root):
                result = health(root)
                write_dashboard(root, result)
    print(json.dumps(result, ensure_ascii=True))
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        print("Backup operation failed: " + str(error), file=sys.stderr)
        sys.exit(1)
