import unittest
from unittest.mock import Mock, patch
from agent.providers import ModelRouter

class FreeQuotaTests(unittest.TestCase):
    @patch("agent.providers.free_remaining", return_value=0)
    def test_exhausted_quota(self, quota):
        router = ModelRouter.__new__(ModelRouter)
        first = Mock(name="first")
        first.name = "openrouter"
        first.key = "test"
        second = Mock()
        second.name = "gemini"
        second.ask.return_value = "ok"
        router.providers = [first, second]
        router.calls = 0
        self.assertEqual(router.ask("code", "", ""), "ok")
        first.ask.assert_not_called()
        self.assertEqual(router.calls, 1)
