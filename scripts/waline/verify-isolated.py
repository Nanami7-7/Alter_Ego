#!/usr/bin/env python3
"""Rehearse a candidate on a copied SQLite DB in private mount/network/PID namespaces.

Invoke with unshare --mount --net --pid --fork --kill-child, never directly.
The parent must prepare DATA_COPY and CANDIDATE; no production writes or email.
"""
import hashlib
import json
import os
import pwd
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path


def main():
    candidate, copy, output = map(Path, sys.argv[1:])
    # Fail closed before mounting or opening a service if invoked outside unshare.
    for namespace in ("net", "mnt", "pid"):
        if os.readlink('/proc/self/ns/' + namespace) == os.readlink('/proc/1/ns/' + namespace):
            raise RuntimeError('Private namespaces required: ' + namespace)
    subprocess.run(['mount', '--make-rprivate', '/'], check=True)
    subprocess.run(['mount', '--bind', str(copy), '/var/lib/nanami-waline'], check=True)
    subprocess.run(['ip', 'link', 'set', 'lo', 'up'], check=True)
    report = {'ok': False, 'isolation': 'private mount/network/PID namespaces; copied SQLite; SMTP disabled', 'checks': {}}
    def check(name, value):
        report['checks'][name] = bool(value)
        if not value:
            raise RuntimeError('Check failed: ' + name)
    def get(route):
        req = urllib.request.Request('http://127.0.0.1:8360' + route,
            headers={'Origin': 'http://121.37.223.223', 'Referer': 'http://121.37.223.223/'})
        with urllib.request.urlopen(req, timeout=3) as response:
            return response.status, response.read()
    def digest():
        with sqlite3.connect('/var/lib/nanami-waline/waline.sqlite') as db:
            return hashlib.sha256('\n'.join(db.iterdump()).encode()).hexdigest()
    environment = os.environ.copy()
    for line in Path('/etc/nanami-waline.env').read_text().splitlines():
        if line.strip() and not line.lstrip().startswith('#') and '=' in line:
            key, value = line.split('=', 1)
            environment[key] = value.strip().strip('"').strip("'")
    for key in list(environment):
        if key.startswith(('SMTP_', 'MAIL_')):
            environment.pop(key)
    environment.update(SQLITE_PATH='/var/lib/nanami-waline', SQLITE_DB='waline', NODE_ENV='production')
    node = '/opt/node-v26.14.0-linux-x64/bin/node'
    account = pwd.getpwnam('nanami-waline')
    process = None
    try:
        regression = subprocess.run([node, str(candidate / 'dependency-regression.cjs')], cwd=candidate,
            env=environment, user=account.pw_uid, group=account.pw_gid, capture_output=True, text=True, timeout=45)
        check('dependency HTTP and encoding regression', regression.returncode == 0)
        report['dependencies'] = json.loads(regression.stdout)
        before = digest()
        with (output.parent / 'rehearsal-service.log').open('wb') as log:
            process = subprocess.Popen([node, '--max-old-space-size=256', str(candidate / 'start.cjs')],
                cwd=candidate, env=environment, user=account.pw_uid, group=account.pw_gid, stdout=log, stderr=log)
            for _ in range(100):
                if process.poll() is not None:
                    raise RuntimeError('Candidate exited; inspect private rehearsal log')
                try:
                    status, body = get('/api/comment?path=%2Fguestbook%2F&pageSize=10'); break
                except (OSError, urllib.error.URLError):
                    time.sleep(.2)
            else:
                raise RuntimeError('Candidate did not start')
            data = json.loads(body)
            check('comments API success', status == 200 and data.get('errno') == 0 and isinstance(data.get('data'), dict))
            status, body = get('/comment?path=%2Fguestbook%2F&pageSize=10')
            check('legacy comment route', status == 200 and isinstance(json.loads(body).get('data'), list))
            status, body = get('/ui')
            check('admin shell and patched asset URL', status == 200 and b'/waline-assets/admin.js' in body)
            status, body = get('/api/user')
            public_users = json.loads(body)
            entries = public_users.get('data')
            allowed = {'count', 'level', 'nick', 'link', 'avatar', 'label'}
            check('public contributor list has only public fields', status == 200 and public_users.get('errno') == 0
                  and isinstance(entries, list) and all(isinstance(entry, dict) and set(entry) <= allowed for entry in entries))
            try:
                status, body = get('/api/user?email=rehearsal-no-account%40example.invalid')
                data = json.loads(body)
                denied = data.get('errno', 0) != 0
            except urllib.error.HTTPError as error:
                denied = error.code in (401, 403)
            check('anonymous account lookup blocked', denied)
        process.terminate(); process.wait(timeout=15); process = None
        with sqlite3.connect('/var/lib/nanami-waline/waline.sqlite') as db:
            check('database integrity', db.execute('pragma quick_check').fetchone()[0] == 'ok')
        check('comments and administrator data unchanged', before == digest())
        check('existing admin feedback patch retained', b'nanami-feedback-1' in (candidate/'admin-assets/admin.js').read_bytes())
        report['ok'] = True
    except Exception as error:
        report['error'] = str(error)
    finally:
        if process is not None:
            process.terminate()
            try: process.wait(timeout=15)
            except subprocess.TimeoutExpired: process.kill(); process.wait()
        output.write_text(json.dumps(report, indent=2) + '\n')
        print(json.dumps(report))
    return 0 if report['ok'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
