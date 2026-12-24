import unittest
from agent.patch import resolve_indexed_edits
class IndexedEditTests(unittest.TestCase):
    def test_only_tool_owned_old_source(self):
        blocks={"a":{"path":"src/game.gd","old":'    text = "old"'}}
        result=resolve_indexed_edits([{"block":"a","new":'    text = "new"'}],blocks)
        self.assertEqual(result,[{"path":"src/game.gd","old":'    text = "old"',"new":'    text = "new"'}])
        for bad in ([{"block":"x","new":"no"}],[{"block":"a","new":"one"},{"block":"a","new":"two"}],[{"block":"a","new":"x","path":"other"}]):
            with self.assertRaises(ValueError): resolve_indexed_edits(bad,blocks)

    def test_nested_repo_cannot_skip_patch_silently(self):
        import tempfile,subprocess
        from pathlib import Path
        from agent.patch import apply_blocks
        with tempfile.TemporaryDirectory() as t:
            parent=Path(t)
            subprocess.run(["git","init","-q",t],check=True)
            root=parent/"out"/"game";(root/"src").mkdir(parents=True)
            file=root/"src/test.gd";file.write_text("var score = 1\n")
            edits=[{"path":"src/test.gd","old":"var score = 1","new":"var score = 2"}]
            with self.assertRaisesRegex(ValueError,"isolated"):
                apply_blocks(root,edits,["src/test.gd"])
            self.assertEqual(file.read_text(),"var score = 1\n")
            subprocess.run(["git","init","-q",str(root)],check=True)
            apply_blocks(root,edits,["src/test.gd"])
            self.assertEqual(file.read_text(),"var score = 2\n")
