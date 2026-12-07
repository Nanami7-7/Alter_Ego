#!/bin/sh
# Isolated Ubuntu userspace, no production directories mounted inside.
set -eu
LAB=/var/lib/nanami-recovery-lab
ROOT=$LAB/rootfs
[ "$(id -u)" = 0 ] || exit 1
[ ! -e "$ROOT" ] || { echo 'Lab already exists; inspect it before reuse.' >&2; exit 1; }
umask 077
install -d -m 0700 "$LAB" "$ROOT"
curl -fsSL --retry 2 --max-time 600 https://cdimage.ubuntu.com/ubuntu-base/releases/24.04/release/ubuntu-base-24.04.3-base-amd64.tar.gz -o "$LAB/base.tar.gz"
printf '%s  %s\n' 6bc2cde3930ad088b3bb46fa45279e96d25bc3810f209850ecbe4722711874f9 "$LAB/base.tar.gz" | sha256sum -c -
tar -xzf "$LAB/base.tar.gz" -C "$ROOT" --numeric-owner
chmod 755 "$ROOT"
rm -f "$ROOT/etc/resolv.conf"
cp /etc/resolv.conf "$ROOT/etc/resolv.conf"
# Deny package maintainer scripts starting daemons during installation.
printf '#!/bin/sh\nexit 101\n' > "$ROOT/usr/sbin/policy-rc.d"
chmod 755 "$ROOT/usr/sbin/policy-rc.d"
for item in 'null 1 3' 'zero 1 5' 'random 1 8' 'urandom 1 9'; do
    set -- $item
    [ -e "$ROOT/dev/$1" ] || mknod -m 666 "$ROOT/dev/$1" c "$2" "$3"
done
chroot "$ROOT" /bin/sh -c 'export DEBIAN_FRONTEND=noninteractive; apt-get update -qq; apt-get install -y --no-install-recommends nginx-light python3 nodejs npm age iproute2 ca-certificates curl libatomic1 > /var/log/lab-install.log 2>&1; NODE_OPTIONS=--dns-result-order=ipv4first npm install -g pnpm@9.14.4 --fetch-retries=1 --fetch-timeout=30000 >> /var/log/lab-install.log 2>&1; apt-get clean'
chroot "$ROOT" /bin/sh -c 'python3 --version; node --version; pnpm --version; nginx -v; age --version'
printf '%s\n' 'Linux recovery userspace prepared; applications have not been started.'
