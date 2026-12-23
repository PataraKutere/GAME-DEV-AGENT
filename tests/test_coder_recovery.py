import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from agent.orchestrator import develop, git

class CoderRecoveryTests(unittest.TestCase):
    def test_wrapped_edits_commit(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)/"game"
            root.mkdir()
            (root/"src").mkdir()
            (root/"src/main.gd").write_text("extends Node\n")
            git(root,"init")
            git(root,"config","user.name","Test")
            git(root,"config","user.email","test@localhost")
            git(root,"add",".")
            git(root,"commit","-m","base")
            task={"title":"Update","acceptance":"Changed","files":["src/main.gd"]}
            provider=Mock()
            provider.ask.return_value=json.dumps({"edits":[{"path":"src/main.gd","old":"extends Node","new":"extends Node3D"}]})
            with patch("agent.orchestrator.plan",return_value=[task]):
                self.assertTrue(develop(provider,root,"game","godot",Path(d)/"report.json"))
            self.assertEqual((root/"src/main.gd").read_text(),"extends Node3D\n")
            self.assertEqual(git(root,"log","-1","--format=%s").strip(),"Update")
