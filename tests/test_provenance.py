import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from agent.provenance import copy_scoped, verify_receipt, write_receipt, restore_target, snapshot, rebuild_input

class SourceProvenanceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.d = Path(self.temp.name)
        self.old, self.new = self.d/"old", self.d/"new"
        for root in (self.old,self.new):
            (root/"src").mkdir(parents=True)
            (root/"src/main.gd").write_text("old")
            (root/"project.godot").write_text("same")
            (root/"game-arm64-debug.apk").write_bytes(b"debug")
    def test_receipt_changes_and_apk(self):
        write_receipt(self.new,"godot")
        verify_receipt(self.new,"godot")
        (self.new/"src/main.gd").write_text("changed")
        with self.assertRaisesRegex(ValueError,"source receipt"):
            verify_receipt(self.new,"godot")
        write_receipt(self.new,"godot")
        (self.new/"game-arm64-debug.apk").write_bytes(b"other")
        with self.assertRaisesRegex(ValueError,"APK receipt"):
            verify_receipt(self.new,"godot")
    def test_bound_signing_metadata(self):
        import hashlib, json
        signing = self.new/"game-arm64-debug.apk.signing.json"
        meta = {"apk_sha256":hashlib.sha256(b"debug").hexdigest(),"identity":{"package":"com.game.test","version_code":1,"version_name":"1.0"}}
        signing.write_text(json.dumps(meta))
        receipt=write_receipt(self.new,"godot")
        self.assertEqual(receipt["apk_identity"],meta["identity"])
        verify_receipt(self.new,"godot")
        meta["identity"]["package"]="com.other.game"
        signing.write_text(json.dumps(meta))
        with self.assertRaisesRegex(ValueError,"signing metadata"):
            verify_receipt(self.new,"godot")
    def test_rebuild_proves_source_unchanged(self):
        prior=rebuild_input(self.new,"godot","51523132293","success")
        self.assertEqual(prior["source_artifact"],"verified-game-build")
        (self.new/"game-arm64-debug.apk").write_bytes(b"fresh")
        receipt=write_receipt(self.new,"godot",rebuild=prior)
        self.assertEqual(receipt["rebuild"],{"source_run":"51523132293","source_artifact":"verified-game-build","mode":"rebuild","source_unchanged":True})
        verify_receipt(self.new,"godot")
        (self.new/"src/main.gd").write_text("modified")
        with self.assertRaisesRegex(ValueError,"changed restored source"):
            write_receipt(self.new,"godot",rebuild=prior)
    def test_scoped_copy_with_deletion(self):
        (self.new/"src/main.gd").unlink()
        (self.new/"src/add.gd").write_text("new")
        copy_scoped(self.new,self.old)
        self.assertFalse((self.old/"src/main.gd").exists())
        self.assertEqual((self.old/"src/add.gd").read_text(),"new")
        self.assertEqual((self.old/"project.godot").read_text(),"same")
    def test_non_code_mutation_fails_closed(self):
        (self.new/"src/injected.sh").write_text("fail")
        (self.new/"src/main.gd").write_text("attempt")
        with self.assertRaisesRegex(ValueError,"Non-editable"):
            copy_scoped(self.new,self.old)
        self.assertEqual((self.old/"src/main.gd").read_text(),"old")
    def test_symlink_rejected(self):
        (self.new/"src/my.gd").symlink_to(self.new/"project.godot")
        with self.assertRaisesRegex(ValueError,"Unsupported"):
            snapshot(self.new)
    def test_target_branch_movement_and_non_src_rejection(self):
        target={"repository":"PataraKutere/test","branch":"main","base_sha":"a"*40}
        write_receipt(self.new,"godot",target)
        with patch("agent.provenance.target_meta",return_value=target), patch("agent.provenance.git",return_value="b"*40):
            with self.assertRaisesRegex(ValueError,"branch moved"):
                restore_target(self.new,self.old,"godot","PataraKutere/test","main")
        (self.new/"project.godot").write_text("changed")
        write_receipt(self.new,"godot",target)
        with patch("agent.provenance.target_meta",return_value=target), patch("agent.provenance.git",return_value="a"*40):
            with self.assertRaisesRegex(ValueError,"non-src"):
                restore_target(self.new,self.old,"godot","PataraKutere/test","main")
    def test_target_good(self):
        target={"repository":"PataraKutere/test","branch":"main","base_sha":"a"*40}
        (self.new/"src/main.gd").write_text("verified")
        write_receipt(self.new,"godot",target)
        with patch("agent.provenance.target_meta",return_value=target), patch("agent.provenance.git",return_value="a"*40):
            restore_target(self.new,self.old,"godot","PataraKutere/test","main")
        self.assertEqual((self.old/"src/main.gd").read_text(),"verified")

if __name__ == "__main__":
    unittest.main()
