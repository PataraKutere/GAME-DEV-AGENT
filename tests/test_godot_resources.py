import json,tempfile,unittest
from pathlib import Path
from unittest.mock import Mock,patch
from agent.context import allowed
from agent.godot_resources import inventory,missing_dependencies
from agent.verifier import verify
from agent.orchestrator import develop,git
from agent.providers import QuotaDeferred

class ResourceTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)/"game";self.root.mkdir();(self.root/"src").mkdir()
        self.main=self.root/"src/main.gd";self.main.write_text("extends Node3D\n")
        for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(self.root,*args)
        self.report=self.root.parent/"game-report.json"
    def test_actual_missing_scene_failure_is_detected_before_build(self):
        self.main.write_text('extends Node3D\nconst A=preload("res://zones/zone1.tscn")\nconst B=preload("res://zones/zone2.tscn")\nconst C=preload("res://zones/zone3.tscn")\n')
        ok,error=verify(self.root,"godot")
        self.assertFalse(ok)
        self.assertIn("zone1.tscn",error);self.assertIn("zone2.tscn",error);self.assertIn("zone3.tscn",error)
    def test_scoped_scene_resource_and_real_reference(self):
        self.assertTrue(allowed("src/zones/zone1.tscn"))
        self.assertTrue(allowed("src/zones/material.tres"))
        self.assertFalse(allowed("zones/zone1.tscn"))
        self.assertFalse(allowed("src/../project.godot"))
        scene=self.root/"src/zone.tscn";scene.write_text('[gd_scene format=3]\n[node name="Zone" type="Node3D"]\n')
        self.main.write_text('extends Node3D\nconst A=preload("res://src/zone.tscn")\n')
        self.assertTrue(verify(self.root,"godot")[0]);self.assertIn("src/zone.tscn",inventory(self.root))
        scene.write_text('[gd_scene format=3]\n[ext_resource type="Script" path="res://src/nonexistent.gd" id="1"]\n[node name="Zone" type="Node3D"]\n')
        self.assertFalse(verify(self.root,"godot")[0])
    def test_comment_strings_optional_load_and_hidden_directory_not_counted(self):
        self.main.write_text("extends Node3D\n# preload(\"res://not-real.tscn\")\nvar example='preload(\"res://not-real.tscn\")'\nfunc f():\n\treturn load(\"res://optional.tscn\")\n")
        (self.root/".godot").mkdir();(self.root/".godot/ignored.gd").write_text('var x=preload("res://missing.tscn")')
        self.assertEqual(missing_dependencies(self.root),set())
    def test_unsafe_path_and_symlink_are_not_accepted(self):
        self.main.write_text('extends Node3D\nconst A=preload("res://../outside.tscn")\n')
        self.assertFalse(verify(self.root,"godot")[0])
        self.main.write_text('extends Node3D\nconst A=preload("res://src/link.tscn")\n')
        outside=self.root.parent/"outside.tscn";outside.write_text("hi")
        (self.root/"src/link.tscn").symlink_to(outside)
        self.assertFalse(verify(self.root,"godot")[0])
    def test_agent_retries_invalid_resource_then_commits_valid_scene(self):
        provider=Mock()
        task={"title":"Scene","acceptance":"Real resource","files":["src/main.gd","src/zone.tscn"]}
        provider.ask.side_effect=[
            json.dumps([{"path":"src/main.gd","old":"extends Node3D","new":'extends Node3D\nconst A=preload("res://src/zone.tscn")'}]),
            json.dumps([{"path":"src/zone.tscn","old":"","new":'[gd_scene format=3]\n[node name="Zone" type="Node3D"]'},{"path":"src/main.gd","old":"extends Node3D","new":'extends Node3D\nconst A=preload("res://src/zone.tscn")'}])
        ]
        with patch("agent.orchestrator.plan",return_value=[task]):
            self.assertTrue(develop(provider,self.root,"Build zone","godot",self.report))
        result=json.loads(self.report.read_text())[0]
        self.assertEqual(result["attempt"],2);self.assertIn("mandatory Godot resource",result["previous_failures"][0]["error"])
        self.assertTrue((self.root/"src/zone.tscn").is_file())
        self.assertTrue(verify(self.root,"godot")[0])
    def test_old_gaps_can_shrink_but_final_gate_rejects_incomplete_repair(self):
        self.main.write_text('extends Node3D\nconst A=preload("res://src/a.tscn")\nconst B=preload("res://src/b.tscn")\n')
        git(self.root,"add",".");git(self.root,"commit","-qm","broken baseline")
        provider=Mock();provider.ask.return_value=json.dumps([{"path":"src/a.tscn","old":"","new":'[gd_scene format=3]\n[node name="A" type="Node3D"]'}])
        with patch("agent.orchestrator.plan",return_value=[{"title":"Fix A","acceptance":"Provide A","files":["src/a.tscn"]}]):
            self.assertFalse(develop(provider,self.root,"Fix both","godot",self.report))
        self.assertEqual(json.loads(self.report.read_text())[-1]["stage"],"resource_validation")
    def test_resume_preserves_receipts_and_does_not_repeat_first_edit(self):
        tasks=[{"title":"First","acceptance":"First edit","files":["src/main.gd"]},{"title":"Second","acceptance":"Second edit","files":["src/main.gd"]}]
        provider=Mock()
        provider.ask.side_effect=[json.dumps([{"path":"src/main.gd","old":"extends Node3D","new":"extends Node3D\n# first"}]),QuotaDeferred("zero")]
        with patch("agent.orchestrator.plan",return_value=tasks):
            self.assertFalse(develop(provider,self.root,"Two edits","godot",self.report))
        cp=json.loads(self.report.with_suffix(".pending.json").read_text())
        self.assertEqual(cp["tasks"],[tasks[1]]);self.assertEqual(cp["completed"][0]["task"],tasks[0])
        provider.ask.side_effect=None
        provider.ask.return_value=json.dumps([{"path":"src/main.gd","old":"# first","new":"# first\n# second"}])
        with patch("agent.orchestrator.plan") as planner:
            self.assertTrue(develop(provider,self.root,"Two edits","godot",self.report,True));planner.assert_not_called()
        self.assertEqual([x["task"]["title"] for x in json.loads(self.report.read_text())],["First","Second"])

    def test_read_only_scene_layout_exposes_real_existing_node_names(self):
        from agent.godot_resources import scene_layout
        (self.root/"main.tscn").write_text('[gd_scene format=3]\n[node name="Root" type="Node3D"]\n[node name="ActualCamera" type="Camera3D" parent="."]\n')
        layout=scene_layout(self.root)
        self.assertEqual(layout[0]["scene"],"main.tscn")
        self.assertEqual(layout[0]["nodes"][1],{"name":"ActualCamera","type":"Camera3D","parent":"."})
