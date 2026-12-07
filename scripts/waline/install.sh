#!/bin/sh
set -eu
SOURCE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
NODE_VERSION=v26.14.0
NODE=/opt/node-$NODE_VERSION-linux-x64
APP=/opt/nanami-waline
DATA=/var/lib/nanami-waline
STAGE=/var/tmp/nanami-waline-install
[ "$(id -u)" = 0 ] || { echo "Run as root" >&2; exit 1; }
install -d -m 0755 "$STAGE"
if [ ! -x "$NODE/bin/node" ]; then
    cd "$STAGE"
    curl -fL --retry 2 --connect-timeout 20 "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt" -o SHASUMS256.txt
    curl -fL --retry 2 --connect-timeout 20 "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-linux-x64.tar.xz" -o node.tar.xz
    EXPECTED=$(awk "/ node-$NODE_VERSION-linux-x64.tar.xz\$/ { print \$1 }" SHASUMS256.txt)
    [ -n "$EXPECTED" ]
    printf '%s  %s\n' "$EXPECTED" node.tar.xz | sha256sum -c -
    tar -xJf node.tar.xz -C /opt
fi
id nanami-waline >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin nanami-waline
install -d -m 0755 -o nanami-waline -g nanami-waline "$APP"
install -d -m 0700 -o nanami-waline -g nanami-waline "$DATA" "$DATA/runtime"
install -m 0644 -o nanami-waline -g nanami-waline "$SOURCE/package.json" "$APP/package.json"
install -m 0644 "$SOURCE/start.cjs" "$APP/start.cjs"
install -m 0700 -o root -g root "$SOURCE/configure-mail.py" /usr/local/sbin/nanami-waline-configure-mail
export PATH="$NODE/bin:$PATH"
if [ ! -f "$STAGE/pnpm/bin/pnpm.cjs" ]; then
    curl -fL --retry 2 https://registry.npmjs.org/pnpm/-/pnpm-9.14.4.tgz -o "$STAGE/pnpm.tgz"
    mkdir -p "$STAGE/pnpm"
    tar -xzf "$STAGE/pnpm.tgz" -C "$STAGE/pnpm" --strip-components=1
fi
cd "$APP"
install -m 0644 -o nanami-waline -g nanami-waline "$SOURCE/pnpm-lock.yaml" "$APP/pnpm-lock.yaml"
runuser -u nanami-waline -- env PATH="$PATH" "$NODE/bin/node" "$STAGE/pnpm/bin/pnpm.cjs" install --prod --frozen-lockfile --reporter append-only
install -d -m 0755 "$APP/admin-assets"
install -m 0644 "$SOURCE/patch-admin.py" "$APP/patch-admin.py"
python3 "$APP/patch-admin.py" "$APP/node_modules/@waline/admin/dist/admin.js" "$APP/admin-assets/admin.js"
chmod 0644 "$APP/admin-assets/admin.js"
if [ ! -f "$DATA/waline.sqlite" ]; then
    sqlite3 "$DATA/waline.sqlite" < "$SOURCE/schema.sql"
    chown nanami-waline:nanami-waline "$DATA/waline.sqlite"
    chmod 0600 "$DATA/waline.sqlite"
fi
if [ ! -f /etc/nanami-waline.env ]; then
    python3 - <<'PY'
import os, pathlib, secrets
p = pathlib.Path('/etc/nanami-waline.env')
p.write_text('\n'.join([
    'NODE_ENV=production',
    'TZ=Asia/Shanghai',
    'SQLITE_PATH=/var/lib/nanami-waline',
    'SQLITE_DB=waline',
    'JWT_TOKEN=' + secrets.token_urlsafe(48),
    'SITE_NAME=「Alter Ego」',
    'SITE_URL=http://121.37.223.223',
    'SERVER_URL=/waline',
    'SECURE_DOMAINS=121.37.223.223,nanami7-7.cn,www.nanami7-7.cn,127.0.0.1,localhost',
    'OAUTH_URL=data:application/json,%7B%22services%22%3A%5B%5D%7D',
    'WALINE_ADMIN_MODULE_ASSET_URL=/waline-assets/admin.js',
    'COMMENT_AUDIT=true',
    'IPQPS=10',
    'DISABLE_REGION=true',
]) + '\n')
os.chmod(p, 0o600)
PY
fi
# Bust the administrator module cache after this pinned SQLite UI patch.
python3 - <<'PY'
import pathlib
p = pathlib.Path('/etc/nanami-waline.env')
key = 'WALINE_ADMIN_MODULE_ASSET_URL='
value = key + '/waline-assets/admin.js?v=nanami-feedback-1'
lines = p.read_text().splitlines()
if sum(line.startswith(key) for line in lines) > 1:
    raise SystemExit('Duplicate admin asset configuration; review environment')
updated = [value if line.startswith(key) else line for line in lines]
if not any(line.startswith(key) for line in lines):
    updated.append(value)
if updated != lines:
    p.write_text('\n'.join(updated) + '\n')
p.chmod(0o600)
PY
install -m 0644 "$SOURCE/nanami-waline.service" /etc/systemd/system/nanami-waline.service
systemd-analyze verify /etc/systemd/system/nanami-waline.service
systemctl daemon-reload
systemctl enable --now nanami-waline.service
systemctl restart nanami-waline.service
echo 'Waline installed; initialize the admin before exposing Nginx.'
