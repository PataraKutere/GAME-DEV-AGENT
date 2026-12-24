import tempfile,unittest
from pathlib import Path
from agent.context import source_symbols, allowed, tree
class SymbolTests(unittest.TestCase):
    def test_exact_related_declarations_outside_edit_scope(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);(root/"src").mkdir()
            (root/"src/player.gd").write_text("extends Node3D\nfunc move_player():\n    pass\n")
            (root/"src/inventory.gd").write_text("class_name Inventory\nsignal item_added\nfunc add_item(item):\n    pass\n")
            (root/"src/menu.gd").write_text("func menu():\n    pass\n")
            matches=source_symbols(root,"inventory add_item",["src/player.gd"])
            self.assertTrue(any(x["declaration"]=="func add_item(item):" and x["path"]=="src/inventory.gd" for x in matches))
            self.assertTrue(all(x["path"]!="src/player.gd" for x in matches))
            self.assertFalse(any("pass" in x["declaration"] for x in matches))
            self.assertFalse(allowed("src//player.gd"));self.assertFalse(allowed("src/./player.gd"))
            (root/"src/.hidden").mkdir();(root/"src/.hidden/x.gd").write_text("func secret(): pass")
            self.assertEqual(tree(root),["src/inventory.gd","src/menu.gd","src/player.gd"])
