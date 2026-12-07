import importlib.util
import json
import os
import shutil
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch
spec = importlib.util.spec_from_file_location("workstation", Path(__file__).with_name("workstation.py"))
w = importlib.util.module_from_spec(spec)
spec.loader.exec_module(w)
AGE = os.environ.get("NANAMI_TEST_AGE") or shutil.which("age")
KEYGEN = os.environ.get("NANAMI_TEST_KEYGEN") or shutil.which("age-keygen")

class WorkstationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.backups = self.root / "backups"
        self.backups.mkdir()
        self.project = self.root / "project"
        (self.project / "src/config").mkdir(parents=True)
        (self.project / "private-gallery").mkdir()
        (self.project / ".env.local").write_text("TEST_ONLY=true")
        (self.project / "src/config/example.ts").write_text("export const test = true;")
        (self.project / "private-gallery/test.enc").write_bytes(b"test fixture")
    def tearDown(self):
        self.temp.cleanup()
    def config(self):
        if not AGE or not KEYGEN: self.skipTest("age required")
        identity = self.root / "identity.txt"
        w.run([KEYGEN, "-o", identity])
        return dict(project=str(self.project), root=str(self.backups), identity=str(identity), age=AGE,
                    recipient=w.run([KEYGEN, "-y", identity]), sshHost="fixture-only")
    def test_portable_roundtrip_wrong_key_and_tamper(self):
        config = self.config()
        raw = self.root / "inputs.zip"
        w.pack_inputs(self.project, None, raw)
        sealed = self.backups / "test.age"
        w.encrypt(config, raw, sealed, self.root, "inputs")
        restored = self.root / "restored"
        self.assertTrue(w.recover(sealed, config["identity"], AGE, restored)["ok"])
        self.assertEqual((restored / "local/.env.local").read_text(), "TEST_ONLY=true")
        other = self.root / "wrong.txt"
        w.run([KEYGEN, "-o", other])
        with self.assertRaises(RuntimeError): w.recover(sealed, other, AGE, self.root / "wrong-restore")
        self.assertFalse((self.root / "wrong-restore").exists())
        data = bytearray(sealed.read_bytes()); data[-1] ^= 1; sealed.write_bytes(data)
        with self.assertRaises(RuntimeError): w.recover(sealed, config["identity"], AGE, self.root / "tampered")
    def test_health_missing_stale_and_absent_file(self):
        self.assertFalse(w.health(self.backups)["ok"])
        state = dict(dailyAt=w.iso(), fullAt=w.iso(), serverDailyAt=w.iso(), lastAttemptOk=True, serverIncluded=True,
                     dailyArchive="daily.age", fullArchive="full.age")
        for name in ("daily.age", "full.age"): (self.backups / name).write_bytes(b"fixture")
        self.assertTrue(w.health(self.backups, state)["ok"])
        state["fullAt"] = (w.now() - timedelta(days=10)).isoformat()
        self.assertFalse(w.health(self.backups, state)["ok"])
        state["fullAt"] = w.iso(); state["serverIncluded"] = False
        self.assertFalse(w.health(self.backups, state)["ok"])
        state["serverIncluded"] = True; (self.backups / "full.age").unlink()
        self.assertFalse(w.health(self.backups, state)["ok"])
    def test_fetch_failure_saves_local_inputs_and_failure_status(self):
        config = self.config()
        with patch.object(w, "remote_latest", side_effect=RuntimeError("fixture network failure")):
            with self.assertRaises(RuntimeError): w.backup(config)
        self.assertEqual(len(list(self.backups.glob("inputs-*.age"))), 1)
        state = json.loads((self.backups / "status.json").read_text(encoding="utf-8"))
        self.assertFalse(state["ok"])
        self.assertFalse(state["serverIncluded"])
        self.assertFalse(state["lastAttemptOk"])
    def test_retention_scoped_to_known_files(self):
        for index in range(6):
            (self.backups / ("full-20261207T00000000000" + str(index) + "Z.tar.gz.age")).write_bytes(b"fixture")
        (self.backups / "manual-backup.age").write_bytes(b"keep")
        w.prune(self.backups, w.FULL_NAME, 4)
        self.assertEqual(len(list(self.backups.glob("full-*.age"))), 4)
        self.assertTrue((self.backups / "manual-backup.age").exists())
        with self.assertRaises(ValueError): w.prune(self.backups, w.FULL_NAME, 0)
    def test_recovery_refuses_existing_destination(self):
        with self.assertRaises(ValueError): w.recover(self.root / "missing.age", self.root / "key", "age", self.backups)
    def test_unsafe_names(self):
        for name in ("../escape", "/root", "C:/escape", "local/../escape", "local/file.", "local/CON", "local/LPT1.txt", "local/name?.png"):
            with self.assertRaises(ValueError): w.entry_name(name)

if __name__ == "__main__": unittest.main(verbosity=2)
