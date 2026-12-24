import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from agent.context import excerpt_context,enforce_visible_edits
from agent.orchestrator import task_context

class BoundedContextTests(unittest.TestCase):
    def test_late_function_found_not_silently_truncated(self):
        with TemporaryDirectory() as tmp:
            root=Path(tmp);(root/"src").mkdir()
            original="extends Node\n"+"# unrelated filler line\n"*1300+"func reset_crystal_score():\n    score = 0\n"
            (root/"src/main.gd").write_text(original)
            ctx=task_context(root,{"files":["src/main.gd"],"title":"Update reset_crystal_score","acceptance":"score reset"},"reset_crystal_score")
            blocks=ctx["excerpts"]["src/main.gd"]
            self.assertTrue(any("func reset_crystal_score():" in b["text"] for b in blocks))
            for b in blocks:
                self.assertIn(b["text"],original)
            self.assertLessEqual(sum(len(b["text"].encode()) for b in blocks),10000)
            enforce_visible_edits([{"path":"src/main.gd","old":"    score = 0","new":"    score = 1"}],ctx)
            with self.assertRaises(ValueError):
                enforce_visible_edits([{"path":"src/main.gd","old":"extends Node","new":"extends Node3D"}],ctx)
    def test_diagnostic_line_anchor(self):
        with TemporaryDirectory() as tmp:
            root=Path(tmp);(root/"src").mkdir()
            (root/"src/main.gd").write_text("".join("var field_%d = 0\n"%i for i in range(900)))
            ctx=excerpt_context(root,["src/main.gd"],"main.gd:899",3000)
            self.assertTrue(any("field_898" in b["text"] for b in ctx["excerpts"]["src/main.gd"]))
    def test_small_file_keeps_full_content(self):
        with TemporaryDirectory() as tmp:
            root=Path(tmp);(root/"src").mkdir()
            (root/"src/main.gd").write_text("extends Node\n")
            ctx=task_context(root,{"files":["src/main.gd"]},"edit")
            self.assertEqual(ctx["files"]["src/main.gd"],"extends Node\n")
