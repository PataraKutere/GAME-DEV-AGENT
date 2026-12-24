import json,tempfile,unittest
from pathlib import Path
from unittest.mock import Mock
from agent.review_repair import apply_review_correction
from agent.providers import QuotaDeferred
from agent.orchestrator import git

class ReviewRepairTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup);self.root=Path(tmp.name)/"game";self.root.mkdir();(self.root/"src").mkdir()
        self.file=self.root/"src/score.gd";self.file.write_text("extends Node\nvar score: int = 0\nfunc add_point():\n    score += 1\n")
        for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(self.root,*args)
        self.review={"schema":1,"kind":"advisory_model_review","state":"reviewed","candidate_tree":git(self.root,"rev-parse","HEAD^{tree}").strip(),"visible_files":["src/score.gd"],"gaps":[{"severity":"blocking","path":"src/score.gd","finding":"Adds 1 not 2"}],"full_mission_verified":False,"runtime_verified":False,"model_responses":[]}
        self.path=self.root.parent/"agent-review.json"
    def call(self,p):return apply_review_correction(p,self.root,"Award 2 points","godot",self.review,self.path)
    def test_exact_scoped_correction_commits_real_change(self):
        p=Mock();p.ask.return_value=json.dumps([{"path":"src/score.gd","old":"score += 1","new":"score += 2"}])
        r=self.call(p);self.assertEqual(r["state"],"static_pass");self.assertTrue(r["static_verified"]);self.assertIn("score += 2",self.file.read_text());self.assertEqual(p.ask.call_count,1)
        self.assertEqual(r["finding_verification"],"not_independently_verified");self.assertFalse(self.review["full_mission_verified"])
        self.assertNotEqual(self.review["candidate_tree"],r["candidate_tree_after"])
    def test_scope_escape_and_static_missing_resource_rollback(self):
        p=Mock();p.ask.return_value=json.dumps([{"path":"src/other.gd","old":"x","new":"y"}])
        self.assertEqual(self.call(p)["state"],"failed");self.assertIn("score += 1",self.file.read_text())
        p=Mock();p.ask.return_value=json.dumps([{"path":"src/score.gd","old":"score += 1","new":'score += 2\n    var scene = preload("res://missing.tscn")'}])
        self.assertEqual(self.call(p)["state"],"failed");self.assertIn("score += 1",self.file.read_text());self.assertNotIn("missing.tscn",self.file.read_text())
    def test_quota_does_not_change_source_or_mark_success(self):
        p=Mock();p.ask.side_effect=QuotaDeferred("budget")
        r=self.call(p);self.assertEqual(r["state"],"not_completed");self.assertFalse(r["static_verified"]);self.assertIn("score += 1",self.file.read_text())
    def test_stale_review_does_not_call_model(self):
        self.file.write_text(self.file.read_text()+"# another change\n");git(self.root,"add",".");git(self.root,"commit","-qm","another")
        p=Mock();r=self.call(p);self.assertEqual(r["state"],"not_completed");p.ask.assert_not_called()
