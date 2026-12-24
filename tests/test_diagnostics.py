import tempfile
import unittest
from pathlib import Path
from agent.diagnostics import build_feedback

class DiagnosticsTests(unittest.TestCase):
    def test_filters_and_bounds(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"log"
            p.write_text("ordinary output\n"+"Parse Error: "+"x"*900+"\n")
            result=build_feedback(p)
            self.assertTrue(result.startswith("Parse Error:"))
            self.assertLessEqual(len(result),500)
            self.assertNotIn("ordinary output",result)

class FirstErrorTests(unittest.TestCase):
    def test_first_error_not_last_or_injected(self):
        from agent.diagnostics import first_build_error
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"build.log"
            p.write_text("starting\nSCRIPT ERROR: Parse Error: bad indentation\nat: GDScript::reload (res://src/main.gd:9)\nERROR: later problem\n")
            self.assertEqual(first_build_error(p),"SCRIPT ERROR: Parse Error: bad indentation\nat: GDScript::reload (res://src/main.gd:9)")
