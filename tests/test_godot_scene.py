import tempfile
import unittest
from pathlib import Path
from agent.godot_scene import analyze

class SceneTests(unittest.TestCase):
    def test_missing_and_present(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            src = root / "src"
            src.mkdir()
            (src / "main.tscn").write_text('[gd_scene format=3]\n[ext_resource type="Script" path="res://src/main.gd" id="1"]\n[node name="Game" type="Node3D"]\nscript = ExtResource("1")\n[node name="Timer" type="Timer" parent="."]\n')
            (src / "main.gd").write_text('extends Node3D\nfunc _ready():\n\t$Timer.start()\n\t$ScoreLabel.visible = true\n')
            issues = analyze(root)
            self.assertEqual(len(issues), 1)
            self.assertIn("ScoreLabel", issues[0])
