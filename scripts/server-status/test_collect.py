import json
from pathlib import Path
import tempfile
import shutil
import unittest
from unittest.mock import patch
from collect import snapshot
from collect import cpu_usage, read_cpu, read_memory, write_snapshot


class MetricsTests(unittest.TestCase):
    def test_cpu_uses_counter_deltas(self):
        self.assertEqual(cpu_usage((1000, 700), (1100, 725)), 75.0)
        self.assertEqual(cpu_usage((1000, 700), (1100, 800)), 0.0)

    def test_cpu_handles_reset_and_zero_sample(self):
        self.assertEqual(cpu_usage((1000, 700), (1000, 700)), 0.0)
        self.assertEqual(cpu_usage((1000, 700), (10, 7)), 0.0)
        self.assertEqual(cpu_usage((100, 90), (110, 89)), 0.0)

    def test_cpu_does_not_double_count_guest_time(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture = Path(directory) / "stat"
            fixture.write_text("cpu 100 20 30 400 50 6 7 8 40 10\ncpu0 1 2 3 4\n")
            self.assertEqual(read_cpu(fixture), (621, 450))

    def test_memory_uses_available_not_just_free(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture = Path(directory) / "meminfo"
            fixture.write_text("MemTotal: 2048 kB\nMemFree: 128 kB\nMemAvailable: 1536 kB\n")
            data = read_memory(fixture)
            self.assertEqual(data["usage"], 25.0)
            self.assertEqual(data["usedBytes"], 512 * 1024)

    def test_snapshot_only_exposes_display_fields(self):
        memory = dict(usage=50, usedBytes=1, totalBytes=2, availableBytes=1, internal="private")
        with patch("collect.read_memory", return_value=memory), \
             patch("collect.os.getloadavg", return_value=(0, 0, 0), create=True), \
             patch("collect.shutil.disk_usage", return_value=shutil.disk_usage(Path.cwd())):
            data = snapshot((10, 1), (20, 2))
        self.assertEqual(set(data), {"ok", "timestamp", "cpu", "memory", "disk", "system"})
        self.assertEqual(data["system"], {"name": "Linux"})
        self.assertEqual(set(data["cpu"]), {"usage", "cores", "load1"})
        for key in ("memory", "disk"):
            self.assertEqual(set(data[key]), {"usage", "usedBytes", "totalBytes", "availableBytes"})

    def test_publication_replaces_complete_json(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "status.json"
            output.write_text('{"ok":false}')
            write_snapshot(output, {"ok": True, "system": {"name": "Linux"}})
            self.assertTrue(json.loads(output.read_text())["ok"])
            self.assertFalse(output.with_name("status.json.tmp").exists())


if __name__ == "__main__":
    unittest.main()
