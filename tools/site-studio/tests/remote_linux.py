"""Exercise the Linux deployment protocol against disposable directories only."""
import hashlib
import importlib.util
import io
from pathlib import Path
import sys
import tarfile
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import uuid4

remote = sys.modules.get('studio_remote')
if remote is None:
    spec = importlib.util.spec_from_file_location('studio_remote', Path(__file__).resolve().parents[1] / 'server/remote.py')
    remote = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(remote)


def sha(data):
    return hashlib.sha256(data).hexdigest()


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='studio-deploy-test-')
        self.addCleanup(temp.cleanup)
        root = Path(temp.name).resolve()
        remote.SITE = root / 'site'
        remote.SITE.mkdir()
        remote.BASE = root / 'staging'
        (remote.SITE / 'index.html').write_bytes(b'old homepage')
        (remote.SITE / 'retained.css').write_bytes(b'old cached resource')
        self.baseline = remote.inventory()
        self.id = str(uuid4())
        self.content = {'index.html': b'new homepage', 'assets/\u63d2\u753b.webp': b'new asset'}
        self.files = {name: {'bytes': len(data), 'sha256': sha(data)} for name, data in self.content.items()}

    def op(self, op, **args):
        return remote.command({'op': op, 'id': self.id, **args})

    def archive(self):
        buffer = io.BytesIO()
        with tarfile.open(fileobj=buffer, mode='w:gz') as pack:
            for name, contents in self.content.items():
                member = tarfile.TarInfo(name)
                member.size = len(contents)
                pack.addfile(member, io.BytesIO(contents))
        return buffer.getvalue()

    def stage(self, *, truncated=False):
        self.op('prepare', files=self.files, baseline=self.baseline)
        data = self.archive()
        with patch.object(sys, 'stdin', SimpleNamespace(buffer=io.BytesIO(data[:-1] if truncated else data))):
            return self.op('upload', bytes=len(data), sha256=sha(data))

    def test_apply_verify_and_idempotent_rollback(self):
        self.stage()
        writes = []
        replace = remote.replace

        def remember(source, target, folder):
            writes.append(target.name)
            replace(source, target, folder)

        with patch.object(remote, 'replace', remember):
            self.op('apply')
        self.assertEqual(writes[-1], 'index.html')
        self.assertEqual((remote.SITE / 'retained.css').read_bytes(), b'old cached resource')
        with patch.object(remote, 'probes', return_value={'/': 200}):
            self.assertEqual(self.op('verify')['phase'], 'live')
        self.assertEqual(self.op('rollback')['phase'], 'rolled-back')
        self.assertEqual(self.op('rollback')['phase'], 'rolled-back')
        self.assertEqual(remote.inventory(), self.baseline)

    def test_interrupted_upload_discard(self):
        with self.assertRaisesRegex(ValueError, 'Incomplete upload'):
            self.stage(truncated=True)
        self.assertEqual(self.op('status')['phase'], 'uploading')
        self.assertEqual(self.op('discard')['phase'], 'discarded')
        self.assertFalse((remote.BASE / self.id / 'upload.tar.gz').exists())
        self.assertEqual(remote.inventory(), self.baseline)

    def test_partial_switch_rollback(self):
        self.stage()
        replace = remote.replace

        def interrupt(source, target, folder):
            if target.name == 'index.html':
                raise OSError('simulated interruption before homepage replacement')
            replace(source, target, folder)

        with patch.object(remote, 'replace', interrupt):
            with self.assertRaisesRegex(OSError, 'simulated interruption'):
                self.op('apply')
        self.assertEqual(self.op('status')['phase'], 'switching')
        self.assertNotEqual(remote.inventory(), self.baseline)
        self.op('rollback')
        self.assertEqual(remote.inventory(), self.baseline)

    def test_external_change_blocks_cutover(self):
        self.stage()
        index = remote.SITE / 'index.html'
        index.write_bytes(b'other publisher')
        with self.assertRaisesRegex(ValueError, 'Server changed during upload'):
            self.op('apply')
        self.assertEqual(self.op('status')['phase'], 'staged')
        self.op('discard')
        self.assertEqual(index.read_bytes(), b'other publisher')

    def test_private_file_refused_before_preparing(self):
        with self.assertRaisesRegex(ValueError, 'Private file refused'):
            self.op('prepare', baseline=self.baseline, files={'.site-studio/tasks.json': {'bytes': 0, 'sha256': sha(b'')}})
        self.assertEqual(self.op('status')['phase'], 'absent')


if __name__ == '__main__':
    unittest.main()
