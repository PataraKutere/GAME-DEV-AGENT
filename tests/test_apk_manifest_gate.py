"""Regression tests for the Godot/AAPT2 launcher validation gate."""
import subprocess
import sys
import unittest
from pathlib import Path

GATE = Path(__file__).resolve().parents[1] / "scripts/godot-ci.sh"
MANIFEST = """N: android=http://schemas.android.com/apk/res/android (line=2)
  E: manifest (line=2)
    A: package="org.gamedevagent.game" (Raw: "org.gamedevagent.game")
      E: application (line=22)
          E: activity (line=38)
            A: http://schemas.android.com/apk/res/android:name(0x01010003)="com.godot.game.GodotApp" (Raw: "com.godot.game.GodotApp")
            A: http://schemas.android.com/apk/res/android:exported(0x01010010)=false
          E: activity-alias (line=50)
            A: http://schemas.android.com/apk/res/android:name(0x01010003)="com.godot.game.GodotAppLauncher"
            A: http://schemas.android.com/apk/res/android:exported(0x01010010)=true
            A: http://schemas.android.com/apk/res/android:targetActivity(0x01010202)="com.godot.game.GodotApp"
              E: intent-filter (line=54)
                  E: action (line=55)
                    A: http://schemas.android.com/apk/res/android:name(0x01010003)="android.intent.action.MAIN"
                  E: category (line=58)
                    A: http://schemas.android.com/apk/res/android:name(0x01010003)="android.intent.category.LAUNCHER"
"""

class ApkManifestGateTests(unittest.TestCase):
    def validate(self, manifest, expected):
        source = GATE.read_text(encoding="utf-8")
        script = source.split("<<'PYMANIFEST'\n", 1)[1].split("\nPYMANIFEST", 1)[0]
        result = subprocess.run([sys.executable, "-c", script, "/dev/stdin"],
                                input=manifest, text=True, capture_output=True)
        self.assertEqual(result.returncode, expected, result.stderr)

    def test_godot_exported_alias(self):
        self.validate(MANIFEST, 0)
        self.assertIn("aapt2", GATE.read_text())

    def test_duplicate_authorities_rejected(self):
        provider = '          E: provider (line=80)\n            A: http://schemas.android.com/apk/res/android:authorities(0x01010018)="org.example.shared"\n'
        self.validate(MANIFEST + provider + provider, 1)
        self.validate(MANIFEST + provider + provider.replace("org.example.shared", "org.example.distinct"), 0)

    def test_bad_package(self):
        self.validate(MANIFEST.replace('package="org.gamedevagent.game"', 'package="bad"'), 1)

    def test_no_application(self):
        self.validate(MANIFEST.replace("E: application", "E: other"), 1)

    def test_bad_alias_target(self):
        self.validate(MANIFEST.replace('targetActivity(0x01010202)="com.godot.game.GodotApp"',
                                       'targetActivity(0x01010202)="com.godot.game.Missing"'), 1)

    def test_not_exported(self):
        self.validate(MANIFEST.replace("exported(0x01010010)=true", "exported(0x01010010)=false"), 1)

    def test_missing_launcher_category(self):
        self.validate(MANIFEST.replace("android.intent.category.LAUNCHER", "android.intent.category.BROWSABLE"), 1)

    def test_both_items_must_be_in_same_filter(self):
        self.validate(MANIFEST.replace("                  E: category (line=58)", "              E: intent-filter (line=57)\n                  E: category (line=58)"), 1)

if __name__ == "__main__":
    unittest.main()
