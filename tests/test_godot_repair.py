import unittest
from agent.godot_repair import repair_gdscript_ternary
ERROR='Parse Error: Unexpected "?" in source. If you want a ternary operator, use "truthy_value if true_condition else falsy_value".'
class GodotRepairTests(unittest.TestCase):
    def test_preserve_expressions_and_quoted_colon(self):
        before='    label.text = score == 8 ? "YOU WIN | Score: 8/8" : "TIME UP | Score: %d/8" % score'
        expected='    label.text = ("YOU WIN | Score: 8/8") if (score == 8) else ("TIME UP | Score: %d/8" % score)'
        self.assertEqual(repair_gdscript_ternary(before,ERROR),expected)
    def test_reject_unknown_diagnostics_and_nested_or_ambiguous_conditional(self):
        self.assertIsNone(repair_gdscript_ternary("x = a ? b : c","other error"))
        for line in ('x = a ? b ? c : d : e','x = "?"','x = a ? b : c # comment','x = a ? (b : c'):
            self.assertIsNone(repair_gdscript_ternary(line,ERROR))

    def test_apply_only_real_compiler_anchored_path(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        import subprocess
        from agent.godot_repair import repair_from_log
        with TemporaryDirectory() as d:
            root=Path(d)/"game";(root/"src").mkdir(parents=True)
            subprocess.run(["git","init","-q",str(root)],check=True)
            p=root/"src/main.gd";p.write_text('x = a ? b : c\n')
            log=Path(d)/"build.log"
            log.write_text(ERROR+"\n at: GDScript::reload (res://src/main.gd:1)\n")
            self.assertTrue(repair_from_log(root,log))
            self.assertEqual(p.read_text(),"x = (b) if (a) else (c)\n")
            self.assertFalse(repair_from_log(root,log))

    def test_explicit_variant_inference_preserves_right_expression(self):
        from agent.godot_repair import repair_variant_inference
        diag="Parse Error: The variable type is being inferred from a Variant value, so it will be typed as Variant. (Warning treated as error.)"
        self.assertEqual(repair_variant_inference("\tvar result := JSON.parse_string(raw)",diag),"\tvar result: Variant = JSON.parse_string(raw)")
        for line in ("result := value","@export var result := value","var result: int = 1","var result := value; print(value)"):
            self.assertIsNone(repair_variant_inference(line,diag))
        self.assertIsNone(repair_variant_inference("var result := value","unrelated compiler error"))

    def test_never_repairs_later_error_at_wrong_location(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        import subprocess
        from agent.godot_repair import repair_from_log
        with TemporaryDirectory() as d:
            root=Path(d)/"game";(root/"src").mkdir(parents=True)
            subprocess.run(["git","init","-q",str(root)],check=True)
            p=root/"src/main.gd";p.write_text("x = a ? b : c\n")
            log=Path(d)/"build.log"
            log.write_text("SCRIPT ERROR: Parse Error: Unknown identifier\n at: GDScript::reload (res://src/other.gd:1)\n"+ERROR+"\n at: GDScript::reload (res://src/main.gd:1)\n")
            self.assertFalse(repair_from_log(root,log))
            self.assertEqual(p.read_text(),"x = a ? b : c\n")

    def test_real_variant_compiler_failure_then_success(self):
        import os,shutil,subprocess
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from agent.godot_repair import repair_from_log
        if not shutil.which("godot") or os.environ.get("GDA_REAL_CREATOR_SMOKE")!="1":
            self.skipTest("explicit real engine fixture")
        with TemporaryDirectory() as d:
            base=Path(d);root=base/"game";(root/"src").mkdir(parents=True)
            subprocess.run(["git","init","-q",str(root)],check=True)
            (root/"project.godot").write_text('config_version=5\n[application]\nconfig/name="Diagnostic fixture"\n')
            p=root/"src/main.gd";p.write_text('extends Node\nfunc _ready():\n\tvar item := JSON.parse_string("{}")\n\tprint(item)\n')
            home=base/"home";home.mkdir()
            env={**os.environ,"HOME":str(home),"XDG_DATA_HOME":str(home),"XDG_CACHE_HOME":str(home),"XDG_CONFIG_HOME":str(home)}
            def check():return subprocess.run(["godot","--headless","--path",str(root),"--check-only","--script","res://src/main.gd"],capture_output=True,text=True,timeout=30,env=env)
            before=check();self.assertNotEqual(before.returncode,0,before.stdout+before.stderr)
            log=base/"build.log";log.write_text(before.stdout+before.stderr)
            self.assertTrue(repair_from_log(root,log),log.read_text())
            after=check();self.assertEqual(after.returncode,0,after.stdout+after.stderr)
            self.assertIn('var item: Variant = JSON.parse_string("{}")',p.read_text())
