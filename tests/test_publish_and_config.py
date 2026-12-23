import os
import unittest
from pathlib import Path
from unittest.mock import patch
from agent.remote import publish
from agent.providers import Provider, ModelRouter

class PublishTests(unittest.TestCase):
    @patch("agent.remote.git", side_effect=["", "abc", "https://github.com/other/repo.git"])
    def test_remote_mismatch(self, git):
        with self.assertRaises(ValueError):
            publish(Path("."), "owner/repo", "agent/test", "abc")
        self.assertEqual(git.call_count, 3)

    @patch("agent.remote.git", side_effect=["", "abc", "https://github.com/owner/repo.git", ""])
    def test_push_ref(self, git):
        publish(Path("."), "owner/repo", "agent/test", "abc")
        args = git.call_args.args
        self.assertIn("HEAD:refs/heads/agent/test", args)
        self.assertNotIn("--force", args)

class ConfigurationTests(unittest.TestCase):
    @patch.dict(os.environ, {}, clear=True)
    def test_missing_configuration(self):
        with self.assertRaises(ValueError):
            ModelRouter()

    @patch.dict(os.environ, {"OPENROUTER_API_KEY":"test"}, clear=True)
    def test_paid_model_rejected(self):
        with self.assertRaises(ValueError):
            Provider("openrouter", "paid", "paid")

    @patch.dict(os.environ, {"OPENROUTER_API_KEY":"test", "OPENROUTER_PLANNER_MODEL":"example:free", "OPENROUTER_CODER_MODEL":"example:free"}, clear=True)
    def test_free_router(self):
        self.assertEqual(ModelRouter().providers[0].name, "openrouter")

    @patch.dict(os.environ, {"GEMINI_API_KEY":"test", "GEMINI_PLANNER_MODEL":"example", "GEMINI_CODER_MODEL":"example"}, clear=True)
    def test_unconfirmed_gemini_rejected(self):
        with self.assertRaises(ValueError):
            ModelRouter()
