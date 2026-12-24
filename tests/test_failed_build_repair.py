import json,tempfile,unittest
from pathlib import Path
from agent.failed_build_repair import prepare
class FailedBuildRepairTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup);self.out=Path(tmp.name)
        (self.out/"game/src").mkdir(parents=True);(self.out/"game/project.godot").write_text("fixture")
        (self.out/"prior-diagnostics").mkdir()
        (self.out/"game-mission.json").write_text(json.dumps({"identity_mode":"new","identity_run":"12345"}))
    def test_select_latest_real_compiler_log_and_preserve_original_identity(self):
        (self.out/"prior-diagnostics/godot-0.log").write_text("SCRIPT ERROR: previous\n")
        (self.out/"prior-diagnostics/godot-3.log").write_text('SCRIPT ERROR: Parse Error: Preload file "res://zones/zone1.tscn" does not exist.\n')
        prepare(self.out,"98765")
        self.assertIn("zone1.tscn",(self.out/"prior-build.log").read_text())
        self.assertEqual(json.loads((self.out/"recovery-identity.json").read_text()),{"identity_mode":"new","identity_run":"12345","source_run":"98765"})
        (self.out/"game-mission.json").write_text(json.dumps({"identity_mode":"preserve","identity_run":"98765"}))
        prepare(self.out,"99999")
        self.assertEqual(json.loads((self.out/"recovery-identity.json").read_text())["identity_run"],"12345")
    def test_network_error_does_not_trigger_source_repair(self):
        (self.out/"prior-diagnostics/godot-0.log").write_text("curl: (28) download timed out")
        with self.assertRaisesRegex(ValueError,"No Godot source diagnostic"):prepare(self.out,"98765")
    def test_missing_identity_refused(self):
        (self.out/"prior-diagnostics/godot-0.log").write_text("SCRIPT ERROR: parse error")
        (self.out/"game-mission.json").unlink()
        with self.assertRaisesRegex(ValueError,"identity lineage"):prepare(self.out,"98765")
