import unittest
from agent.recovery import has_verified_build

class RecoveryTests(unittest.TestCase):
    def test_only_verified_nonexpired_artifact(self):
        runs = [{"id":1,"event":"schedule","created_at":"2026-12-24"}]
        self.assertTrue(has_verified_build(runs,{1:[{"name":"verified-game-build","expired":False}]},2,"2026-12-24"))
        self.assertFalse(has_verified_build(runs,{1:[{"name":"verified-game-build","expired":True}]},2,"2026-12-24"))
        self.assertFalse(has_verified_build(runs,{1:[{"name":"generated-source","expired":False}]},2,"2026-12-24"))
    def test_current_run_excluded(self):
        self.assertFalse(has_verified_build([{"id":1,"event":"schedule","created_at":"2026-12-24"}],{1:[{"name":"verified-game-build","expired":False}]},1,"2026-12-24"))
