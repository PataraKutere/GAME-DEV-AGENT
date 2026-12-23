import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from agent.orchestrator import develop

class CheckpointTests(unittest.TestCase):
    def test_mismatched_tree_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            report = root / "report.json"
            report.with_suffix(".pending.json").write_text(json.dumps({
                "tree": "old", "engine": "godot", "idea": "arena", "tasks": []
            }))
            with patch("agent.orchestrator.git", side_effect=["", "new"]):
                with self.assertRaisesRegex(ValueError, "checkpoint"):
                    develop(Mock(), root, "arena", "godot", report, True)

    def test_matching_completed_queue_skips_planner(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            report = root / "report.json"
            checkpoint = report.with_suffix(".pending.json")
            checkpoint.write_text(json.dumps({
                "tree": "same", "engine": "godot", "idea": "arena", "tasks": []
            }))
            with patch("agent.orchestrator.git", side_effect=["", "same"]), patch("agent.orchestrator.plan") as planner:
                self.assertTrue(develop(Mock(), root, "arena", "godot", report, True))
                planner.assert_not_called()
            self.assertFalse(checkpoint.exists())
