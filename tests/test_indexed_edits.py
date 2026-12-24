import unittest
from agent.patch import resolve_indexed_edits
class IndexedEditTests(unittest.TestCase):
    def test_only_tool_owned_old_source(self):
        blocks={"a":{"path":"src/game.gd","old":'    text = "old"'}}
        result=resolve_indexed_edits([{"block":"a","new":'    text = "new"'}],blocks)
        self.assertEqual(result,[{"path":"src/game.gd","old":'    text = "old"',"new":'    text = "new"'}])
        for bad in ([{"block":"x","new":"no"}],[{"block":"a","new":"one"},{"block":"a","new":"two"}],[{"block":"a","new":"x","path":"other"}]):
            with self.assertRaises(ValueError): resolve_indexed_edits(bad,blocks)
