import json,tempfile,unittest
from pathlib import Path
from unittest.mock import Mock
from agent.gameplay_contract import cases,fingerprint,proposal,read_contract,from_log,validate_evidence,unavailable,NAME,PREFIX
from agent.providers import QuotaDeferred
from agent.provenance import write_receipt,verify_receipt

class ContractTests(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup)
        self.root=Path(d.name)/"game";self.root.mkdir();(self.root/"src").mkdir()
        (self.root/"src/main.gd").write_text("extends Node3D\nvar score=0\n")
        self.path=Path(d.name)/"contract.json"
        self.case={"name":"Score changes","node":".","property":"score","steps":[{"action":"ui_right","frames":120}],"expect":"increase","value":None}
    def contract(self, cases_=None):
        return {"schema":1,"candidate_sha256":fingerprint(self.root),"state":"proposed","model_responses":[],"cases":[self.case] if cases_ is None else cases_}
    def line(self,state="observed",before=0,after=1,index=0):
        return PREFIX+json.dumps({"index":index,"state":state,"before":before,"after":after})
    def test_verified_transition_not_claimed_from_equal_values(self):
        d=from_log(self.contract(),self.line())
        self.assertEqual(d["results"][0]["result"],"passed")
        self.assertFalse(d["full_gameplay_verified"])
        self.assertEqual(from_log(self.contract(),self.line(after=0))["results"][0]["result"],"failed")
    def test_unsupported_action_and_missing_property_not_passed(self):
        for st in ("unsupported_action","missing_node_or_property","probe_incomplete","engine_error"):
            d=from_log(self.contract(),self.line(st,None,None))
            self.assertEqual(d["results"][0]["result"],"unverified")
    def test_victory_requires_actual_transition(self):
        self.case.update(expect="changed_contains",value="Victory",property="text")
        self.assertEqual(from_log(self.contract(),self.line(before="Playing",after="Victory"))["results"][0]["result"],"passed")
        self.assertEqual(from_log(self.contract(),self.line(before="Victory",after="Victory"))["results"][0]["result"],"failed")
    def test_changed_to_strict_types(self):
        self.case.update(expect="changed_to",value=True,property="won")
        self.assertEqual(from_log(self.contract(),self.line(before=False,after=True))["results"][0]["result"],"passed")
        self.assertEqual(from_log(self.contract(),self.line(before=0,after=1))["results"][0]["result"],"failed")
    def test_forbids_code_arbitrary_paths_properties_and_excess_frames(self):
        for key,value in (("node","/root/Auth"),("node","../Other"),("property","script"),("property","_private"),("steps",[{"action":"ui_right","frames":481}]),("steps",[{"action":"ui_right","frames":300},{"action":"ui_left","frames":300}]),("steps",[{"action":"OS.execute()","frames":1}]),("expect","call_method")):
            with self.subTest(key=key,value=value),self.assertRaises(ValueError):cases([{**self.case,key:value}])
    def test_source_change_invalidates_contract_but_packaging_identity_does_not(self):
        self.path.write_text(json.dumps(self.contract()))
        (self.root/"export_presets.cfg").write_text("different package")
        read_contract(self.path,self.root)
        (self.root/"src/main.gd").write_text("extends Node3D\nvar score=1\n")
        with self.assertRaisesRegex(ValueError,"Stale"):read_contract(self.path,self.root)
    def test_one_free_proposal_never_modifies_source(self):
        p=Mock();p.ask.return_value=json.dumps([self.case])
        before=fingerprint(self.root)
        data=proposal(p,self.root,"Collect a crystal",self.path)
        self.assertEqual(data["state"],"proposed");self.assertEqual(before,fingerprint(self.root));self.assertEqual(p.ask.call_count,1)
        self.assertIn("Collect a crystal",p.ask.call_args.args[2])
        self.assertEqual(read_contract(self.path,self.root)["cases"],[self.case])
    def test_quota_failure_is_explicit_no_observation(self):
        p=Mock();p.ask.side_effect=QuotaDeferred("fixture")
        data=proposal(p,self.root,"Collect a crystal",self.path)
        self.assertEqual(data["state"],"not_available");self.assertEqual(data["cases"],[]);self.assertEqual(p.ask.call_count,1)
        self.assertEqual(unavailable(self.root)["results"],[])
    def test_duplicate_missing_or_engine_error_rejected(self):
        for log in ("",self.line()+"\n"+self.line(),"SCRIPT ERROR: fixture\n"+self.line()):
            with self.assertRaises(ValueError):from_log(self.contract(),log)
    def test_forged_pass_and_changed_source_rejected_by_provenance(self):
        self.case.update(expect="decrease")
        (self.root/"game-arm64-debug.apk").write_bytes(b"fixture")
        evidence=from_log(self.contract(),self.line())
        self.assertEqual(evidence["results"][0]["result"],"failed")
        path=self.root/NAME;path.write_text(json.dumps(evidence))
        receipt=write_receipt(self.root,"godot")
        self.assertIn("gameplay_observation_sha256",receipt);verify_receipt(self.root,"godot")
        evidence["results"][0]["result"]="passed"
        with self.assertRaisesRegex(ValueError,"result mismatch"):validate_evidence(evidence,self.root)
        path.write_text(json.dumps(evidence))
        with self.assertRaisesRegex(ValueError,"hash mismatch"):verify_receipt(self.root,"godot")
    def test_evidence_does_not_assert_full_gameplay_even_if_all_pass(self):
        e=from_log(self.contract(),self.line());e["full_gameplay_verified"]=True
        with self.assertRaises(ValueError):validate_evidence(e,self.root)

if __name__=="__main__":unittest.main()
