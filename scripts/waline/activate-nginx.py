#!/usr/bin/env python3
"""Enable the scoped reverse proxy only after an administrator exists."""
import shutil
import sqlite3
import subprocess
from datetime import datetime
from pathlib import Path

with sqlite3.connect('/var/lib/nanami-waline/waline.sqlite') as db:
    assert db.execute("SELECT COUNT(*) FROM wl_Users WHERE type='administrator'").fetchone()[0], 'Initialize the administrator first'
source = Path(__file__).resolve().with_name('nginx.conf')
local_source = source.with_name('nginx-admin-local.conf')
local_target = Path('/www/server/panel/vhost/nginx/nanami_waline_admin_local.conf')
local_previous = local_target.read_bytes() if local_target.exists() else None
target = Path('/www/server/panel/vhost/nginx/extension/nanami7-7.cn/waline.conf')
backup = Path('/var/backups/nanami-waline') / datetime.now().strftime('%Y%m%d-%H%M%S')
backup.mkdir(parents=True, exist_ok=False)
shutil.copy2('/www/server/panel/vhost/nginx/html_nanami7-7.cn.conf', backup / 'site.conf')
previous = target.read_bytes() if target.exists() else None
if previous is not None:
    (backup / 'waline.conf').write_bytes(previous)
target.write_bytes(source.read_bytes())
target.chmod(0o644)
if local_previous is not None:
    (backup / 'nginx-admin-local.conf').write_bytes(local_previous)
local_target.write_bytes(local_source.read_bytes())
local_target.chmod(0o644)
nginx = '/www/server/nginx/sbin/nginx'
try:
    subprocess.run([nginx, '-t'], check=True)
    subprocess.run([nginx, '-s', 'reload'], check=True)
except Exception:
    if local_previous is None:
        local_target.unlink()
    else:
        local_target.write_bytes(local_previous)
    if previous is None:
        target.unlink()
    else:
        target.write_bytes(previous)
    raise
print('NGINX_BACKUP=' + str(backup))
