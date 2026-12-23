import unittest
from unittest.mock import patch
from agent.providers import ModelRouter

class FreeFallbackTests(unittest.TestCase):
    @patch.dict("os.environ", {"OPENROUTER_API_KEY":"test","OPENROUTER_FREE_FALLBACK_MODELS":"example/a:free,example/a:free,example/paid"}, clear=True)
    def test_free_only_and_deduplicated(self):
        router = ModelRouter()
        self.assertEqual([p.models["code"] for p in router.providers], ["openrouter/free","example/a:free"])

    @patch.dict("os.environ", {"OPENROUTER_API_KEY":"test","OPENROUTER_FREE_FALLBACK_MODELS":"a:free,b:free,c:free,d:free"}, clear=True)
    def test_bounded_fallbacks(self):
        self.assertEqual(len(ModelRouter().providers), 4)
