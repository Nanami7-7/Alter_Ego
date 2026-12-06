#!/bin/sh
set -eu
SOURCE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SERVICE=nanami-server-status.service
LIB=/usr/local/lib/nanami-server-status
UNIT=/etc/systemd/system/$SERVICE
NGINX=/www/server/nginx/sbin/nginx
CONF=/www/server/panel/vhost/nginx/extension/nanami7-7.cn/server-status.conf
if [ "$(id -u)" != 0 ]; then echo "Run as root" >&2; exit 1; fi
if [ ! -d "$(dirname "$CONF")" ]; then echo "Nanami site include directory not found" >&2; exit 1; fi
STAMP=$(date +%Y%m%d-%H%M%S)
BACKUP=/var/backups/nanami-server-status/$STAMP
install -d -m 0755 "$LIB"
install -d -m 0700 "$BACKUP"
for FILE in "$UNIT" "$CONF" "$LIB/collect.py"; do
    if [ -f "$FILE" ]; then cp -p "$FILE" "$BACKUP/$(basename "$FILE")"; fi
done
install -m 0644 "$SOURCE/collect.py" "$LIB/collect.py"
install -m 0644 "$SOURCE/$SERVICE" "$UNIT"
systemd-analyze verify "$UNIT"
systemctl daemon-reload
systemctl enable --now "$SERVICE"
systemctl restart "$SERVICE"
sleep 2
systemctl is-active --quiet "$SERVICE"
python3 -c 'import json; from pathlib import Path; d=json.loads(Path("/run/nanami-server-status/status.json").read_text()); assert d["ok"]'
install -m 0644 "$SOURCE/nginx.conf" "$CONF"
if ! "$NGINX" -t; then
    if [ -f "$BACKUP/server-status.conf" ]; then
        cp -p "$BACKUP/server-status.conf" "$CONF"
    else
        unlink "$CONF"
    fi
    echo "Nginx validation failed; site config restored" >&2
    exit 1
fi
"$NGINX" -s reload
printf 'Collector active. Backup: %s\n' "$BACKUP"
curl --fail --silent --show-error --max-time 10 --retry 5 --retry-all-errors --retry-delay 1 -H 'Host: nanami7-7.cn' http://127.0.0.1/api/server-status
printf '\n'
