import json
import unittest
from unittest.mock import Mock, patch
from pathlib import Path
from agent.orchestrator import split_task

class TaskSplitTests(unittest.TestCase):
    def setUp(self):
        self.parent = {"title":"Arena","acceptance":"Movement and score","files":["src/main.gd"]}
        self.children = [{"title":"Move","acceptance":"Movement","files":["src/main.gd"]},{"title":"Score","acceptance":"Score","files":["src/main.gd"]}]

    def split(self, children):
        provider = Mock()
        provider.ask.return_value = json.dumps(children)
        with patch("agent.orchestrator.collect", return_value={}):
            return split_task(provider, Path("."), self.parent, "godot")

    def test_valid_split(self):
        self.assertEqual(self.split(self.children), self.children)

    def test_scope_escape(self):
        self.children[0]["files"] = ["src/other.gd"]
        with self.assertRaises(ValueError):
            self.split(self.children)

    def test_duplicate(self):
        with self.assertRaises(ValueError):
            self.split([self.children[0], self.children[0]])

    def test_unchanged_acceptance(self):
        self.children[0]["acceptance"] = self.parent["acceptance"]
        with self.assertRaises(ValueError):
            self.split(self.children)

    def test_wrong_count(self):
        with self.assertRaises(ValueError):
            self.split(self.children[:1])

class ScopeRecoveryTests(unittest.TestCase):
    def test_path_free_single_file_bound_by_trusted_tool(self):
        from agent.orchestrator import normalize_task_edits
        task={"files":["src/main.gd"]}
        self.assertEqual(normalize_task_edits([{"old":"x","new":"y"}],task),[{"path":"src/main.gd","old":"x","new":"y"}])
        with self.assertRaisesRegex(ValueError,"Outside task scope"):
            normalize_task_edits([{"path":"src/other.gd","old":"x","new":"y"}],task)
        with self.assertRaises(ValueError):
            normalize_task_edits([{"old":"x","new":"y"}],{"files":["src/a.gd","src/b.gd"]})
    def test_split_receives_rejection_feedback_then_valid_plan(self):
        task={"title":"Arena","acceptance":"Movement and score","files":["src/main.gd"]}
        good=[{"title":"Move","acceptance":"Movement","files":["src/main.gd"]},{"title":"Score","acceptance":"Score","files":["src/main.gd"]}]
        bad=[{**good[0],"acceptance":" Movement  and score "},good[1]]
        p=Mock();p.ask.side_effect=[json.dumps(bad),json.dumps(good)]
        with patch("agent.orchestrator.collect",return_value={}):
            result=split_task(p,Path("."),task,"godot")
        self.assertEqual(result,good)
        self.assertEqual(p.ask.call_count,2)
        self.assertIn("Subtask must be narrower",json.loads(p.ask.call_args.args[2])["previous_error"])

    def test_real_git_scope_error_then_path_free_retry_keeps_other_files(self):
        import tempfile
        from agent.orchestrator import develop,git
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)/"game";root.mkdir();(root/"src").mkdir()
            target=root/"src/main.gd";other=root/"src/zones.gd"
            target.write_text("extends Node3D\nvar score=0\n");other.write_text("extends Node\n")
            for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(root,*args)
            provider=Mock()
            provider.ask.side_effect=[json.dumps([{"path":"src/zones.gd","old":"extends Node","new":"extends Node3D"}]),json.dumps([{"old":"score=0","new":"score=2"}])]
            task={"title":"Implement game logic","acceptance":"Set score to two","files":["src/main.gd"]}
            report=root.parent/"report.json"
            with patch("agent.orchestrator.plan",return_value=[task]):
                self.assertTrue(develop(provider,root,"Implement existing game logic","godot",report))
            self.assertIn("score=2",target.read_text());self.assertEqual(other.read_text(),"extends Node\n")
            final=json.loads(report.read_text());self.assertEqual(final[0]["attempt"],2)
            self.assertIn("Outside task scope: src/zones.gd",final[0]["previous_failures"][0]["error"])
            last=json.loads(provider.ask.call_args.args[2]);self.assertEqual(last["allowed_edit_paths"],["src/main.gd"])
            self.assertNotIn("source_symbols_read_only",last["context"])
            self.assertIn("without a path",provider.ask.call_args.args[1])
