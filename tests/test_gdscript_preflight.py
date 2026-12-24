import unittest
from agent.gdscript_preflight import check_source
class PreflightTests(unittest.TestCase):
    def test_unclosed_real_model_output(self):
        with self.assertRaisesRegex(ValueError,"unclosed"):
            check_source("extends Node3D\nfunc _ready():\n\tInputMap.set(\n")
    def test_known_godot3_api_in_real_regression(self):
        for old,new in [("SpatialMaterial.new()","StandardMaterial3D"),("DirectionalLight.new()","DirectionalLight3D"),("CubeMesh.new()","BoxMesh"),("Quat(Vector3.ZERO)","Quaternion"),("InputMap.new()","singleton")]:
            with self.assertRaisesRegex(ValueError,new):check_source("extends Node3D\nvar x = "+old)
    def test_valid_string_comment_and_nested_expression(self):
        self.assertTrue(check_source('extends Node3D\n# InputMap.new(\nvar text = "SpatialMaterial.new() [ (@)"\nvar s = """ ( [ }\nhello """\nfunc _physics_process(delta):\n\tvar p = Vector3(1, [2, 3][0], 0)\n',bootstrap=True))
    def test_bootstrap_needs_movement_method(self):
        with self.assertRaisesRegex(ValueError,"physics_process"):check_source("extends Node3D\nfunc _ready():\n\tpass\n",bootstrap=True)
    def test_old_physics_method_from_real_model_is_rejected(self):
        with self.assertRaisesRegex(ValueError,"zero arguments"):
            check_source("extends Node3D\nfunc _physics_process(delta):\n\tplayer.move_and_slide(velocity, Vector3.UP)\n")
        with self.assertRaisesRegex(ValueError,"not extents"):
            check_source("extends Node3D\nfunc _ready():\n\tplayer_shape.shape.extents = Vector3.ONE\n")
        self.assertTrue(check_source("extends Node3D\nfunc _physics_process(delta):\n\tplayer.move_and_slide()\n"))
