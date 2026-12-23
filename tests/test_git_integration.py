import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from agent.remote import publish
from agent.orchestrator import git
from agent.providers import Provider

class GitIntegration(unittest.TestCase):
    def test_real_commit_and_push(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)/"work"
            bare=Path(tmp)/"remote.git"
            root.mkdir()
            git(root,"init")
            git(root,"init","--bare",str(bare))
            git(root,"config","user.name","Test")
            git(root,"config","user.email","test@localhost")
            git(root,"remote","add","origin",str(bare))
            (root/"game.txt").write_text("game")
            git(root,"add","game.txt")
            git(root,"commit","-m","game")
            head=git(root,"rev-parse","HEAD").strip()
            with patch("agent.remote.repository_url",return_value=str(bare)):
                publish(root,"owner/repo","agent/test",head)
            self.assertEqual(git(bare,"rev-parse","refs/heads/agent/test").strip(),head)

    @patch.dict("os.environ",{},clear=True)
    def test_direct_paid_provider_blocked(self):
        for name in ("gemini","nvidia"):
            with self.assertRaises(ValueError):
                Provider(name,"model","model")
