import importlib.util
from pathlib import Path
import tempfile
import gzip
import hashlib
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import unittest

spec = importlib.util.spec_from_file_location('release_check', Path(__file__).with_name('check.py'))
check = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check)


class ReleaseCheckTests(unittest.TestCase):
    def test_private_file_paths(self):
        for name in ('.env.local', '.git/config', 'private-gallery/a.enc', 'tools/site-studio/start.mjs', '.site-studio/tasks.json', '__site-studio/article/index.html', 'assets/key.pem', 'backup/db.sqlite', 'age-identity.txt'):
            self.assertTrue(check.forbidden(name), name)
        for name in ('gallery/illustrations/a.avif', 'gallery/private/index.html', '_astro/main.js'):
            self.assertFalse(check.forbidden(name), name)

    def test_html_parser_ignores_inline_script_markup_and_extracts_assets(self):
        parser = check.Assets()
        parser.feed('<script>const s = \'<img src="missing.png">\';</script><img src="/a.png" srcset="/a.png 1x, /b.png 2x"><link rel="stylesheet" href="/site.css">')
        self.assertEqual(parser.urls, ['/a.png', '/a.png', '/b.png', '/site.css'])

    def test_relative_and_remote_assets(self):
        with tempfile.TemporaryDirectory() as directory:
            dist = Path(directory)
            self.assertEqual(check.resolve_asset(dist, 'about/index.html', '../a%20b.png?v=2'), dist / 'a b.png')
            for url in ('data:image/png;base64,AAA', 'https://cdn.example/a.png', '//cdn.example/a.png', 'blob:abc'):
                self.assertIsNone(check.resolve_asset(dist, 'index.html', url))

    def test_css_references_and_gallery_originals(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            content = {
                'src/config/siteConfig.ts': 'blogVersion: "Nanami v1.0.2"',
                'src/data/blog-changelog.ts': 'version: "v1.0.2"',
                'dist/_astro/floral-playback-4k.fixture.webm': 'video fixture',
                'dist/main.css': '.x{background:url("data:image/svg+xml,<svg></svg>")}',
                'public/gallery/illustrations/a.avif': 'original fixture',
                'dist/gallery/illustrations/a.avif': 'original fixture',
            }
            for route in check.ROUTES:
                content['dist/' + route.lstrip('/') + 'index.html'] = '<title>Alter Ego</title><link rel="stylesheet" href="/main.css">'
            for name, text in content.items():
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(text, encoding='utf-8')
            self.assertEqual(check.inspect(root)['errors'], [])
            (root / 'dist/main.css').write_text('a{background:url("/missing.webp")}', encoding='utf-8')
            (root / 'dist/gallery/illustrations/a.avif').write_text('modified', encoding='utf-8')
            errors = '\n'.join(check.inspect(root)['errors'])
            self.assertIn('Missing CSS asset', errors)
            self.assertIn('original missing or changed', errors)

    def test_remote_smoke_and_strict_build_are_distinct(self):
        body = b'<title>Alter Ego</title>'
        feed = b'<rss><channel><item><guid>abc</guid></item></channel></rss>'
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass
            def do_GET(self):
                if self.path == '/rss.xml' and self.headers.get('Accept-Encoding') == 'gzip':
                    self.send_response(200)
                    self.send_header('Content-Encoding', 'gzip')
                    self.send_header('Vary', 'Origin, Accept-Encoding')
                    self.end_headers()
                    self.wfile.write(gzip.compress(feed))
                    return
                if self.path in check.ROUTES:
                    data, kind, status = body, 'text/html', 200
                elif self.path.startswith('/api/server-status'):
                    data, kind, status = b'{"ok":true,"timestamp":1,"cpu":{},"memory":{},"disk":{}}', 'application/json', 200
                elif self.path.startswith('/waline/comment'):
                    data, kind, status = b'{"data":[],"count":0}', 'application/json', 200
                else:
                    data, kind, status = b'missing', 'text/plain', 404
                self.send_response(status)
                self.send_header('Content-Type', kind)
                self.end_headers()
                self.wfile.write(data)
        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            origin = f'http://127.0.0.1:{server.server_port}'
            manifest = {'files': [{'path': route.lstrip('/') + 'index.html', 'sha256': hashlib.sha256(body).hexdigest()} for route in check.ROUTES]}
            entry = {'path': 'rss.xml', 'bytes': len(feed), 'sha256': hashlib.sha256(feed).hexdigest()}
            manifest['files'].append(entry)
            self.assertTrue(all(c['ok'] for c in check.remote(origin, manifest, True)))
            self.assertFalse(check.check_feed(origin, {**entry, 'sha256': 'wrong'}, True)['ok'])
            self.assertFalse(check.check_feed(origin, {**entry, 'bytes': 10}, True)['ok'])
            manifest['files'][0]['sha256'] = 'wrong'
            self.assertTrue(all(c['ok'] for c in check.remote(origin, manifest, False)))
            self.assertFalse(all(c['ok'] for c in check.remote(origin, manifest, True)))
        finally:
            server.shutdown()
            server.server_close()
            thread.join()

    def test_waline_formats_and_error_response(self):
        page = {'data': [], 'count': 0}
        self.assertTrue(check.valid_comments(page))
        self.assertTrue(check.valid_comments({'errno': 0, 'data': page}))
        self.assertFalse(check.valid_comments({'errno': 403, 'data': page}))
        self.assertFalse(check.valid_comments({'data': [], 'count': '0'}))

    def test_empty_dist_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            self.assertTrue(check.inspect(Path(directory))['errors'])

    def test_missing_resource_and_private_output_reject_release(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for file, text in {
                'dist/index.html': '<title>Alter Ego</title><img src="/missing.webp">',
                'dist/gallery/private/leak.png': 'private fixture',
                'dist/.env.local': 'fake test fixture only',
                'src/config/siteConfig.ts': 'blogVersion: "Nanami v1.0.2"',
                'src/data/blog-changelog.ts': 'version: "v1.0.1"',
            }.items():
                path = root / file
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(text, encoding='utf-8')
            errors = '\n'.join(check.inspect(root)['errors'])
            for reason in ('Missing HTML asset', 'Unexpected private album output', 'Private file', 'changelog', '4K'):
                self.assertIn(reason, errors)


if __name__ == '__main__':
    unittest.main()
