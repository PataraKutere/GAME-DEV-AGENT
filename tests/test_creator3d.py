"""Local fixtures only: real headless engine observations, no claim of AI generation."""
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from agent import creator3d as c
from agent.diff_scope_guard import capture, check
from agent.patch import apply_blocks
from agent.runtime_evidence import from_log

REPO=Path(__file__).resolve().parents[1]
FIXTURE='''extends Node3D
var actor: CharacterBody3D

func _ready() -> void:
	if not InputMap.has_action("move_right"):
		InputMap.add_action("move_right")
	var key := InputEventKey.new()
	key.physical_keycode = KEY_D
	InputMap.action_add_event("move_right", key)
	actor = CharacterBody3D.new()
	add_child(actor)
	var shape := CollisionShape3D.new()
	shape.shape = BoxShape3D.new()
	actor.add_child(shape)
	var mesh := MeshInstance3D.new()
	mesh.mesh = BoxMesh.new()
	actor.add_child(mesh)
	var camera := Camera3D.new()
	add_child(camera)
	camera.position = Vector3(0, 4, 7)
	camera.look_at(Vector3.ZERO)
	camera.current = true
	var sun := DirectionalLight3D.new()
	add_child(sun)

func _physics_process(_delta: float) -> void:
	actor.velocity = Vector3(Input.get_action_strength("move_right") * 4.0, 0, 0)
	actor.move_and_slide()
'''
def write_fixture(root):
    """CI test-only hand-written source; never a user game or AI result."""
    root=Path(root)
    c.initialize(root,c.VERSION)
    (root/"src/main.gd").write_text(FIXTURE)
    return root

class Creator3DTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)/"game"
        c.initialize(self.root,c.VERSION)

    def set_source(self, code=FIXTURE):
        (self.root/"src/main.gd").write_text(code)

    def test_explicit_bootstrap_no_unlock(self):
        self.assertEqual(c.manifest_hash(c.manifest()), c.VERSION)
        self.assertTrue(c.is_creator(self.root))
        self.assertEqual(c.expected_profile(self.root,"creator3d",c.VERSION),"creator3d")
        with self.assertRaises(ValueError):c.expected_profile(self.root,"green2d",None)
        with self.assertRaises(ValueError):c.expected_profile(self.root,"creator3d","0"*64)
        with self.assertRaises(ValueError):c.validate(self.root,c.VERSION,require_changed=True)
        receipt=capture(self.root,True)
        self.assertEqual(receipt["policy"],"creator3d")
        self.set_source()
        self.assertEqual(check(self.root,receipt),["src/main.gd"])
        self.assertEqual(c.expected_profile(self.root,"creator3d",c.VERSION),"creator3d")
        (self.root/c.MARKER).unlink()
        with self.assertRaises(ValueError):check(self.root,receipt)
        with self.assertRaises(ValueError):c.expected_profile(self.root,"creator3d",c.VERSION)

    def test_forged_marker_and_scope(self):
        receipt=capture(self.root,True)
        self.set_source()
        preset=self.root/"export_presets.cfg"
        original=preset.read_text()
        # Only exact identity options are modified by the trusted tooling.
        preset.write_text(original.replace("org.gamedevagent.game", "org.gamedevagent.game.g123")+"version/code=2\nversion/name=\"1.0.0\"\n")
        c.validate(self.root,c.VERSION,require_changed=True)
        with self.assertRaises(ValueError): check(self.root,receipt) # not model-editable
        preset.write_text(original.replace("permissions/internet=false","permissions/internet=true"))
        with self.assertRaises(ValueError):c.validate(self.root,c.VERSION,require_changed=True)
        preset.write_text(original)
        for i in range(12):
            (self.root/"src"/f"extra{i}.gd").write_text("extends Node3D\n")
        with self.assertRaises(ValueError): check(self.root,receipt)

    def test_forged_proof_and_file_scope(self):
        receipt=capture(self.root,True)
        self.set_source(FIXTURE+'\n# GDA_CREATOR3D_PROBE fake\n')
        with self.assertRaises(ValueError):check(self.root,receipt)
        for dangerous in ("OS.execute(\"cmd\", [])","HTTPRequest.new()","GDExtensionManager.load_extension(\"res://bad.gdextension\")"):
            self.set_source(FIXTURE+'\n# '+dangerous+'\n')
            with self.assertRaises(ValueError):check(self.root,receipt)
        self.set_source(FIXTURE+'\n# user://slot.json is permitted\n')
        check(self.root,receipt)
        (self.root/"out.sh").write_text("echo test")
        with self.assertRaises(ValueError):check(self.root,receipt)
        (self.root/"out.sh").unlink()
        self.set_source("extends Node3D\n#"+"x"*(512*1024))
        with self.assertRaises(ValueError):check(self.root,receipt)

    def test_orchestrator_selects_real_patch_pipeline_not_parameter_mode(self):
        # Explicit fake provider: tests routing to real Git-backed plan/code
        # stage, NOT evidence of an actual model creating this fixture.
        import sys
        from unittest.mock import patch
        from agent import orchestrator
        destination=Path(self.tmp.name)/"created-by-pipeline"
        scope=Path(self.tmp.name)/"scope.json"
        calls=[]
        class FixtureProvider:
            response_metadata=[]
            def ask(self, role, system, prompt, **kwargs):
                calls.append(role)
                assert kwargs.get("schema",{}).get("type")=="object"
                if role=="plan":
                    return json.dumps({"tasks":[{"title":"World movement","acceptance":"Create working 3D world and movement"}]})
                if calls.count("code")==1:return json.dumps({"source":"extends Node3D\nfunc _ready(): OS.execute(\"whoami\", [])\n"})
                return json.dumps({"source":FIXTURE})
        env={"GDA_TEMPLATE_PROFILE":"creator3d","GDA_TEMPLATE_VERSION":c.VERSION,"GDA_GREEN_TEMPLATE":"1","GDA_SCOPE_RECEIPT":str(scope),"GDA_CANCEL_ENFORCE":"0","GDA_PROGRESS_TOKEN":""}
        argv=["orchestrator","--engine","godot","--idea","Build a playable original scene.","--provider","auto","--planner","","--coder","","--output",str(destination)]
        with patch.dict(os.environ,env),patch.object(sys,"argv",argv),patch.object(orchestrator,"select_provider",return_value=FixtureProvider()):
            orchestrator.main()
        self.assertEqual(calls,["plan","code","code"])
        self.assertEqual((destination/"src/main.gd").read_text(),FIXTURE)
        self.assertEqual(check(destination,json.loads(scope.read_text())),["src/main.gd"])
        record=json.loads((destination.parent/(destination.name+"-report.json")).read_text())[0]
        self.assertEqual(record["status"],"static_pass");self.assertEqual(record["attempt"],2);self.assertEqual(record["edit_mode"],"creator_bootstrap")
        self.assertEqual(orchestrator.git(destination,"rev-list","--count","HEAD").strip(),"2")

    def test_short_creator_planning_failure_preserves_exact_tree(self):
        from unittest.mock import Mock,patch
        from agent.orchestrator import develop,git
        root=self.root
        for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(root,*args)
        report=root.parent/"report.json"
        with patch("agent.orchestrator.plan",side_effect=ValueError("invalid planner output")):
            self.assertFalse(develop(Mock(),root,"Short original 3D game","godot",report))
        data=json.loads(report.with_suffix(".pending.json").read_text())
        self.assertEqual(data["batch"],{"index":0,"total":1,"needs_plan":True})
        self.assertEqual(data["tree"],git(root,"rev-parse","HEAD^{tree}").strip())
        self.assertEqual(json.loads(report.read_text())[-1]["stage"],"planner")
    def test_new_module_and_followup_use_trusted_file_and_visible_ranges(self):
        from unittest.mock import patch
        from agent.orchestrator import develop,git
        root=self.root
        self.set_source(FIXTURE)
        for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(root,*args)
        tasks=[{"title":"Add game state","acceptance":"Create a score state","files":["src/state.gd"]},{"title":"Improve movement","acceptance":"Increase movement speed","files":["src/main.gd"]}]
        calls=[]
        line=next(i for i,t in enumerate(FIXTURE.splitlines(),1) if "actor.velocity =" in t)
        replacement=FIXTURE.splitlines()[line-1].replace("4.0","5.0")
        class Provider:
            response_metadata=[]
            def ask(self,role,system,prompt,**kw):
                calls.append((system,json.loads(prompt)))
                if len(calls)==1:return json.dumps({"source":"extends Node\nvar score: int = 0\n","path":"outside.gd"})
                if len(calls)==2:return json.dumps({"source":"extends Node\nvar score: int = 0\n"})
                return json.dumps({"edits":[{"start":line,"end":line,"new":replacement}]})
        report=root.parent/"report.json"
        with patch("agent.orchestrator.plan",return_value=tasks):
            self.assertTrue(develop(Provider(),root,"Develop original game","godot",report))
        self.assertEqual(calls[1][1]["authorized_new_file"],"src/state.gd")
        self.assertIn("numbered_source",calls[2][1])
        self.assertFalse((root/"outside.gd").exists())
        self.assertIn("score: int = 0",(root/"src/state.gd").read_text())
        self.assertIn("* 5.0",(root/"src/main.gd").read_text())
        rows=json.loads(report.read_text())
        self.assertEqual([x["edit_mode"] for x in rows],["creator_new_module","compact_ranges"])
        self.assertEqual(rows[0]["attempt"],2)
    def test_invalid_visible_address_retries_using_anchored_source(self):
        from unittest.mock import patch
        from agent.orchestrator import develop,git
        import json
        root=self.root
        self.set_source(FIXTURE)
        for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(root,*args)
        task={"title":"Movement speed","acceptance":"Increase speed","files":["src/main.gd"]}
        line=next(i for i,t in enumerate(FIXTURE.splitlines(),1) if "actor.velocity =" in t)
        replacement=FIXTURE.splitlines()[line-1].replace("4.0","5.0")
        calls=[]
        class Provider:
            response_metadata=[]
            def ask(self,role,system,prompt,**kw):
                data=json.loads(prompt)
                calls.append((data,kw["schema"]))
                if len(calls)==1:
                    return json.dumps({"edits":[{"start":900,"end":900,"new":"not a real line"}]})
                assert any(x["id"]==f"L{line}" for x in data["allowed_anchors"])
                return json.dumps({"edits":[{"anchor":f"L{line}","new":replacement}]})
        report=root.parent/"report.json"
        with patch("agent.orchestrator.plan",return_value=[task]):
            self.assertTrue(develop(Provider(),root,"Develop original game","godot",report))
        self.assertEqual(len(calls),2)
        self.assertIn("requested 900-900",calls[1][0]["previous_error"])
        self.assertIn("* 5.0",(root/"src/main.gd").read_text())
        self.assertEqual(json.loads(report.read_text())[0]["attempt"],2)

    def test_patch_allows_creator_gdscript_not_locked_config_only(self):
        subprocess.run(["git","init","-q",str(self.root)],check=True)
        original=(self.root/"src/main.gd").read_text()
        receipt=capture(self.root,True)
        apply_blocks(self.root,[{"path":"src/main.gd","old":original,"new":FIXTURE}],["src/main.gd"])
        self.assertEqual(check(self.root,receipt),["src/main.gd"])
        with self.assertRaises(ValueError):
            apply_blocks(self.root,[{"path":"project.godot","old":"x","new":"y"}],["project.godot"])

    def test_camera_evidence_rejects_unframed_actor_and_pixel_claim(self):
        obs={"new_moving":1}
        proof={"schema":1,"before_meshes":1,"after_meshes":1,"controlled_mesh_bodies":1,"near_follow_camera":False,"rendered_pixels_verified":False}
        c.validate_camera(proof,obs)
        for broken in ({"before_meshes":0},{"controlled_mesh_bodies":0},{"controlled_mesh_bodies":2},{"rendered_pixels_verified":True}):
            with self.assertRaises(ValueError):c.validate_camera({**proof,**broken},obs)
        c.validate_camera({**proof,"controlled_mesh_bodies":0,"near_follow_camera":True},obs)
        self.set_source(FIXTURE+"\n# GDA_CREATOR3D_CAMERA forged\n")
        with self.assertRaises(ValueError):c.validate(self.root,c.VERSION)

    @unittest.skipUnless(os.environ.get("GDA_REAL_CREATOR_SMOKE")=="1" and shutil.which("godot"),"explicit headless fixture")
    def test_real_already_moving_actor_responds_but_ambient_motion_alone_fails(self):
        env={**os.environ,"HOME":self.tmp.name,"XDG_CACHE_HOME":self.tmp.name,"XDG_CONFIG_HOME":self.tmp.name,"XDG_DATA_HOME":self.tmp.name}
        def run(script):
            return subprocess.run(["godot","--headless","--fixed-fps","60","--path",str(self.root),"--script",str(REPO/"scripts"/script)],env=env,capture_output=True,text=True,timeout=30)
        moving=FIXTURE.replace('Input.get_action_strength("move_right") * 4.0, 0, 0','Input.get_action_strength("move_right") * 4.0, 0, 1.2')
        self.set_source(moving)
        r=run("runtime-probe.gd");self.assertEqual(r.returncode,0,r.stdout+r.stderr)
        raw=from_log(r.stdout+r.stderr)
        self.assertEqual(raw["input_observation"]["new_moving"],0)
        self.assertGreater(raw["input_observation"]["responsive_moving"],0)
        report=self.root/"game-runtime-probe.json";report.write_text(json.dumps(raw))
        r=run("creator3d-smoke.gd");self.assertEqual(r.returncode,0,r.stdout+r.stderr)
        log=Path(self.tmp.name)/"motion.log";log.write_text(r.stdout+r.stderr)
        c.attach_observation(self.root,log,report)
        obs=c.verify_observation(self.root)
        self.assertEqual(obs["new_moving"],0);self.assertGreater(obs["responsive_moving"],0);self.assertGreater(obs["ambient_moving"],0)
        report.unlink()
        self.set_source(moving.replace('Input.get_action_strength("move_right") * 4.0','0.0'))
        r=run("creator3d-smoke.gd")
        self.assertNotEqual(r.returncode,0,r.stdout+r.stderr)
        self.assertIn("no new collision-bearing world movement",r.stdout+r.stderr)

    @unittest.skipUnless(os.environ.get("GDA_REAL_CREATOR_SMOKE")=="1" and shutil.which("godot"),"explicit headless fixture")
    def test_real_forward_only_controls_reject_ignored_action_and_find_ui_up(self):
        env={**os.environ,"HOME":self.tmp.name,"XDG_CACHE_HOME":self.tmp.name,"XDG_CONFIG_HOME":self.tmp.name,"XDG_DATA_HOME":self.tmp.name}
        def run(script):
            return subprocess.run(["godot","--headless","--fixed-fps","60","--path",str(self.root),"--script",str(REPO/"scripts"/script)],env=env,capture_output=True,text=True,timeout=30)
        # The original move_right is still registered, but does nothing.
        # Only an actual upward/forward input moves the collision body.
        forward=FIXTURE.replace('Input.get_action_strength("move_right") * 4.0, 0, 0','0, 0, -Input.get_action_strength("ui_up") * 4.0')
        self.set_source(forward)
        r=run("runtime-probe.gd");self.assertEqual(r.returncode,0,r.stdout+r.stderr)
        raw=from_log(r.stdout+r.stderr)
        self.assertEqual(raw["input_observation"]["action"],"ui_up")
        self.assertGreater(raw["input_observation"]["responsive_moving"],0)
        report=self.root/"game-runtime-probe.json";report.write_text(json.dumps(raw))
        r=run("creator3d-smoke.gd");self.assertEqual(r.returncode,0,r.stdout+r.stderr)
        log=Path(self.tmp.name)/"forward.log";log.write_text(r.stdout+r.stderr)
        c.attach_observation(self.root,log,report)
        self.assertEqual(c.verify_observation(self.root)["action"],"ui_up")
        report.unlink()
        touch=forward.replace("var sun := DirectionalLight3D.new()", """var touch := TouchScreenButton.new()
	var hit := RectangleShape2D.new()
	hit.size = Vector2(96, 96)
	touch.shape = hit
	touch.position = Vector2(100, 100)
	touch.action = "ui_up"
	add_child(touch)
	var sun := DirectionalLight3D.new()""")
        self.set_source(touch)
        t=run("creator3d-smoke.gd");self.assertEqual(t.returncode,0,t.stdout+t.stderr)
        touch_obs=json.loads(next(x.split(" ",1)[1] for x in t.stdout.splitlines() if x.startswith("GDA_CREATOR3D_TOUCH ")))
        self.assertEqual(touch_obs["action"],"ui_up")
        self.assertEqual(touch_obs["status"],"observed")
        self.set_source(forward.replace('Input.get_action_strength("ui_up") * 4.0','0.0'))
        r=run("creator3d-smoke.gd")
        self.assertNotEqual(r.returncode,0,r.stdout+r.stderr)
        self.assertIn("no new collision-bearing world movement",r.stdout+r.stderr)

    @unittest.skipUnless(os.environ.get("GDA_REAL_CREATOR_SMOKE")=="1" and shutil.which("godot"),"explicit headless fixture")
    def test_real_camera_looking_away_or_culling_actor_fails(self):
        env={**os.environ,"HOME":self.tmp.name,"XDG_CACHE_HOME":self.tmp.name,"XDG_CONFIG_HOME":self.tmp.name,"XDG_DATA_HOME":self.tmp.name}
        def probe():
            return subprocess.run(["godot","--headless","--fixed-fps","60","--path",str(self.root),"--script",str(REPO/"scripts/creator3d-smoke.gd")],env=env,capture_output=True,text=True,timeout=30)
        self.set_source()
        r=probe();self.assertEqual(r.returncode,0,r.stdout+r.stderr)
        self.assertIn("GDA_CREATOR3D_CAMERA ",r.stdout)
        for code in (FIXTURE.replace("camera.look_at(Vector3.ZERO)","camera.look_at(Vector3(0, 4, 20))"),FIXTURE.replace("camera.current = true","camera.current = true\n\tcamera.cull_mask = 0")):
            self.set_source(code);r=probe()
            self.assertNotEqual(r.returncode,0,r.stdout+r.stderr)
            self.assertIn("sees no sampled visible world geometry",r.stderr+r.stdout)
        # First person: invisible player mesh but an actual following camera
        # and world geometry in front. This is not penalized as third-person.
        first=FIXTURE.replace("actor.add_child(mesh)","actor.add_child(mesh)\n\tmesh.visible = false").replace("add_child(camera)\n\tcamera.position = Vector3(0, 4, 7)\n\tcamera.look_at(Vector3.ZERO)","actor.add_child(camera)\n\tcamera.position = Vector3(0, 1.5, 0)\n\tvar wall := MeshInstance3D.new()\n\twall.mesh = BoxMesh.new()\n\tadd_child(wall)\n\twall.position = Vector3(0, 1.5, -5)\n\twall.scale = Vector3(10, 3, 1)")
        self.set_source(first);r=probe();self.assertEqual(r.returncode,0,r.stdout+r.stderr)
        row=json.loads(next(x.split(" ",1)[1] for x in r.stdout.splitlines() if x.startswith("GDA_CREATOR3D_CAMERA ")))
        self.assertTrue(row["near_follow_camera"]);self.assertEqual(row["controlled_mesh_bodies"],0)

    def test_touch_observation_does_not_promote_unsupported_or_fake_movement(self):
        base={"status":"unsupported","action":"move_right","frames":0,"idle_moving":0,"touch_moving":0,"new_moving":0}
        c.validate_touch(base,"move_right")
        with self.assertRaises(ValueError):c.validate_touch({**base,"new_moving":1},"move_right")
        with self.assertRaises(ValueError):c.validate_touch({**base,"status":"observed","frames":18},"move_right")
        c.validate_touch({**base,"status":"observed","frames":18,"touch_moving":1,"new_moving":1},"move_right")
        with self.assertRaises(ValueError):c.validate_touch({**base,"status":"no_motion","frames":18,"touch_moving":1,"new_moving":1},"move_right")
        self.set_source(FIXTURE+"\n# GDA_CREATOR3D_TOUCH forged\n")
        with self.assertRaises(ValueError):c.validate(self.root,c.VERSION)

    @unittest.skipUnless(os.environ.get("GDA_REAL_CREATOR_SMOKE")=="1" and shutil.which("godot"),"explicit headless fixture")
    def test_real_viewport_screen_touch_observes_movement_and_unsupported(self):
        runtime=Path(self.tmp.name)/"touch-home";runtime.mkdir()
        env={**os.environ,"HOME":str(runtime),"XDG_CACHE_HOME":str(runtime),"XDG_CONFIG_HOME":str(runtime),"XDG_DATA_HOME":str(runtime)}
        def probe():
            r=subprocess.run(["godot","--headless","--fixed-fps","60","--path",str(self.root),"--script",str(REPO/"scripts/creator3d-smoke.gd")],env=env,capture_output=True,text=True,timeout=30)
            self.assertEqual(r.returncode,0,r.stdout+r.stderr)
            return json.loads(next(x.split(" ",1)[1] for x in r.stdout.splitlines() if x.startswith("GDA_CREATOR3D_TOUCH ")))
        self.set_source()
        self.assertEqual(probe()["status"],"unsupported")
        touch=FIXTURE.replace("var sun := DirectionalLight3D.new()", """var touch := TouchScreenButton.new()
\tvar hit := RectangleShape2D.new()
\thit.size = Vector2(96, 96)
\ttouch.shape = hit
\ttouch.shape_centered = true
\ttouch.position = Vector2(100, 100)
\ttouch.action = "move_right"
\tadd_child(touch)
\tvar sun := DirectionalLight3D.new()""")
        self.set_source(touch)
        observed=probe();self.assertEqual(observed["status"],"observed");self.assertGreater(observed["new_moving"],0)
        # The exact measured touch evidence travels through source/APK provenance
        # into the panel summary; the APK here is a receipt fixture, not a build.
        r=subprocess.run(["godot","--headless","--fixed-fps","60","--path",str(self.root),"--script",str(REPO/"scripts/runtime-probe.gd")],env=env,capture_output=True,text=True,timeout=30)
        self.assertEqual(r.returncode,0,r.stdout+r.stderr)
        runtime_report=self.root/"game-runtime-probe.json";runtime_report.write_text(json.dumps(from_log(r.stdout+r.stderr)))
        t=subprocess.run(["godot","--headless","--fixed-fps","60","--path",str(self.root),"--script",str(REPO/"scripts/creator3d-smoke.gd")],env=env,capture_output=True,text=True,timeout=30)
        log=runtime/"touch.log";log.write_text(t.stdout+t.stderr);c.attach_observation(self.root,log,runtime_report)
        from agent.gameplay_contract import NAME,unavailable
        from agent.provenance import write_receipt
        from agent.gameplay_summary import summarize
        (self.root/NAME).write_text(json.dumps(unavailable(self.root)))
        (self.root/"game-arm64-debug.apk").write_bytes(b"receipt fixture")
        write_receipt(self.root,"godot")
        self.assertEqual(summarize(self.root,1)["touch"]["status"],"observed")
        self.assertGreater(summarize(self.root,1)["camera"]["controlled_mesh_bodies"],0)
        # Clean fixture output before changing source to a negative case.
        for name in (NAME,"game-arm64-debug.apk","build-provenance.json","game-runtime-probe.json"):(self.root/name).unlink()
        self.set_source(touch.replace('touch.action = "move_right"','touch.action = "ui_left"'))
        self.assertEqual(probe()["status"],"unsupported")
    @unittest.skipUnless(os.environ.get("GDA_REAL_CREATOR_SMOKE")=="1" and shutil.which("godot"),"explicit headless fixture")
    def test_real_godot_positive_and_negative(self):
        runtime=Path(self.tmp.name)/"runtime"
        runtime.mkdir()
        env={**os.environ,"HOME":str(runtime),"XDG_CACHE_HOME":str(runtime),"XDG_CONFIG_HOME":str(runtime),"XDG_DATA_HOME":str(runtime)}
        def run(*args):
            return subprocess.run(["godot","--headless","--fixed-fps","60","--path",str(self.root),*args],env=env,capture_output=True,text=True,timeout=30)
        self.set_source()
        imported=run("--editor","--import","--quit")
        self.assertEqual(imported.returncode,0,imported.stdout+imported.stderr)
        probe=run("--script",str(REPO/"scripts/runtime-probe.gd"))
        self.assertEqual(probe.returncode,0,probe.stdout+probe.stderr)
        report=self.root/"game-runtime-probe.json"
        report.write_text(json.dumps(from_log(probe.stdout+probe.stderr)))
        probe=run("--script",str(REPO/"scripts/creator3d-smoke.gd"))
        self.assertEqual(probe.returncode,0,probe.stdout+probe.stderr)
        log=Path(self.tmp.name)/"creator.log";log.write_text(probe.stdout+probe.stderr)
        c.attach_observation(self.root,log,report)
        self.assertGreaterEqual(c.verify_observation(self.root)["new_moving"],1)
        # Source changes after proof are rejected, even if a plausible prior
        # runtime receipt is present. Real no-input world movement must fail.
        self.set_source(FIXTURE.replace('Input.get_action_strength("move_right") * 4.0','0.0'))
        with self.assertRaises(ValueError): c.verify_observation(self.root)
        probe=run("--script",str(REPO/"scripts/creator3d-smoke.gd"))
        self.assertNotEqual(probe.returncode,0,probe.stdout+probe.stderr)
        self.assertIn("no new collision-bearing world movement",probe.stdout+probe.stderr)
        self.set_source((c.TEMPLATE/"src/main.gd").read_text())
        with self.assertRaises(ValueError): c.validate(self.root,c.VERSION,require_changed=True,allow_build_outputs=True)
        probe=run("--script",str(REPO/"scripts/creator3d-smoke.gd"))
        self.assertNotEqual(probe.returncode,0,probe.stdout+probe.stderr)
        self.assertIn("camera, visible mesh or enabled 3D collision shape absent",probe.stdout+probe.stderr)

if __name__=="__main__":
    unittest.main()
