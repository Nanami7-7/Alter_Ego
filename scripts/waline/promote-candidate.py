#!/usr/bin/env python3
"""Promote a successfully rehearsed Waline candidate; automatically restore code on failure.

Root only. Takes the private stage directory containing state.json/rehearsal.json.
Never restores the database or changes SMTP/configuration. Keep this directory
and the returned old application path together until a later reviewed cleanup.
"""
import hashlib
import json
import os
import sqlite3
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

APP = Path('/opt/nanami-waline')
DB = '/var/lib/nanami-waline/waline.sqlite'
SERVICE = 'nanami-waline'


def digest():
    with sqlite3.connect('file:' + DB + '?mode=ro', uri=True) as db:
        if db.execute('pragma quick_check').fetchone()[0] != 'ok':
            raise RuntimeError('SQLite integrity failed')
        return hashlib.sha256('\n'.join(db.iterdump()).encode()).hexdigest()


def ready():
    for _ in range(100):
        try:
            req = urllib.request.Request('http://127.0.0.1:8360/api/comment?path=%2Fguestbook%2F&pageSize=10',
                headers={'Origin':'http://121.37.223.223','Referer':'http://121.37.223.223/'})
            with urllib.request.urlopen(req,timeout=2) as response:
                data = json.load(response)
                if response.status == 200 and data.get('errno') == 0 and isinstance(data.get('data'), dict):
                    return
        except (OSError, ValueError):
            pass
        time.sleep(.2)
    raise RuntimeError('Service readiness failed')



def rollback(base):
    state = json.loads((base/'state.json').read_text())
    promotion = json.loads((base/'promotion.json').read_text())
    old = Path(promotion['rollback'])
    parked = Path(state['candidate'])
    if old.parent != Path('/opt') or old.name != 'nanami-waline-rollback-' + base.name.removeprefix('deps-'):
        raise RuntimeError('Unexpected rollback path')
    if parked.parent != Path('/opt') or not parked.name.startswith('nanami-waline-candidate-') or parked.exists():
        raise RuntimeError('Unexpected candidate parking path')
    if APP.is_symlink() or old.is_symlink() or not old.is_dir():
        raise RuntimeError('Rollback directories changed')
    for root, expected in [(APP,json.loads((base/'candidate-hashes.json').read_text())), (old,state['hashes'])]:
        for name, value in expected.items():
            path = root/name
            if not path.resolve().is_relative_to(root.resolve()) or hashlib.sha256(path.read_bytes()).hexdigest() != value:
                raise RuntimeError('Code changed since deployment; review before rollback')
    subprocess.run(['systemctl','stop',SERVICE],check=True)
    parked_new = restored_old = False
    try:
        before = digest()
        APP.rename(parked); parked_new = True
        old.rename(APP); restored_old = True
        subprocess.run(['systemctl','start',SERVICE],check=True)
        ready()
        if before != digest(): raise RuntimeError('Database changed during rollback')
    except Exception:
        subprocess.run(['systemctl','stop',SERVICE],check=False)
        if restored_old: APP.rename(old)
        if parked_new: parked.rename(APP)
        subprocess.run(['systemctl','start',SERVICE],check=True); ready()
        raise
    result = {'ok':True,'rolledBack':True,'databaseUnchanged':True}
    (base/'rollback.json').write_text(json.dumps(result)+'\n')
    print(json.dumps(result))


def main():
    if os.geteuid() != 0:
        raise RuntimeError('Run as root')
    os.umask(0o077)
    base = Path(sys.argv[1]).resolve(strict=True)
    if base.parent != Path('/var/backups/nanami-waline') or not base.name.startswith('deps-'):
        raise RuntimeError('Unexpected stage directory')
    if len(sys.argv) == 3 and sys.argv[2] == '--rollback':
        rollback(base); return
    if len(sys.argv) != 2:
        raise RuntimeError('Usage: promote-candidate.py STAGE [--rollback]')
    state = json.loads((base/'state.json').read_text())
    if state['original'] != str(APP) or state['base'] != str(base):
        raise RuntimeError('Unexpected stage identity')
    candidate = Path(state['candidate'])
    if candidate.parent != Path('/opt') or not candidate.name.startswith('nanami-waline-candidate-') or candidate.is_symlink():
        raise RuntimeError('Unexpected candidate path')
    if APP.is_symlink() or not candidate.is_dir():
        raise RuntimeError('Application paths changed')
    report = json.loads((base/'rehearsal.json').read_text())
    if not report.get('ok') or not all(report.get('checks', {}).values()) or not report.get('checks'):
        raise RuntimeError('Successful isolated rehearsal required')
    validated = json.loads((base/'candidate-hashes.json').read_text())
    for name, expected in validated.items():
        target = candidate/name
        if not target.resolve().is_relative_to(candidate.resolve()) or hashlib.sha256(target.read_bytes()).hexdigest() != expected:
            raise RuntimeError('Candidate changed after rehearsal: ' + name)
    for name, expected in state['hashes'].items():
        if hashlib.sha256((APP/name).read_bytes()).hexdigest() != expected:
            raise RuntimeError('Production changed since staging: ' + name)
    rollback = APP.with_name('nanami-waline-rollback-' + base.name.removeprefix('deps-'))
    if rollback.exists():
        raise RuntimeError('Rollback path already exists')
    moved_old = moved_new = False
    subprocess.run(['systemctl','stop',SERVICE], check=True)
    try:
        before = digest()
        APP.rename(rollback); moved_old = True
        candidate.rename(APP); moved_new = True
        subprocess.run(['systemctl','start',SERVICE], check=True)
        ready()
        if before != digest():
            raise RuntimeError('Database changed during code-only promotion; manual review required')
        subprocess.run(['systemctl','is-active','--quiet',SERVICE], check=True)
        result = {'ok':True,'app':str(APP),'rollback':str(rollback),'databaseUnchanged':True,
                  'siteFilesChanged':False,'envChanged':False}
        (base/'promotion.json').write_text(json.dumps(result,indent=2)+'\n')
        print(json.dumps(result))
    except Exception:
        subprocess.run(['systemctl','stop',SERVICE],check=False)
        if moved_new: APP.rename(candidate)
        if moved_old: rollback.rename(APP)
        subprocess.run(['systemctl','start',SERVICE],check=True)
        ready()
        (base/'promotion-failed.json').write_text(json.dumps({'ok':False,'oldCodeRestored':True})+'\n')
        raise


if __name__ == '__main__':
    import fcntl
    with open('/run/lock/nanami-waline-release.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
