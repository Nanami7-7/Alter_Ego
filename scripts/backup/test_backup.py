#!/usr/bin/env python3
"""Run with Python 3.11+ on Linux; only disposable fixtures are changed."""
import importlib.util
import io
import json
import sqlite3
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("backup", Path(__file__).with_name("backup.py"))
b = importlib.util.module_from_spec(spec)
spec.loader.exec_module(b)

class BackupTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.database = self.root / "live.sqlite"
        with sqlite3.connect(self.database) as db:
            db.execute('CREATE TABLE Wl_Comment (id INTEGER PRIMARY KEY, comment TEXT)')
            db.execute('INSERT INTO Wl_Comment(comment) VALUES (?)', ('test only',))
        self.site = self.root / "site-source"
        (self.site / "gallery").mkdir(parents=True)
        (self.site / "index.html").write_text('<title>Alter Ego</title>')
        (self.site / "gallery/index.html").write_text('<title>Gallery</title>')
        self.backups = self.root / "backups"
        self.backups.mkdir(mode=0o700)

    def tearDown(self):
        self.temp.cleanup()

    def snapshot(self, kind="daily"):
        return b.make_snapshot(self.backups, self.site, self.database, kind, (), ())

    def test_full_roundtrip_and_source_unchanged(self):
        before = b.sha256(self.database)
        report = self.snapshot("full")
        self.assertEqual(report['database'], {'integrity': 'ok', 'comments': 1})
        self.assertEqual(b.sha256(self.database), before)
        self.assertEqual(b.restore_test(Path(report['archive']), self.backups)['files'], 3)
        self.assertFalse(list(self.backups.glob('.restore-test-*')))

    def test_online_backup_includes_committed_wal(self):
        with sqlite3.connect(self.database) as live:
            live.execute('PRAGMA journal_mode=WAL')
            live.execute("INSERT INTO Wl_Comment(comment) VALUES ('committed WAL')")
            live.commit()
            self.assertEqual(self.snapshot()['database']['comments'], 2)

    def test_checksum_tampering_is_rejected(self):
        report = self.snapshot()
        payload = self.root / 'tampered'
        payload.mkdir()
        with tarfile.open(report['archive'], 'r:gz') as original:
            manifest = original.extractfile('MANIFEST.json').read()
        target = self.root / 'tampered.tar.gz'
        with tarfile.open(target, 'w:gz') as tar:
            for name, content in [('MANIFEST.json', manifest), ('data/waline.sqlite', b'changed')]:
                item = tarfile.TarInfo(name); item.size = len(content)
                tar.addfile(item, io.BytesIO(content))
        with self.assertRaisesRegex(ValueError, 'checksum'):
            b.verify_archive(target)

    def test_archive_traversal_and_links_rejected(self):
        for name, link in [('../escape', False), ('data/link', True), ('/absolute', False)]:
            target = self.root / 'unsafe.tar.gz'
            with tarfile.open(target, 'w:gz') as tar:
                item = tarfile.TarInfo(name)
                if link:
                    item.type = tarfile.SYMTYPE; item.linkname = '/etc/passwd'
                tar.addfile(item)
            with self.assertRaises(ValueError):
                b.verify_archive(target)
        self.assertFalse((self.root.parent / 'escape').exists())

    def test_input_symlink_rejected(self):
        (self.site / 'alias').symlink_to(self.database)
        with self.assertRaises(ValueError):
            self.snapshot('full')
        self.assertEqual(list(self.backups.iterdir()), [])

    def test_failed_snapshot_keeps_previous(self):
        first = self.snapshot()
        before = b.sha256(first['archive'])
        with patch.object(b, 'restore_test', side_effect=ValueError('simulated failure')):
            with self.assertRaises(ValueError):
                self.snapshot()
        self.assertEqual(len(b.snapshots(self.backups,'daily')), 1)
        self.assertEqual(b.sha256(first['archive']), before)
        self.assertFalse(list(self.backups.glob('.pending-*')))

    def test_retention_keeps_latest_and_other_kinds(self):
        for index in range(4): self.snapshot()
        self.snapshot('full')
        latest = b.snapshots(self.backups, 'daily')[-2:]
        b.prune(self.backups,'daily',2)
        self.assertEqual(b.snapshots(self.backups,'daily'), latest)
        self.assertEqual(len(b.snapshots(self.backups,'full')),1)

    def test_health_missing_then_healthy_then_failed(self):
        self.assertFalse(b.health_report(self.backups)["ok"])
        self.snapshot(); self.snapshot("full")
        b.record_run(self.backups, {"ok": True})
        self.assertTrue(b.health_report(self.backups)["ok"])
        b.record_run(self.backups, {"ok": False})
        self.assertFalse(b.health_report(self.backups)["ok"])

    def test_zero_retention_refused(self):
        self.snapshot()
        with self.assertRaises(ValueError): b.prune(self.backups, "daily", 0)
        self.assertEqual(len(b.snapshots(self.backups, "daily")), 1)

if __name__ == '__main__':
    unittest.main(verbosity=2)
