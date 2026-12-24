import json
import unittest
from unittest.mock import Mock, patch
from pathlib import Path
from agent.planner import plan

class PlannerRecoveryTests(unittest.TestCase):
    @patch("agent.planner.tree", return_value=[])
    def test_recovers_wrapped_plan(self, tree):
        task={"title":"Move","acceptance":"Touch moves player","files":["src/main.gd"]}
        provider=Mock()
        provider.ask.side_effect=['{}',json.dumps({"tasks":[task]})]
        self.assertEqual(plan(provider,Path("."),"game","godot"),[task])
        self.assertEqual(provider.ask.call_count,2)
        self.assertEqual(json.loads(provider.ask.call_args.args[2])["previous_error"],"Invalid plan")

    @patch("agent.planner.tree", return_value=[])
    def test_rejects_unsafe_scope_after_retries(self, tree):
        provider=Mock()
        provider.ask.return_value=json.dumps([{"title":"Bad","acceptance":"Bad","files":[".github/workflows/test.yml"]}])
        with self.assertRaisesRegex(ValueError,"Planner failed after 3 attempts"):
            plan(provider,Path("."),"game","godot")
        self.assertEqual(provider.ask.call_count,3)

    def test_large_mission_can_plan_six_distinct_steps(self):
        task=lambda i:{"title":f"Step {i}","acceptance":f"Real result {i}","files":["src/main.gd"]}
        provider=Mock();provider.ask.return_value=json.dumps([task(i) for i in range(6)])
        with patch("agent.planner.tree",return_value=[]),patch("agent.planner.inventory",return_value=[]),patch("agent.planner.missing_dependencies",return_value=set()):
            self.assertEqual(len(plan(provider,Path("."),"- Map\n- Controls\n- Enemies\n- Inventory\n- Save\n- Menus","godot")),6)
    def test_small_mission_keeps_budget(self):
        from agent.planner import requested_task_limit
        self.assertEqual(requested_task_limit("Fix jump"),3)
