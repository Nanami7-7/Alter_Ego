#!/bin/sh
set -eu
LAB=/var/lib/nanami-recovery-lab
ROOT=$LAB/rootfs
curl -fsSL --max-time 60 https://nodejs.org/dist/v26.14.0/SHASUMS256.txt -o "$LAB/node-SHA256SUMS"
curl -fsSL --retry 2 --max-time 600 https://nodejs.org/dist/v26.14.0/node-v26.14.0-linux-x64.tar.xz -o "$LAB/node-v26.14.0-linux-x64.tar.xz"
(cd "$LAB"; grep '  node-v26.14.0-linux-x64.tar.xz$' node-SHA256SUMS | sha256sum -c -)
tar -xJf "$LAB/node-v26.14.0-linux-x64.tar.xz" -C "$ROOT/opt"
ln -sf /opt/node-v26.14.0-linux-x64/bin/node "$ROOT/usr/local/bin/node"
chroot "$ROOT" /usr/local/bin/node --version
# Install the restored lockfile only after this matching Node runtime is ready.
