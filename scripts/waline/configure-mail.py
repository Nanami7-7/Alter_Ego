#!/usr/bin/env python3
"""Configure QQ SMTP interactively; credentials never enter command arguments."""
import getpass
import json
import os
from pathlib import Path
import re
import smtplib
import ssl
import stat
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from urllib.request import Request, urlopen
import warnings

ENV_FILE = Path('/etc/nanami-waline.env')
BACKUP_DIR = Path('/var/backups/nanami-waline')
SERVICE = 'nanami-waline.service'
DEFAULT_EMAIL = '597458410@qq.com'
MAIL_KEYS = frozenset((
    'SMTP_SERVICE', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER',
    'SMTP_PASS', 'SENDER_NAME', 'SENDER_EMAIL', 'AUTHOR_EMAIL',
    'DISABLE_AUTHOR_NOTIFY',
))


class SetupError(Exception):
    """An error whose text contains no credentials."""


def quote_env(value):
    if any(ord(c) < 32 or ord(c) == 127 for c in value):
        raise SetupError('Configuration values must not contain control characters.')
    # systemd EnvironmentFile double quotes: backslash, quote, dollar, backtick.
    return '"' + re.sub(r'([\\"$`])', r'\\\1', value) + '"'


def update_environment(original, values):
    text = original.decode('utf-8')
    lines = text.splitlines(keepends=True)
    seen = set()
    result = []
    for line in lines:
        if line.rstrip('\r\n').endswith('\\'):
            raise SetupError('Environment contains line continuations; review it manually.')
        match = re.match(r'^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=', line)
        key = match.group(1) if match else None
        if key in MAIL_KEYS:
            if key in seen:
                raise SetupError('Duplicate mail configuration keys; review environment first.')
            seen.add(key)
            result.append(key + '=' + quote_env(values[key]) + '\n')
        else:
            result.append(line)
    if result and not result[-1].endswith(('\n', '\r')):
        result.append('\n')
    for key in sorted(MAIL_KEYS - seen):
        result.append(key + '=' + quote_env(values[key]) + '\n')
    return ''.join(result).encode('utf-8')


def atomic_write(path, data):
    fd, temporary = tempfile.mkstemp(prefix='.' + path.name + '-', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as stream:
            os.fchmod(stream.fileno(), 0o600)
            os.fchown(stream.fileno(), 0, 0)
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def verify_login(email, password):
    try:
        with smtplib.SMTP_SSL(
            'smtp.qq.com', 465, timeout=20, context=ssl.create_default_context()
        ) as smtp:
            smtp.login(email, password)
    except smtplib.SMTPAuthenticationError:
        raise SetupError('QQ SMTP login failed. Check the mailbox and SMTP authorization code.') from None
    except (OSError, smtplib.SMTPException):
        raise SetupError('Could not verify QQ SMTP over TLS; nothing has been changed.') from None


def restart_service():
    subprocess.run(
        ['systemctl', 'restart', SERVICE], check=True, timeout=30,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )


def service_ready():
    try:
        active = subprocess.run(
            ['systemctl', 'is-active', '--quiet', SERVICE], timeout=5,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        ).returncode == 0
        if not active:
            return False
        request = Request(
            'http://127.0.0.1:8360/api/comment?path=%2Fguestbook%2F&pageSize=1&lang=zh-CN',
            headers={'Origin': 'http://127.0.0.1', 'Referer': 'http://127.0.0.1/',
                     'Accept': 'application/json', 'User-Agent': 'Nanami-mail-setup'},
        )
        with urlopen(request, timeout=2) as response:
            return json.loads(response.read(131072)).get('errno') == 0
    except (OSError, ValueError, subprocess.SubprocessError):
        return False


def wait_ready(timeout=40):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if service_ready():
            return True
        time.sleep(1)
    return False


def ensure_backup_directory():
    try:
        BACKUP_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
        # Do not follow a symlink or change a directory owned by another user.
        fd = os.open(BACKUP_DIR, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            info = os.fstat(fd)
            if not stat.S_ISDIR(info.st_mode) or info.st_uid != 0:
                raise SetupError('Backup directory must be a root-owned directory, not a symlink.')
            # Existing backups used 0755; tighten only this directory, not its contents.
            if stat.S_IMODE(info.st_mode) != 0o700:
                os.fchmod(fd, 0o700)
            if stat.S_IMODE(os.fstat(fd).st_mode) != 0o700:
                raise SetupError('Could not set backup directory permissions to 0700.')
        finally:
            os.close(fd)
    except OSError:
        raise SetupError('Could not prepare the root-only backup directory.') from None


def backup_environment(original):
    ensure_backup_directory()
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    fd, name = tempfile.mkstemp(prefix='mail-env-' + stamp + '-', dir=BACKUP_DIR)
    with os.fdopen(fd, 'wb') as stream:
        os.fchmod(stream.fileno(), 0o600)
        stream.write(original)
        stream.flush()
        os.fsync(stream.fileno())
    return Path(name)


def apply_configuration(original, updated):
    if ENV_FILE.read_bytes() != original:
        raise SetupError('Environment changed during setup; run the command again.')
    backup = backup_environment(original)
    installed = False
    try:
        atomic_write(ENV_FILE, updated)
        installed = True
        restart_service()
        if not wait_ready():
            raise SetupError('Comment service did not become ready.')
    except BaseException:
        if not installed:
            raise
        try:
            atomic_write(ENV_FILE, original)
            restart_service()
            recovered = wait_ready()
        except BaseException:
            recovered = False
        if recovered:
            raise SetupError('Activation failed. Previous configuration and service restored.') from None
        raise SetupError('Activation failed. Recovery needs attention; keep the root-only backup: ' + str(backup)) from None
    return backup


def main():
    if not hasattr(os, 'geteuid') or os.geteuid() != 0:
        raise SetupError('Run this tool as root on the server.')
    if len(sys.argv) != 1:
        raise SetupError('Do not pass the authorization code as a command argument.')
    if not sys.stdin.isatty() or not sys.stdout.isatty():
        raise SetupError('Use your interactive terminal: ssh -t hw /usr/local/sbin/nanami-waline-configure-mail')
    info = ENV_FILE.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o077:
        raise SetupError('Environment must be a root-owned regular file with mode 0600.')
    original = ENV_FILE.read_bytes()
    # Validate structure before requesting the credential or making network requests.
    update_environment(original, dict.fromkeys(MAIL_KEYS, ''))
    if not service_ready():
        raise SetupError('Comment service is not currently healthy; no changes made.')
    ensure_backup_directory()
    print('Nanami comment email setup (QQ Mail)')
    print('The authorization code stays hidden. This tool does NOT send a test email.')
    print('New-comment receiver and sender use the same mailbox.')
    email = input('QQ mailbox [' + DEFAULT_EMAIL + ']: ').strip() or DEFAULT_EMAIL
    if not re.fullmatch(r'[A-Za-z0-9._%+-]+@qq\.com', email, flags=re.IGNORECASE):
        raise SetupError('Enter a valid QQ mailbox ending in @qq.com.')
    with warnings.catch_warnings():
        warnings.simplefilter('error', getpass.GetPassWarning)
        try:
            password = getpass.getpass('QQ SMTP authorization code (hidden): ').strip()
        except getpass.GetPassWarning:
            raise SetupError('Hidden input is unavailable. Use an interactive SSH terminal.') from None
    if not password or len(password) > 256 or not re.fullmatch(r'[\x21-\x7e]+', password):
        raise SetupError('Authorization code is empty or contains unsupported characters.')
    print('Verifying QQ SMTP login over TLS...')
    verify_login(email, password)
    print('SMTP login verified. Saving root-only configuration and restarting comments...')
    values = {
        'SMTP_SERVICE': '', 'SMTP_HOST': 'smtp.qq.com', 'SMTP_PORT': '465',
        'SMTP_SECURE': 'true', 'SMTP_USER': email, 'SMTP_PASS': password,
        'SENDER_NAME': 'Nanami', 'SENDER_EMAIL': email, 'AUTHOR_EMAIL': email,
        # Waline treats any nonempty DISABLE_AUTHOR_NOTIFY value as true.
        'DISABLE_AUTHOR_NOTIFY': '',
    }
    updated = update_environment(original, values)
    del password, values
    backup = apply_configuration(original, updated)
    del updated
    print('SUCCESS: SMTP login verified, mail settings saved, comment service healthy.')
    print('No test email was sent. Delivery can be checked later with a real comment/reply.')
    print('Previous configuration backup (root only): ' + str(backup))


if __name__ == '__main__':
    try:
        main()
    except (SetupError, KeyboardInterrupt, EOFError) as error:
        message = str(error) if isinstance(error, SetupError) else 'Cancelled.'
        print('ERROR: ' + message, file=sys.stderr)
        sys.exit(1)
    except Exception:
        # Never print arbitrary SMTP/process exceptions or a traceback containing secrets.
        print('ERROR: Setup could not finish. No credential details are displayed.', file=sys.stderr)
        sys.exit(1)
