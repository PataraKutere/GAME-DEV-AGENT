import json,shutil,tempfile,unittest
from pathlib import Path
from unittest.mock import Mock
from agent.gameplay_contract import fingerprint,from_log,NAME,PREFIX
from agent.gameplay_repair import propose,evaluate_report,finalize,validate_receipt,REPAIR_NAME
from agent.orchestrator import git
from agent.providers import QuotaDeferred
from agent.provenance import write_receipt,verify_receipt

class GameplayRepairTests(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup);self.tmp=Path(d.name)
        self.root=self.tmp/"game";self.root.mkdir();(self.root/"src").mkdir()
        self.file=self.root/"src/main.gd";self.file.write_text("extends Node3D\nvar score=0\nvar motion=0\n")
        for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(self.root,*args)
        self.base=git(self.root,"rev-parse","HEAD").strip()
        self.baseline=self.tmp/"baseline";shutil.copytree(self.root,self.baseline,ignore=shutil.ignore_patterns(".git"))
        c=lambda name,prop:{"name":name,"node":".","property":prop,"steps":[{"action":"ui_right","frames":10}],"expect":"increase","value":None}
        self.contract={"schema":1,"candidate_sha256":fingerprint(self.baseline),"state":"proposed","model_responses":[],"cases":[c("Score","score"),c("Movement","motion")]}
        self.write_obs(self.baseline,self.contract,[(0,0),(0,1)])
        self.patch=json.dumps([{"path":"src/main.gd","old":"motion=0","new":"motion=2"}])
        self.report=self.tmp/"repair.json";self.retest=self.tmp/"retest.json"
    def write_obs(self,root,contract,values):
        lines=[PREFIX+json.dumps({"index":i,"state":"observed","before":v[0],"after":v[1]}) for i,v in enumerate(values)]
        (root/NAME).write_text(json.dumps(from_log(contract,"\n".join(lines))))
    def make_candidate(self,values,changed_tests=False):
        p=Mock();p.ask.return_value=self.patch
        result=propose(p,self.root,self.baseline,"Preserve movement, fix scoring",self.retest,self.report)
        self.assertEqual(result["state"],"candidate_ready");self.assertEqual(p.ask.call_count,1)
        self.assertIn("failed_measured_expectations",p.ask.call_args.args[2])
        contract=json.loads(self.retest.read_text());self.assertEqual(contract["cases"],self.contract["cases"])
        cand=self.tmp/"candidate";shutil.copytree(self.root,cand,ignore=shutil.ignore_patterns(".git"))
        if changed_tests:contract["cases"][0]["name"]="Weakened test"
        self.write_obs(cand,contract,values)
        return cand
    def test_actual_measured_regression_must_improve_without_breaking_pass(self):
        cand=self.make_candidate([(0,1),(0,2)])
        self.assertTrue(evaluate_report(self.report,self.baseline,cand))
        r=json.loads(self.report.read_text());self.assertEqual(r["state"],"accepted");validate_receipt(r,cand)
    def test_old_pass_becoming_failure_rejects(self):
        cand=self.make_candidate([(0,1),(0,0)])
        self.assertFalse(evaluate_report(self.report,self.baseline,cand))
        validate_receipt(finalize(self.report,self.baseline,self.baseline),self.baseline)
    def test_changed_initial_state_rejects(self):
        cand=self.make_candidate([(2,3),(0,1)])
        self.assertFalse(evaluate_report(self.report,self.baseline,cand))
    def test_modified_contract_rejects_even_if_passed(self):
        cand=self.make_candidate([(0,1),(0,1)],True)
        self.assertFalse(evaluate_report(self.report,self.baseline,cand))
    def test_quota_leaves_baseline_and_no_fake_improvement(self):
        p=Mock();p.ask.side_effect=QuotaDeferred("free budget")
        r=propose(p,self.root,self.baseline,"Fix score",self.retest,self.report)
        self.assertEqual(r["state"],"not_available");self.assertEqual(git(self.root,"rev-parse","HEAD").strip(),self.base);p.ask.assert_called_once()
        self.assertFalse(self.retest.exists())
    def test_wrong_scope_rejected(self):
        p=Mock();p.ask.return_value=json.dumps([{"path":"project.godot","old":"original","new":"cheat"}])
        r=propose(p,self.root,self.baseline,"Fix score",self.retest,self.report)
        self.assertEqual(r["state"],"rejected");self.assertEqual(git(self.root,"rev-parse","HEAD").strip(),self.base)
    def test_no_failed_observation_does_not_call_model(self):
        self.write_obs(self.baseline,self.contract,[(0,1),(0,1)])
        p=Mock();r=propose(p,self.root,self.baseline,"Fix score",self.retest,self.report)
        self.assertEqual(r["state"],"not_needed");p.ask.assert_not_called()
    def test_retest_build_failure_keeps_exact_original(self):
        self.make_candidate([(0,1),(0,1)])
        self.assertFalse(evaluate_report(self.report,self.baseline))
        r=finalize(self.report,self.baseline,self.baseline)
        self.assertEqual(r["selected_evidence_sha256"],r["baseline_evidence_sha256"])
    def test_incomplete_receipt_keeps_original_never_accepts_candidate(self):
        cand=self.make_candidate([(0,1),(0,1)])
        with self.assertRaisesRegex(ValueError,"no valid acceptance"):finalize(self.report,self.baseline,cand)
        self.assertEqual(finalize(self.report,self.baseline,self.baseline)["state"],"rejected")
    def test_selected_evidence_and_receipt_are_hash_bound(self):
        cand=self.make_candidate([(0,1),(0,1)]);self.assertTrue(evaluate_report(self.report,self.baseline,cand))
        shutil.copyfile(self.report,cand/REPAIR_NAME);(cand/"game-arm64-debug.apk").write_bytes(b"fixture")
        receipt=write_receipt(cand,"godot");self.assertIn("gameplay_repair_sha256",receipt);verify_receipt(cand,"godot")
        bad=json.loads((cand/REPAIR_NAME).read_text());bad["full_gameplay_verified"]=True;(cand/REPAIR_NAME).write_text(json.dumps(bad))
        with self.assertRaisesRegex(ValueError,"repair receipt hash mismatch"):verify_receipt(cand,"godot")

if __name__=="__main__":unittest.main()
