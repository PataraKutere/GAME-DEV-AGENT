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

    @patch("agent.providers.free_remaining",return_value=2)
    def test_cached_quota_counts_each_attempt_without_repeated_status_calls(self,quota):
        router=ModelRouter.__new__(ModelRouter);router.calls=0
        hosted,local=Mock(),Mock();hosted.name="openrouter";hosted.key="fixture";hosted.ask.return_value="remote";local.name="local_cpu";local.ask.return_value="local"
        router.providers=[hosted,local]
        self.assertEqual(router.ask("code","",""),"remote")
        self.assertEqual(router.ask("code","",""),"remote")
        self.assertEqual(router.ask("code","",""),"local")
        quota.assert_called_once();self.assertEqual(hosted.ask.call_count,2)
    @patch("agent.providers.free_remaining",return_value=10)
    def test_real_429_switches_provider_instead_of_retrying(self,quota):
        from agent.providers import TransientProviderError
        router=ModelRouter.__new__(ModelRouter);router.calls=0
        hosted,local=Mock(),Mock();hosted.name="openrouter";hosted.key="fixture";hosted.ask.side_effect=TransientProviderError("Provider HTTP 429");local.name="local_cpu";local.ask.return_value="local"
        router.providers=[hosted,local]
        self.assertEqual(router.ask("code","",""),"local");self.assertEqual(router.ask("code","",""),"local")
        hosted.ask.assert_called_once();quota.assert_called_once()
