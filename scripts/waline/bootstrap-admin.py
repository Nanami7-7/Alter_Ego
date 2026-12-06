#!/usr/bin/env python3
"""Initialize a private administrator before the reverse proxy is enabled."""
import json
import os
import secrets
import sqlite3
import urllib.request
from pathlib import Path

credentials = Path('/root/nanami-waline-admin.json')
with sqlite3.connect('/var/lib/nanami-waline/waline.sqlite') as db:
    admins = db.execute("SELECT id FROM wl_Users WHERE type='administrator'").fetchall()
    users = db.execute('SELECT COUNT(*) FROM wl_Users').fetchone()[0]
if admins:
    print('Administrator already exists; no account changes.')
    raise SystemExit(0)
if users:
    raise RuntimeError('Existing users found without an administrator; manual review required.')
account = {
    'email': 'admin@nanami7-7.cn',
    'password': secrets.token_urlsafe(24),
    'display_name': 'Nanami',
}
# Save before the request so an interrupted request cannot lose the credentials.
fd = os.open(credentials, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
with os.fdopen(fd, 'w') as output:
    json.dump(account, output, ensure_ascii=False, indent=2)
request = urllib.request.Request(
    'http://127.0.0.1:8360/api/user',
    data=json.dumps(account).encode(),
    headers={'Content-Type': 'application/json', 'Origin': 'http://127.0.0.1', 'Referer': 'http://127.0.0.1/'},
)
with urllib.request.urlopen(request, timeout=30) as response:
    payload = json.load(response)
if payload.get('errno'):
    raise RuntimeError('Administrator initialization failed: ' + str(payload.get('errmsg')))
with sqlite3.connect('/var/lib/nanami-waline/waline.sqlite') as db:
    row = db.execute("SELECT id, display_name FROM wl_Users WHERE type='administrator'").fetchone()
assert row
print(json.dumps({'administrator_id': row[0], 'display_name': row[1], 'credentials_file': str(credentials)}))
