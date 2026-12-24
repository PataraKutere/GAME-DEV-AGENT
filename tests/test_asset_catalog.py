"""Original procedural materials: real resource load and immutable scope."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from agent import asset_catalog as assets, creator3d
from agent.diff_scope_guard import capture,check
from agent.patch import apply_blocks

class AssetCatalogTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)/"game"
        creator3d.initialize(self.root,creator3d.VERSION)

    def test_selects_relevant_materials_without_game_or_external_download(self):
        self.assertEqual(assets.select("Blue cube on a flat floor"),[])
        names=assets.stage(self.root,"Ataşehir Kayışdağı sokaklarında araç sürme")
        self.assertEqual(names,[assets.PREFIX+x for x in ("asphalt.tres","concrete.tres","grass.tres")])
        self.assertEqual((self.root/"src/main.gd").read_bytes(),(creator3d.TEMPLATE/"src/main.gd").read_bytes())
        self.assertEqual(len(assets.descriptions(self.root)),3)
        creator3d.validate(self.root,creator3d.VERSION)
        with self.assertRaises(ValueError):creator3d.validate(self.root,creator3d.VERSION,require_changed=True)
        with self.assertRaises(ValueError):assets.stage(self.root,"city")

    def test_catalog_is_immutable_and_not_a_model_file_allowance(self):
        names=assets.stage(self.root,"forest city")
        self.assertEqual(len(names),4)
        receipt=capture(self.root,True)
        self.assertEqual(check(self.root,receipt),[])
        for name in names:
            self.assertFalse(creator3d.permitted_source(name))
        p=self.root/names[0];raw=p.read_bytes()
        with self.assertRaisesRegex(ValueError,"SCOPE_BLOCKED"):
            apply_blocks(self.root,[{"path":names[0],"old":raw.decode(),"new":"changed"}],[names[0]])
        p.write_bytes(raw+b"\n# modified")
        with self.assertRaisesRegex(ValueError,"modified trusted material"):creator3d.validate(self.root)
        p.write_bytes(raw)
        p.unlink()
        with self.assertRaisesRegex(ValueError,"escaped source scope"):check(self.root,receipt)
        p.write_bytes(raw)
        fake=self.root/(assets.PREFIX+"unknown.tres");fake.write_bytes(raw)
        with self.assertRaisesRegex(ValueError,"Unrecognized"):creator3d.validate(self.root)
        fake.unlink()
        for i in range(11):
            (self.root/"src"/f"module{i}.gd").write_text("extends Node3D\n")
        creator3d.validate(self.root)
        (self.root/"src"/"extra.gd").write_text("extends Node3D\n")
        with self.assertRaisesRegex(ValueError,"source file or byte limit"):creator3d.validate(self.root)

    def test_planner_sees_catalog_as_read_only_and_coder_can_load_it(self):
        import json
        from agent.planner import plan
        from agent.orchestrator import develop,git
        names=assets.stage(self.root,"city")
        calls=[]
        class Provider:
            response_metadata=[]
            def ask(self,role,system,prompt,**kwargs):
                data=json.loads(prompt)
                calls.append((role,data))
                if role=="plan":
                    return json.dumps({"tasks":[{"title":"Street","acceptance":"Create a visible street with a player"}]})
                return json.dumps({"source":'extends Node3D\nvar road = preload("res://src/dga_catalog_v1/asphalt.tres")\nfunc _physics_process(_delta: float):\n\tpass\n'})
        # Trusted test provider only; this checks actual planner/coder routing,
        # not game quality or model success.
        for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(self.root,*args)
        self.assertTrue(develop(Provider(),self.root,"city","godot",self.root.parent/"report.json"))
        planner=calls[0][1];coder=calls[1][1]
        self.assertTrue(all(name not in planner["tree"] for name in names))
        self.assertEqual(len(planner["available_materials"]),3)
        self.assertEqual(coder["available_materials"],planner["available_materials"])
        self.assertIn('preload("res://src/dga_catalog_v1/asphalt.tres")',(self.root/"src/main.gd").read_text())
        creator3d.validate(self.root,require_changed=True)

    @unittest.skipUnless(os.environ.get("GDA_REAL_CREATOR_SMOKE")=="1" and shutil.which("godot"),"explicit Godot fixture")
    def test_actual_godot_loads_all_materials_and_generates_texture(self):
        names=assets.stage(self.root,"forest city")
        script=self.root/"probe.gd"
        script.write_text('''extends SceneTree
func _initialize() -> void:
	call_deferred("run")
func run() -> void:
	for path in ['''+", ".join('"res://'+name+'"' for name in names)+''']:
		var m := load(path) as StandardMaterial3D
		if m == null or not m.uv1_triplanar or m.roughness < 0.8:
			quit(1)
			return
		var texture := m.albedo_texture as NoiseTexture2D
		if texture == null or not texture.seamless or texture.width != 128 or texture.height != 128:
			quit(2)
			return
		var mesh := MeshInstance3D.new()
		mesh.mesh = PlaneMesh.new()
		mesh.material_override = m
		root.add_child(mesh)
		var image := texture.noise.get_image(128,128)
		if image == null or image.is_empty() or image.get_pixel(0,0) == image.get_pixel(32,32):
			quit(3)
			return
		mesh.queue_free()
	print("PASS loaded four native procedural material resources")
	quit()
''')
        env={**os.environ,"XDG_DATA_HOME":str(self.root.parent/"data"),"XDG_CACHE_HOME":str(self.root.parent/"cache"),"XDG_CONFIG_HOME":str(self.root.parent/"config")}
        for key in ("XDG_DATA_HOME","XDG_CACHE_HOME","XDG_CONFIG_HOME"):Path(env[key]).mkdir()
        r=subprocess.run(["godot","--headless","--path",str(self.root),"--script",str(script)],capture_output=True,text=True,timeout=35,env=env)
        self.assertEqual(r.returncode,0,r.stdout+r.stderr)
        self.assertIn("PASS loaded four",r.stdout)
        self.assertNotIn("SCRIPT ERROR",r.stderr)
        self.assertNotIn("ERROR:",r.stderr)
