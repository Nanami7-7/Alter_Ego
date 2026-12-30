"""Read-only release gates. Reports stay outside dist and never include secret values."""
import argparse
import gzip
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from urllib.parse import quote, unquote, urljoin, urlsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
ROUTES = ('/', '/about/', '/gallery/', '/gallery/illustrations/', '/gallery/private/',
          '/guestbook/', '/analytics/', '/blog-changelog/')
SENSITIVE = {'.env', '.git', '.ssh', '.site-studio', 'site-studio', '__site-studio', 'private-gallery', 'age-identity.txt',
             'snapshot.tar.gz', 'backup-config.json', 'id_rsa', 'id_ed25519'}


def digest(file):
    with file.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def forbidden(relative):
    parts = Path(relative).parts
    return any(p.lower() in SENSITIVE or p.lower().startswith('.env.') or
               p.lower().endswith(('.pem', '.key', '.p12', '.pfx', '.sqlite', '.db', '.dpapi', '.age', '.enc'))
               for p in parts)


class Assets(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.urls = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in ('img', 'script', 'video', 'audio', 'source', 'iframe') and attrs.get('src'):
            self.urls.append(attrs['src'])
        if tag == 'div' and attrs.get('data-section-src'):
            self.urls.append(attrs['data-section-src'])
        if tag == 'video' and attrs.get('poster'):
            self.urls.append(attrs['poster'])
        if tag == 'link' and set(attrs.get('rel', '').split()) & {'stylesheet', 'icon', 'preload', 'modulepreload'} and attrs.get('href'):
            self.urls.append(attrs['href'])
        # Data URLs can contain commas; only inspect ordinary responsive candidates.
        if tag in ('img', 'source') and attrs.get('srcset') and 'data:' not in attrs['srcset']:
            self.urls.extend(p.strip().split()[0] for p in attrs['srcset'].split(',') if p.strip())


def resolve_asset(dist, page, value):
    if value.startswith('#'):
        return None
    url = urlsplit(urljoin('https://release.invalid/' + page, value))
    if url.netloc != 'release.invalid' or url.scheme not in ('http', 'https'):
        return None
    target = dist / unquote(url.path).lstrip('/')
    if not target.resolve().is_relative_to(dist.resolve()):
        raise ValueError('Asset escapes dist')
    if target.is_dir():
        target /= 'index.html'
    return target


def inspect(root=ROOT, output='dist'):
    if output != 'dist' and not re.fullmatch(r'\.site-studio/releases/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/build', output):
        raise ValueError('Invalid Studio build output directory')
    dist = root / output
    if dist.resolve() != root.resolve() / output:
        raise ValueError('Build output must not be redirected through links')
    errors, warnings, files = [], [], []
    if not dist.is_dir():
        return {'errors': ['dist is missing; build first'], 'warnings': [], 'files': []}
    for directory in (root / 'public', dist):
        for file in directory.rglob('*'):
            relative = file.relative_to(directory).as_posix()
            if file.is_symlink():
                errors.append(f'Symlink in {directory.name}: {relative}')
            if forbidden(relative):
                errors.append(f'Private file in {directory.name}: {relative}')
            if relative.startswith('gallery/private/') and relative not in ('gallery/private/.gitkeep', 'gallery/private/index.html'):
                errors.append(f'Unexpected private album output: {directory.name}/{relative}')
    for route in ROUTES:
        if not (dist / route.lstrip('/') / 'index.html').is_file():
            errors.append(f'Missing route: {route}')
    reachable_css = set()
    for page in dist.rglob('*.html'):
        parser = Assets()
        parser.feed(page.read_text(encoding='utf-8'))
        for url in parser.urls:
            try:
                asset = resolve_asset(dist, page.relative_to(dist).as_posix(), url)
                if asset is not None and asset.suffix == '.css':
                    reachable_css.add(asset.resolve())
                if asset is not None and not asset.is_file():
                    errors.append(f'Missing HTML asset: {page.relative_to(dist)} -> {url}')
            except ValueError:
                errors.append(f'Invalid asset URL in {page.relative_to(dist)}')
    # Follow CSS dependencies from HTML; keep unused template CSS findings as warnings.
    css_links = {}
    for css in dist.rglob('*.css'):
        css_links[css.resolve()] = []
        for match in re.finditer(r'''url\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s)]+))\s*\)''', css.read_text(encoding='utf-8')):
            url = next(value for value in match.groups() if value is not None)
            asset = resolve_asset(dist, css.relative_to(dist).as_posix(), url)
            if asset is not None:
                css_links[css.resolve()].append(asset)
    pending = list(reachable_css)
    while pending:
        for asset in css_links.get(pending.pop(), []):
            if asset.suffix == '.css' and asset.resolve() not in reachable_css:
                reachable_css.add(asset.resolve())
                pending.append(asset.resolve())
    unused_missing = 0
    for css, assets in css_links.items():
        for asset in assets:
            if not asset.is_file():
                if css in reachable_css:
                    errors.append(f'Missing CSS asset: {css.relative_to(dist)} -> {asset.relative_to(dist)}')
                else:
                    unused_missing += 1
    if unused_missing:
        warnings.append(f'{unused_missing} unresolved references in CSS not linked from built HTML; recheck if enabling corresponding article templates')
    config = (root / 'src/config/siteConfig.ts').read_text(encoding='utf-8')
    version = re.search(r'blogVersion:\s*"[^"]*?(v\d+\.\d+\.\d+)"', config)
    history = (root / 'src/data/blog-changelog.ts').read_text(encoding='utf-8')
    if not version or not re.search(r'version:\s*"' + re.escape(version[1]) + '"', history):
        errors.append('Site version is missing from blog changelog')
    home = dist / 'index.html'
    if home.exists() and 'Alter Ego' not in home.read_text(encoding='utf-8'):
        errors.append('Site name Alter Ego is absent from homepage')
    inputs = list((root / 'private-gallery').rglob('*.enc'))
    private = dist / 'gallery/private/index.html'
    if inputs and (not private.exists() or 'encrypted-container' not in private.read_text(encoding='utf-8')):
        errors.append('Private inputs exist but encrypted album output is missing')
    if not inputs:
        warnings.append('No private inputs in this checkout; private album requires owner-side acceptance before publishing')
    for file in sorted(dist.rglob('*')):
        if file.is_file() and not file.is_symlink():
            files.append({'path': file.relative_to(dist).as_posix(), 'bytes': file.stat().st_size, 'sha256': digest(file)})
    by_path = {f['path']: f for f in files}
    for directory in ('public/gallery/illustrations', 'public/gallery-originals/illustrations'):
        for original in (root / directory).rglob('*'):
            if original.is_file() and not original.is_symlink():
                key = original.relative_to(root / 'public').as_posix()
                if key not in by_path or digest(original) != by_path[key]['sha256']:
                    errors.append(f'Public gallery original missing or changed in output: {key}')
    videos = [f for f in files if 'floral-playback-4k' in f['path'] and f['path'].endswith('.webm')]
    if not videos:
        errors.append('4K intro playback asset is missing')
    return {'errors': sorted(set(errors)), 'warnings': warnings, 'version': version[1] if version else None,
            'files': files, 'fileCount': len(files), 'totalBytes': sum(f['bytes'] for f in files)}


def run(command, folder, label, timeout=1800):
    executable = shutil.which(command[0])
    if not executable:
        return {'step': label, 'exitCode': 127, 'error': f'{command[0]} unavailable'}
    with (folder / f'{label}.log').open('w', encoding='utf-8') as log:
        try:
            result = subprocess.run([executable, *command[1:]], cwd=ROOT, stdout=log,
                                    stderr=subprocess.STDOUT, timeout=timeout)
            return {'step': label, 'exitCode': result.returncode}
        except subprocess.TimeoutExpired:
            return {'step': label, 'exitCode': 124, 'error': 'timeout'}


def valid_comments(data):
    if not isinstance(data, dict):
        return False
    if 'errno' in data:
        if data['errno'] != 0:
            return False
        data = data.get('data')
    return isinstance(data, dict) and isinstance(data.get('data'), list) and type(data.get('count')) is int and data['count'] >= 0


def check_feed(origin, entry, match_build):
    """Check the negotiated representation against the uncompressed build, with a read limit."""
    request = Request(origin + '/rss.xml', headers={'Accept-Encoding': 'gzip'})
    result = {'path': '/rss.xml', 'ok': False}
    try:
        with urlopen(request, timeout=60) as response:
            headers = response.headers
            vary = {v.strip().lower() for line in headers.get_all('Vary', []) for v in line.split(',')}
            compressed = headers.get('Content-Encoding', '').lower() == 'gzip'
            result.update(status=response.status, gzip=compressed, varies='accept-encoding' in vary)
            if response.status != 200 or not compressed or not result['varies']:
                return result
            with gzip.GzipFile(fileobj=response) as stream:
                body = stream.read(entry['bytes'] + 1)
            matches = len(body) == entry['bytes'] and hashlib.sha256(body).hexdigest() == entry['sha256']
            result.update(matchesLocalBuild=matches, ok=matches if match_build else b'<rss' in body[:1024])
    except Exception as error:
        result['error'] = type(error).__name__
    return result


def remote(base, manifest, match_build=False):
    """Bounded GETs only. No comments, login, emails, SSH mutations or full video downloads."""
    parsed = urlsplit(base)
    if parsed.scheme not in ('http', 'https') or not parsed.netloc or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in ('', '/'):
        raise ValueError('Use an HTTP(S) site origin without credentials, path, query or fragment')
    checks = []
    opener = base.rstrip('/')
    for route in ROUTES:
        try:
            with urlopen(Request(opener + route, headers={'User-Agent': 'AlterEgo-ReleaseCheck/1'}), timeout=30) as response:
                body = response.read(4 * 1024 * 1024 + 1)
                ok = response.status == 200 and 'text/html' in response.headers.get('Content-Type', '') and 'Alter Ego' in body.decode('utf-8', errors='replace')
                local = next((f for f in manifest['files'] if f['path'] == route.lstrip('/') + 'index.html'), None)
                matches = local is not None and hashlib.sha256(body).hexdigest() == local['sha256']
                checks.append({'path': route, 'ok': ok and (matches or not match_build), 'status': response.status, 'matchesLocalBuild': matches})
        except Exception as error:
            checks.append({'path': route, 'ok': False, 'error': type(error).__name__})
    for file in manifest['files']:
        if file['path'] == 'rss.xml':
            checks.append(check_feed(opener, file, match_build))
        if 'floral-playback-4k' not in file['path'] or not file['path'].endswith('.webm'):
            continue
        try:
            with urlopen(Request(opener + '/' + file['path'], headers={'Range': 'bytes=0-1023'}), timeout=30) as response:
                body = response.read(1025)
                expected = f'bytes 0-1023/{file["bytes"]}'
                checks.append({'path': file['path'], 'ok': response.status == 206 and len(body) == 1024 and response.headers.get('Content-Range') == expected, 'status': response.status})
        except Exception as error:
            checks.append({'path': file['path'], 'ok': False, 'error': type(error).__name__})
    for route in ('/api/server-status', '/waline/comment?path=%2Fguestbook%2F&pageSize=1&page=1'):
        try:
            request = Request(opener + route, headers={'Origin': opener, 'Referer': opener + '/guestbook/'})
            with urlopen(request, timeout=30) as response:
                data = json.loads(response.read(1024 * 1024))
                ok = response.status == 200 and isinstance(data, dict)
                if route.startswith('/waline/'):
                    ok = ok and valid_comments(data)
                else:
                    ok = ok and data.get('ok') is True and all(key in data for key in ('timestamp', 'cpu', 'memory', 'disk'))
                checks.append({'path': route, 'ok': ok, 'status': response.status})
        except Exception as error:
            checks.append({'path': route, 'ok': False, 'error': type(error).__name__})
    private_probes = ['/.env.local', '/private-gallery/private/probe.png.enc', '/gallery/private/probe.png']
    for file in (ROOT / 'private-gallery/private').glob('*.enc'):
        private_probes.append('/gallery/private/' + quote(file.name.removesuffix('.enc')))
    for route in private_probes:
        try:
            with urlopen(opener + route, timeout=30) as response:
                response.read(1024)
                checks.append({'path': route, 'ok': False, 'status': response.status})
        except Exception as error:
            status = getattr(error, 'code', None)
            checks.append({'path': route, 'ok': status in (403, 404), 'status': status})
    return checks


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=('full', 'assets', 'online', 'dependencies'))
    parser.add_argument('--match-build', action='store_true', help='Require deployed HTML to match local manifest byte-for-byte')
    parser.add_argument('--base', help='Exact deployed origin; online mode compares against current local dist')
    args = parser.parse_args()
    folder = ROOT / '.artifacts/release' / datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    folder.mkdir(parents=True)
    report = {'mode': args.mode, 'at': datetime.now(timezone.utc).isoformat(), 'steps': [],
              'lockSha256': digest(ROOT / 'pnpm-lock.yaml'),
              'gitRevision': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip(),
              'workingTreeDirty': bool(subprocess.check_output(['git', 'status', '--porcelain'], cwd=ROOT, text=True).strip())}
    try:
        if args.mode == 'dependencies':
            for command, label in ((['pnpm', 'audit', '--json'], 'audit'), (['pnpm', 'outdated', '--format', 'json'], 'outdated'), (['pnpm', '--dir', 'scripts/waline', 'audit', '--json'], 'waline-audit')):
                report['steps'].append(run(command, folder, label, 180))
            # outdated uses exit 1 for updates; keep audit failures actionable.
            report['ok'] = report['steps'][0]['exitCode'] == 0 and report['steps'][1]['exitCode'] in (0, 1) and report['steps'][2]['exitCode'] == 0
            try:
                text = (folder / 'outdated.log').read_text(encoding='utf-8')
                updates = json.loads(text[text.index('{'):])
                if not isinstance(updates, dict) or any(not isinstance(value, dict) or 'latest' not in value for value in updates.values()):
                    raise ValueError('Invalid outdated response')
                report['outdated'] = {'packageEntries': len(updates)}
            except (ValueError, OSError):
                report['ok'] = False
                report['outdated'] = {'error': 'No valid outdated response; inspect log'}
            for label in ('audit', 'waline-audit'):
                try:
                    text = (folder / f'{label}.log').read_text(encoding='utf-8')
                    data = json.loads(text[text.index('{'):])
                    report[label] = {'counts': data.get('metadata', {}).get('vulnerabilities', {}),
                                     'advisoryEntries': len(data.get('advisories', {}))}
                except (ValueError, OSError):
                    report['ok'] = False
                    report[label] = {'error': 'No structured audit response; inspect log'}
        else:
            if args.mode == 'full':
                for command, label in (([sys.executable, '-m', 'unittest', 'discover', '-s', 'scripts/release', '-p', 'test_*.py'], 'release-tests'), (['node', '--test', 'scripts/split-long-posts.test.mjs'], 'section-tests'), (['node', '--test', 'scripts/service-feedback.test.mjs'], 'service-tests'), (['node', '--import', 'tsx', '--test', 'scripts/public-data.test.mjs'], 'public-data-tests'), ([sys.executable, '-m', 'unittest', 'discover', '-s', 'scripts/server-status'], 'status-tests'), (['node', '--test', 'tools/site-studio/tests/post-access.test.mjs'], 'article-access-tests'), (['pnpm', 'security:verify'], 'waline-security'), (['pnpm', 'security:build'], 'build-security'), (['pnpm', 'check'], 'astro-check'), (['pnpm', 'type-check'], 'typescript'), (['pnpm', 'build'], 'build')):
                    step = run(command, folder, label)
                    report['steps'].append(step)
                    print(f'{label}: {step["exitCode"]}', flush=True)
                    if step['exitCode']:
                        raise RuntimeError(f'{label} failed; see its log')
            manifest = inspect(output=os.environ.get('ALTER_EGO_STUDIO_BUILD_OUTPUT', 'dist'))
            (folder / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
            report.update({k: v for k, v in manifest.items() if k != 'files'})
            if args.mode == 'online':
                if not args.base:
                    raise ValueError('--base is required for online checks')
                report['online'] = remote(args.base, manifest, args.match_build)
            report['ok'] = not manifest['errors'] and all(c['ok'] for c in report.get('online', []))
    except Exception as error:
        report.update(ok=False, error=str(error))
    (folder / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print(f'Report: {folder}')
    return 0 if report['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
