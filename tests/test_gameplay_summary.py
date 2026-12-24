import json,tempfile,unittest
from pathlib import Path
from agent.gameplay_contract import NAME,PREFIX,fingerprint,from_log
from agent.gameplay_summary import summarize
from agent.provenance import write_receipt

class GameplaySummaryTests(unittest.TestCase):
 def setUp(self):
    t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup);self.root=Path(t.name)
    (self.root/"src").mkdir();(self.root/"src/main.gd").write_text("extends Node")
    (self.root/"game-arm64-debug.apk").write_bytes(b"fixture")
 def make(self,result="observed",before=0,after=1):
    c={"schema":1,"candidate_sha256":fingerprint(self.root),"cases":[{"name":"Crystal score","node":".","property":"score","steps":[{"action":"ui_right","frames":120}],"expect":"increase","value":None}],"state":"proposed","model_responses":[]}
    data=from_log(c,PREFIX+json.dumps({"index":0,"state":result,"before":before,"after":after}))
    (self.root/NAME).write_text(json.dumps(data));write_receipt(self.root,"godot");return data
 def test_actual_values_from_receipt_not_invented(self):
    self.make();s=summarize(self.root,2)
    self.assertEqual(s["run_attempt"],2);self.assertEqual(s["cases"],[{"name":"1. Crystal score","result":"passed","before":0,"after":1}])
    self.assertEqual(s["repair"],{"state":"not_attempted","baseline":None})
    self.assertEqual(s["scope"],"bounded_cases_only")
 def test_missing_or_failed_does_not_claim_pass(self):
    self.make("unsupported_action",None,None);self.assertEqual(summarize(self.root,1)["cases"][0]["result"],"unverified")
    self.make(after=0);self.assertEqual(summarize(self.root,1)["cases"][0]["result"],"failed")
 def test_tampered_report_cannot_generate_summary(self):
    data=self.make();data["results"][0]["after"]=2;(self.root/NAME).write_text(json.dumps(data))
    with self.assertRaises(ValueError):summarize(self.root,1)
 def test_legacy_receipt_no_mechanics_report(self):
    write_receipt(self.root,"godot");self.assertIsNone(summarize(self.root,1))
 def test_attempt_required(self):
    self.make()
    for n in (0,-1,True,10001):
        with self.assertRaises(ValueError):summarize(self.root,n)
if __name__=="__main__":unittest.main()
