import unittest
from pathlib import Path
from unittest.mock import patch
from agent.remote import repository_url, publish

class RemoteTests(unittest.TestCase):
    def test_url(self):
        self.assertEqual(repository_url("PataraKutere/GAME-DEV-AGENT"),"https://github.com/PataraKutere/GAME-DEV-AGENT.git")
    def test_invalid_urls(self):
        for value in ["https://evil.test/a","../repo","a/b/c","a/b?token=x","-a/b"]:
            with self.assertRaises(ValueError): repository_url(value)
    def test_main_rejected(self):
        with self.assertRaises(ValueError): publish(Path("."),"a/b","main","abc")
    @patch("agent.remote.git",return_value="dirty")
    def test_dirty_rejected(self,git):
        with self.assertRaises(ValueError): publish(Path("."),"a/b","agent/test","abc")
    @patch("agent.remote.git",side_effect=["","different"])
    def test_unverified_head_rejected(self,git):
        with self.assertRaises(ValueError): publish(Path("."),"a/b","agent/test","abc")
