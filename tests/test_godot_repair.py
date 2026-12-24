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
