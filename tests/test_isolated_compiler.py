import os,tempfile,unittest,shutil,subprocess
from pathlib import Path
from unittest.mock import patch
from subprocess import CompletedProcess
from agent.creator3d import initialize,VERSION,validate
from agent.verifier import verify,touch_button_requested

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
            self.assertFalse(verify(self.root,"godot")[0])
            run.return_value=CompletedProcess([],1,"PASS isolated Godot compiler per-patch check\nGDA_TRUSTED_STAGE=smoke\nSCRIPT ERROR: Invalid assignment of property size on CharacterBody3D\n at: _ready (res://src/main.gd:8)","")
            ok,detail=verify(self.root,"godot")
            self.assertFalse(ok);self.assertIn("Isolated Godot runtime",detail);self.assertIn("src/main.gd:8",detail)
            run.return_value=CompletedProcess([],1,"PASS isolated Godot compiler per-patch check\nGDA_TRUSTED_STAGE=smoke\nCreator3D input caused no new collision-bearing world movement","")
            ok,detail=verify(self.root,"godot")
            self.assertFalse(ok);self.assertIn("input caused no new",detail)
            run.return_value=CompletedProcess([],0,"PASS isolated Godot compiler per-patch check\nPASS isolated Godot runtime per-patch check","")
            self.assertTrue(verify(self.root,"godot")[0])
    def test_requested_touch_requires_real_observation(self):
        import json
        self.assertTrue(touch_button_requested({"title":"Add touch button for movement","acceptance":"Press to move right"}))
        self.assertFalse(touch_button_requested({"title":"Custom touch joystick","acceptance":"Use swipe to move"}))
        prefix="PASS isolated Godot compiler per-patch check\nPASS isolated Godot runtime per-patch check\nGDA_CREATOR3D_PROBE "+json.dumps({"action":"move_right"})+"\n"
        touch={"action":"move_right","frames":0,"status":"unsupported","idle_moving":0,"touch_moving":0,"new_moving":0}
        with patch.dict(os.environ,self.env),patch("agent.verifier.subprocess.run") as run:
            run.return_value=CompletedProcess([],0,prefix+"GDA_CREATOR3D_TOUCH "+json.dumps(touch),"")
            self.assertTrue(verify(self.root,"godot")[0])
            self.assertFalse(verify(self.root,"godot",require_touch=True)[0])
            touch.update(frames=18,status="observed",touch_moving=1,new_moving=1)
            run.return_value=CompletedProcess([],0,prefix+"GDA_CREATOR3D_TOUCH "+json.dumps(touch),"")
            self.assertTrue(verify(self.root,"godot",require_touch=True)[0])
    def test_no_editor_time_program_or_spoofed_receipt(self):
        for invalid in ("@tool\nextends Node3D\n","extends EditorPlugin\n","extends Node3D\n# PASS isolated Godot compiler per-patch check","extends Node3D\n# PASS isolated Godot runtime per-patch check"):
            (self.root/"src/main.gd").write_text(invalid)
            with self.assertRaises(ValueError):validate(self.root)

    @unittest.skipUnless(os.environ.get("GDA_REAL_CREATOR_SMOKE")=="1" and shutil.which("godot"),"explicit real engine fixture")
    def test_compiles_but_runtime_fails_on_invalid_dynamic_property(self):
        from test_creator3d import FIXTURE,REPO
        from agent.diagnostics import first_build_error
        home=self.root.parent/"home";home.mkdir()
        env={**os.environ,"HOME":str(home),"XDG_DATA_HOME":str(home),"XDG_CACHE_HOME":str(home),"XDG_CONFIG_HOME":str(home)}
        path=self.root/"src/main.gd"
        def call(*args):
            return subprocess.run(["godot","--headless","--path",str(self.root),*args],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=30,env=env)
        bad=FIXTURE.replace("var actor: CharacterBody3D","var actor").replace("actor = CharacterBody3D.new()","actor = CharacterBody3D.new()\n\tactor.size = Vector3.ONE")
        path.write_text(bad)
        compiled=call("--script",str(path),"--check-only","--quit")
        self.assertEqual(compiled.returncode,0,compiled.stdout)
        failed=call("--fixed-fps","60","--script",str(REPO/"scripts/creator3d-smoke.gd"))
        log=self.root.parent/"startup.log";log.write_text(failed.stdout)
        self.assertIn("Invalid assignment",first_build_error(log))
        self.assertIn("src/main.gd",first_build_error(log))
        self.assertNotIn("GDA_CREATOR3D_PROBE ",failed.stdout)
        path.write_text(FIXTURE)
        passed=call("--fixed-fps","60","--script",str(REPO/"scripts/creator3d-smoke.gd"))
        self.assertEqual(passed.returncode,0,passed.stdout)
        self.assertIn("GDA_CREATOR3D_PROBE ",passed.stdout)
        self.assertNotIn("SCRIPT ERROR",passed.stdout)
