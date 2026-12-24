import importlib.util
import struct
import unittest
from pathlib import Path
root = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("native_check", root / "scripts/apk-native-check.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

def fixture(align=0x4000, offset=0, vaddr=0, machine=183, kind=1):
    data = bytearray(120)
    data[:6] = b'\x7fELF\x02\x01'
    struct.pack_into('<H', data, 18, machine)
    struct.pack_into('<Q', data, 32, 64)
    struct.pack_into('<HH', data, 54, 56, 1)
    struct.pack_into('<IIQQQQQQ', data, 64, kind, 5, offset, vaddr, 0, 0, 0, align)
    return bytes(data)

class NativeCompatibilityTests(unittest.TestCase):
    def test_aligned_arm64(self):
        self.assertEqual(module.check_elf(fixture(), "sample.so"), 1)

    def test_reject_4k_elf(self):
        with self.assertRaisesRegex(ValueError, "alignment"):
            module.check_elf(fixture(align=4096), "sample.so")

    def test_reject_incongruent_segment(self):
        with self.assertRaisesRegex(ValueError, "alignment"):
            module.check_elf(fixture(vaddr=4096), "sample.so")

    def test_reject_foreign_arch(self):
        with self.assertRaisesRegex(ValueError, "AArch64"):
            module.check_elf(fixture(machine=62), "sample.so")

    def test_reject_missing_load(self):
        with self.assertRaisesRegex(ValueError, "no LOAD"):
            module.check_elf(fixture(kind=0), "sample.so")

    def test_reject_truncated_program_header(self):
        with self.assertRaisesRegex(ValueError, "invalid program headers"):
            module.check_elf(fixture()[:-1], "sample.so")

    def test_stable_key_isolated_from_generation(self):
        workflow = (root / ".github/workflows/develop.yml").read_text()
        generation, release = workflow.split("\n  release:", 1)
        self.assertNotIn("GAME_APK_KEYSTORE_B64", generation)
        self.assertIn("GAME_APK_KEYSTORE_B64", release)
        self.assertIn("scripts/apk-release-sign.sh", release)
        self.assertIn("Restore verified repaired source when available", generation)

if __name__ == "__main__":
    unittest.main()
