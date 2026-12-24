import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from agent.orchestrator import develop, git

class CoderRecoveryTests(unittest.TestCase):
    def test_wrapped_edits_commit(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)/"game"
            root.mkdir()
            (root/"src").mkdir()
            (root/"src/main.gd").write_text("extends Node\n")
            git(root,"init")
            git(root,"config","user.name","Test")
            git(root,"config","user.email","test@localhost")
            git(root,"add",".")
            git(root,"commit","-m","base")
            task={"title":"Update","acceptance":"Changed","files":["src/main.gd"]}
            provider=Mock()
            provider.ask.return_value=json.dumps({"edits":[{"path":"src/main.gd","old":"extends Node","new":"extends Node3D"}]})
            with patch("agent.orchestrator.plan",return_value=[task]):
                self.assertTrue(develop(provider,root,"game","godot",Path(d)/"report.json"))
            self.assertEqual((root/"src/main.gd").read_text(),"extends Node3D\n")
            self.assertEqual(git(root,"log","-1","--format=%s").strip(),"Update")

    def test_invalid_scope_does_not_split_after_three_failures(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)/"game";(root/"src").mkdir(parents=True)
            (root/"src/main.gd").write_text("extends Node\n")
            for args in (("init","-q"),("config","user.name","Test"),("config","user.email","test@localhost"),("add","."),("commit","-qm","base")):git(root,*args)
            provider=Mock();provider.ask.return_value=json.dumps([{"path":"src/escape.gd","old":"","new":"x"}])
            task={"title":"Update","acceptance":"Change code","files":["src/main.gd"]}
            report=Path(d)/"report.json"
            with patch("agent.orchestrator.plan",return_value=[task]),patch("agent.orchestrator.split_task") as split:
                self.assertFalse(develop(provider,root,"game","godot",report))
                split.assert_not_called()
            self.assertEqual(provider.ask.call_count,3)
            state=json.loads(report.with_suffix(".pending.json").read_text())
            self.assertEqual(len(state["task_failures"]["failures"]),3)
            self.assertTrue(all(not x["split_eligible"] for x in state["task_failures"]["failures"]))

    def test_quota_does_not_reset_failed_attempt_counter(self):
        from agent.providers import QuotaDeferred
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)/"game";(root/"src").mkdir(parents=True)
            (root/"src/main.gd").write_text("extends Node\n")
            for args in (("init","-q"),("config","user.name","Test"),("config","user.email","test@localhost"),("add","."),("commit","-qm","base")):git(root,*args)
            provider=Mock()
            bad=json.dumps([{"path":"src/escape.gd","old":"","new":"x"}])
            provider.ask.side_effect=[bad,QuotaDeferred("fixture","local_cpu_budget")]
            task={"title":"Update","acceptance":"Change code","files":["src/main.gd"]};report=Path(d)/"report.json"
            with patch("agent.orchestrator.plan",return_value=[task]):
                self.assertFalse(develop(provider,root,"game","godot",report))
            saved=json.loads(report.with_suffix(".pending.json").read_text());self.assertEqual(len(saved["task_failures"]["failures"]),1)
            provider.ask.side_effect=None;provider.ask.return_value=bad;provider.ask.reset_mock()
            with patch("agent.orchestrator.plan") as plan,patch("agent.orchestrator.split_task") as split:
                self.assertFalse(develop(provider,root,"game","godot",report,True))
                plan.assert_not_called();split.assert_not_called()
            self.assertEqual(provider.ask.call_count,2)
