import json,tempfile,unittest
from pathlib import Path
from unittest.mock import Mock
from agent.orchestrator import git
from agent.reviewer import review_candidate,validate_report,validate_gaps
from agent.providers import QuotaDeferred
from agent.provenance import write_receipt,verify_receipt

class ReviewerTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)/"game";self.root.mkdir();(self.root/"src").mkdir()
        (self.root/"src/main.gd").write_text("extends Node3D\nfunc _ready():\n    pass\n")
        for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(self.root,*args)
        self.report=self.root.parent/"game-report.json";self.report.write_text(json.dumps([{"status":"static_pass","task":{"title":"Start","acceptance":"Start menu","files":["src/main.gd"]}}]))
    def test_single_read_only_review_with_original_mission(self):
        p=Mock();p.ask.return_value=json.dumps({"gaps":[{"severity":"important","path":"src/main.gd","finding":"Visible ready function does not create a menu"}]})
        before=git(self.root,"rev-parse","HEAD")
        result=review_candidate(p,self.root,"Build a menu","godot",self.report)
        self.assertEqual(result["state"],"reviewed");self.assertFalse(result["full_mission_verified"])
        self.assertEqual(p.ask.call_count,1);self.assertIn("Build a menu",p.ask.call_args.args[2])
        self.assertEqual(before,git(self.root,"rev-parse","HEAD"))
        self.assertEqual(git(self.root,"status","--porcelain").strip(),"")
    def test_unseen_path_and_runtime_approval_rejected(self):
        with self.assertRaises(ValueError):validate_gaps({"gaps":[{"severity":"blocking","path":"src/imaginary.gd","finding":"missing"}]},{"src/main.gd"})
        p=Mock();p.ask.return_value='{"gaps":[],"approved":true}'
        result=review_candidate(p,self.root,"Build a menu","godot",self.report)
        self.assertEqual(result["state"],"not_completed")
    def test_free_budget_does_not_fabricate_or_retry_review(self):
        p=Mock();p.ask.side_effect=QuotaDeferred("budget")
        result=review_candidate(p,self.root,"Build a menu","godot",self.report)
        self.assertEqual(result["state"],"not_completed");self.assertEqual(result["gaps"],[]);self.assertEqual(p.ask.call_count,1)
    def test_review_provenance_is_hash_bound_to_candidate(self):
        p=Mock();p.ask.return_value='{"gaps":[]}'
        data=review_candidate(p,self.root,"Build a menu","godot",self.report)
        (self.root/"agent-review.json").write_text(json.dumps(data))
        (self.root/"game-arm64-debug.apk").write_bytes(b"fixture")
        receipt=write_receipt(self.root,"godot");self.assertIn("advisory_review_sha256",receipt)
        self.assertFalse(verify_receipt(self.root,"godot")["full_mission_verified"])
        data["full_mission_verified"]=True
        (self.root/"agent-review.json").write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError,"Advisory review hash mismatch"):verify_receipt(self.root,"godot")
