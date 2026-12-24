import importlib.util
from pathlib import Path
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("apk_identity", ROOT/"scripts/apk-identity.py")
identity=importlib.util.module_from_spec(spec)
spec.loader.exec_module(identity)
class IdentityTests(unittest.TestCase):
    def setUp(self):
        self.d=tempfile.TemporaryDirectory()
        self.addCleanup(self.d.cleanup)
        self.p=Path(self.d.name)/"export_presets.cfg"
        self.p.write_bytes((ROOT/"templates/godot/export_presets.cfg").read_bytes())
    def test_new_projects_unique_stable(self):
        a=identity.preset(self.p,"new","51523132293")
        b=identity.preset(self.p,"preserve","0")
        self.assertEqual(a,b)
        self.assertNotEqual(a,identity.preset(self.p,"new","51523132294"))
    def test_rebuild_and_continue(self):
        original=identity.preset(self.p,"preserve","0")
        self.assertEqual(original,{"package":"org.gamedevagent.game","version_code":1,"version_name":"1.0.0"})
        update=identity.preset(self.p,"continue","51523132293")
        self.assertEqual(original["package"],update["package"])
        self.assertEqual(update["version_code"],2)
        self.assertEqual(identity.preset(self.p,"preserve","0"),update)
    def test_agent_reserved(self):
        self.p.write_text(self.p.read_text().replace("org.gamedevagent.game",identity.AGENT))
        with self.assertRaisesRegex(ValueError,"reserved"): identity.preset(self.p,"preserve","0")
    def test_overflow(self):
        self.p.write_text(self.p.read_text()+"\nversion/code=2100000000\n")
        with self.assertRaisesRegex(ValueError,"version"): identity.preset(self.p,"continue","1")
    def test_duplicate(self):
        self.p.write_text(self.p.read_text()+'\npackage/unique_name="com.duplicate.game"\n')
        with self.assertRaisesRegex(ValueError,"Ambiguous"): identity.preset(self.p,"preserve","0")
    def test_actual_manifest_receipt(self):
        p=self.p.parent/"badging.txt"
        p.write_text("package: name='org.gamedevagent.game' versionCode='1' versionName='1.0.0'\n")
        self.assertEqual(identity.badging(p),identity.preset(self.p,"preserve","0"))
        p.write_text("package: name='com.patarakutere.gamedevagent' versionCode='4' versionName='0.1.3'\n")
        with self.assertRaisesRegex(ValueError,"reserved"): identity.badging(p)
if __name__=="__main__": unittest.main()
