import tempfile,unittest
from pathlib import Path
from agent.build_source_guard import compare
class BuildGuardTests(unittest.TestCase):
 def setUp(self):
    t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup)
    self.a,self.b=Path(t.name)/"a",Path(t.name)/"b"
    for r in (self.a,self.b):
        (r/"src").mkdir(parents=True)
        (r/"src/main.gd").write_text("extends Node3D\n")
        (r/"project.godot").write_text("fixture")
 def test_ignores_engine_generated_metadata_and_artifact(self):
    (self.b/"src/main.gd.uid").write_text("uid://fixture")
    (self.b/"game-arm64-debug.apk").write_bytes(b"fixture")
    self.assertEqual(compare(self.a,self.b),2)
 def test_rejects_code_config_or_new_resource(self):
    for name in ("src/main.gd","project.godot","src/new.tscn"):
        f=self.b/name;old=f.read_bytes() if f.exists() else None;f.write_text("changed")
        with self.assertRaisesRegex(ValueError,"changed source files"):compare(self.a,self.b)
        if old is None:f.unlink()
        else:f.write_bytes(old)
 def test_cannot_change_existing_uid_metadata(self):
    (self.a/"src/main.gd.uid").write_text("uid://original")
    (self.b/"src/main.gd.uid").write_text("uid://other")
    with self.assertRaisesRegex(ValueError,"changed source files"):compare(self.a,self.b)
