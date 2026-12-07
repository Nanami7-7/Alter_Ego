#!/bin/sh
set -eu
[ "$(id -u)" -eq 0 ] || { echo 'Run as root.' >&2; exit 1; }
SOURCE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
install -d -m 0700 -o root -g root /var/backups/nanami
install -d -m 0755 -o root -g root /usr/local/lib/nanami-backup
install -m 0755 -o root -g root "$SOURCE/backup.py" /usr/local/lib/nanami-backup/backup.py
ln -sfn /usr/local/lib/nanami-backup/backup.py /usr/local/sbin/nanami-backup
install -m 0644 "$SOURCE/nanami-backup.service" /etc/systemd/system/nanami-backup.service
install -m 0644 "$SOURCE/nanami-backup.timer" /etc/systemd/system/nanami-backup.timer
python3 -m py_compile /usr/local/lib/nanami-backup/backup.py
systemd-analyze verify /etc/systemd/system/nanami-backup.service /etc/systemd/system/nanami-backup.timer
systemctl daemon-reload
systemctl enable --now nanami-backup.timer
printf '%s\n' 'Backup timer installed. First snapshot: nanami-backup snapshot --full'
