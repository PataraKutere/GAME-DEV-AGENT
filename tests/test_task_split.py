import json
import unittest
from unittest.mock import Mock, patch
from pathlib import Path
from agent.orchestrator import split_task

class TaskSplitTests(unittest.TestCase):
    def setUp(self):
        self.parent = {"title":"Arena","acceptance":"Movement and score","files":["src/main.gd"]}
        self.children = [{"title":"Move","acceptance":"Movement","files":["src/main.gd"]},{"title":"Score","acceptance":"Score","files":["src/main.gd"]}]

    def split(self, children):
        provider = Mock()
        provider.ask.return_value = json.dumps(children)
        with patch("agent.orchestrator.collect", return_value={}):
            return split_task(provider, Path("."), self.parent, "godot")

    def test_valid_split(self):
        self.assertEqual(self.split(self.children), self.children)

    def test_scope_escape(self):
        self.children[0]["files"] = ["src/other.gd"]
        with self.assertRaises(ValueError):
            self.split(self.children)

    def test_duplicate(self):
        with self.assertRaises(ValueError):
            self.split([self.children[0], self.children[0]])

    def test_unchanged_acceptance(self):
        self.children[0]["acceptance"] = self.parent["acceptance"]
        with self.assertRaises(ValueError):
            self.split(self.children)

    def test_wrong_count(self):
        with self.assertRaises(ValueError):
            self.split(self.children[:1])
