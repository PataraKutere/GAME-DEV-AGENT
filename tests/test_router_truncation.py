import unittest
from unittest.mock import Mock
from agent.providers import ModelRouter

class RouterTruncationTests(unittest.TestCase):
    def test_fallback(self):
        router = ModelRouter.__new__(ModelRouter)
        first, second = Mock(), Mock()
        first.ask.side_effect = ValueError("Truncated model response")
        second.ask.return_value = "[]"
        router.providers = [first, second]
        router.calls = 0
        self.assertEqual(router.ask("plan", "system", "prompt"), "[]")
        self.assertEqual(router.calls, 2)
        second.ask.assert_called_once_with("plan", "system", "prompt")

    def test_all_truncated(self):
        router = ModelRouter.__new__(ModelRouter)
        first = Mock()
        first.ask.side_effect = ValueError("Truncated model response")
        router.providers = [first]
        router.calls = 0
        with self.assertRaises(RuntimeError):
            router.ask("plan", "system", "prompt")
