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

    def test_remote_quota_does_not_mask_local_truncation(self):
        from unittest.mock import patch
        router=ModelRouter.__new__(ModelRouter);router.calls=0
        remote,local=Mock(),Mock();remote.name="openrouter";remote.key="fixture";local.name="local_cpu"
        local.ask.side_effect=ValueError("Local CPU response truncated; use smaller edits")
        router.providers=[remote,local]
        with patch("agent.providers.free_remaining",return_value=0):
            with self.assertRaisesRegex(RuntimeError,"truncated"):
                router.ask("code","system","prompt")
        remote.ask.assert_not_called()

    def test_local_compute_budget_is_resumable_not_success(self):
        from agent.providers import QuotaDeferred
        router=ModelRouter.__new__(ModelRouter);router.calls=0
        local=Mock();local.name="local_cpu";local.ask.side_effect=RuntimeError("Local CPU call budget exhausted")
        router.providers=[local]
        with self.assertRaisesRegex(QuotaDeferred,"work budget exhausted"):
            router.ask("code","system","prompt")
