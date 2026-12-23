import unittest
from unittest.mock import Mock, patch
from agent.providers import ModelRouter, TransientProviderError

class RetryTests(unittest.TestCase):
    def router(self, *providers):
        router = ModelRouter.__new__(ModelRouter)
        router.providers = providers
        router.calls = 0
        return router

    @patch("agent.providers.time.sleep")
    def test_transient_retry(self, sleep):
        provider = Mock()
        provider.ask.side_effect = [TransientProviderError("429"), "ok"]
        router = self.router(provider)
        self.assertEqual(router.ask("code", "", ""), "ok")
        self.assertEqual(router.calls, 2)
        sleep.assert_called_once_with(2)

    def test_permanent_failure_falls_back(self):
        first, second = Mock(), Mock()
        first.ask.side_effect = RuntimeError("401")
        second.ask.return_value = "ok"
        self.assertEqual(self.router(first, second).ask("code", "", ""), "ok")
        first.ask.assert_called_once()

    @patch("agent.providers.time.sleep")
    def test_budget(self, sleep):
        provider = Mock()
        provider.ask.side_effect = TransientProviderError("429")
        router = self.router(provider)
        router.calls = 24
        with self.assertRaises(RuntimeError):
            router.ask("code", "", "")
        self.assertEqual(router.calls, 25)
        provider.ask.assert_called_once()
