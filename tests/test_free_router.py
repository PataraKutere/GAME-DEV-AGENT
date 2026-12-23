import os
import unittest
from unittest.mock import patch
from agent.providers import Provider, ModelRouter

class FreeRouterTests(unittest.TestCase):
    @patch.dict(os.environ, {"OPENROUTER_API_KEY":"test"}, clear=True)
    def test_default_router(self):
        self.assertEqual(ModelRouter().providers[0].models, {"plan":"openrouter/free","code":"openrouter/free"})

    @patch.dict(os.environ, {"OPENROUTER_API_KEY":"test"}, clear=True)
    def test_mixed_paid_rejected(self):
        with self.assertRaises(ValueError):
            Provider("openrouter","openrouter/free","openrouter/auto")
