import os,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from subprocess import CompletedProcess
from agent.creator3d import initialize,VERSION,validate
from agent.verifier import verify

class IsolatedCompilerTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)/"game";initialize(self.root,VERSION)
        self.env={"GDA_CREATOR_PARSE_GATE":"1","GDA_CREATOR_CHECK_ENGINE":"/tmp/gda-parser.test/Godot_v4.8-stable_linux.x86_64"}
    def test_real_parser_result_is_required_when_enabled(self):
        with patch.dict(os.environ,self.env),patch("agent.verifier.subprocess.run") as run:
            run.return_value=CompletedProcess([],1,"SCRIPT ERROR: Parse Error: Identifier velocity not declared\n at: GDScript::reload (res://src/main.gd:51)","")
            ok,detail=verify(self.root,"godot")
            self.assertFalse(ok);self.assertIn("src/main.gd:51",detail)
            self.assertIn("godot-check-isolated.sh",run.call_args.args[0][1])
            run.return_value=CompletedProcess([],0,"no proof","")
            self.assertFalse(verify(self.root,"godot")[0])
            run.return_value=CompletedProcess([],0,"PASS isolated Godot compiler per-patch check","")
            self.assertTrue(verify(self.root,"godot")[0])
    def test_no_editor_time_program_or_spoofed_receipt(self):
        for invalid in ("@tool\nextends Node3D\n","extends EditorPlugin\n","extends Node3D\n# PASS isolated Godot compiler per-patch check"):
            (self.root/"src/main.gd").write_text(invalid)
            with self.assertRaises(ValueError):validate(self.root)
