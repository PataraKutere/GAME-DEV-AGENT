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
