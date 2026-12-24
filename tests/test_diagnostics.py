import tempfile
import unittest
from pathlib import Path
from agent.diagnostics import build_feedback

class DiagnosticsTests(unittest.TestCase):
    def test_filters_and_bounds(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"log"
            p.write_text("ordinary output\n"+"Parse Error: "+"x"*900+"\n")
            result=build_feedback(p)
            self.assertTrue(result.startswith("Parse Error:"))
            self.assertLessEqual(len(result),500)
            self.assertNotIn("ordinary output",result)

class FirstErrorTests(unittest.TestCase):
    def test_first_error_not_last_or_injected(self):
        from agent.diagnostics import first_build_error
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"build.log"
            p.write_text("starting\nSCRIPT ERROR: Parse Error: bad indentation\nat: GDScript::reload (res://src/main.gd:9)\nERROR: later problem\n")
            self.assertEqual(first_build_error(p),"SCRIPT ERROR: Parse Error: bad indentation\nat: GDScript::reload (res://src/main.gd:9)")

class PersistentErrorTests(unittest.TestCase):
    def test_known_first_error_shortcircuits_and_does_not_replace_receipt(self):
        import json
        from agent.diagnostics import capture_first,error_signature,template_version
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"build.log";receipt=Path(d)/"error-memory-receipt.json"
            p.write_text("GDA_TRUSTED_STAGE=syntax\nSCRIPT ERROR: Parse Error: Expected indented block after function declaration.\n at: GDScript::reload (res://src/main.gd:9)\nERROR: later issue with token=private-value\n")
            first=error_signature(p)
            p.write_text("GDA_TRUSTED_STAGE=syntax\nSCRIPT ERROR: Parse Error: Expected indented block after function declaration.\n at: GDScript::reload (res://src/main.gd:31)\nERROR: another later error\n")
            self.assertEqual(first,error_signature(p))
            env={"JOB_ID":"11111111-2222-4333-8444-555555555555","GITHUB_RUN_ID":"123456","GITHUB_RUN_ATTEMPT":"1"}
            import time
            known=json.dumps({"schema":2,"template_version":template_version(),"scope":"a"*64,"entries":[{"fingerprint":first["fingerprint"],"expires_at":int(time.time()*1000)+60000}]})
            self.assertTrue(capture_first(p,receipt,"build",known,env))
            b=json.loads(receipt.read_text());self.assertTrue(b["repeat"]);self.assertEqual(b["error_kind"],"gdscript_parse");self.assertEqual(b["stopped_step"],"syntax")
            self.assertNotIn("src/main.gd",receipt.read_text());self.assertNotIn("private-value",receipt.read_text())
            p.write_text("ERROR: unrelated signature mismatch\n");self.assertTrue(capture_first(p,receipt,"build",known,env));self.assertEqual(json.loads(receipt.read_text()),b)
    def test_no_concrete_error_does_not_invent_fingerprint(self):
        from agent.diagnostics import error_signature
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"build.log";p.write_text("ordinary output\n")
            self.assertIsNone(error_signature(p))

    def test_network_quota_timeout_never_early_stop_and_old_array_ignored(self):
        import json,time
        from agent.diagnostics import capture_first,error_signature,template_version
        env={"JOB_ID":"11111111-2222-4333-8444-555555555555","GITHUB_RUN_ID":"123456","GITHUB_RUN_ATTEMPT":"1"}
        cases=[("ERROR: Failed downloading resource: network unavailable","network"),("ERROR: export quota exceeded","quota"),("ERROR: export timed out","timeout"),("ERROR: Parse Error: bad indentation","gdscript_parse")]
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"build.log"
            for idx,(line,kind) in enumerate(cases):
                p.write_text(line+"\n");info=error_signature(p);self.assertEqual(info["error_kind"],kind)
                known={"schema":2,"template_version":template_version(),"scope":"a"*64,"entries":[{"fingerprint":info["fingerprint"],"expires_at":int(time.time()*1000)+60000}]}
                if kind=="gdscript_parse":
                    known["entries"][0]["expires_at"]=0
                receipt=Path(d)/str(idx)
                self.assertFalse(capture_first(p,receipt,"build",json.dumps(known),env))
                self.assertEqual(json.loads(receipt.read_text())["schema"],2)
                receipt=Path(d)/("legacy"+str(idx));self.assertFalse(capture_first(p,receipt,"build",json.dumps([info["fingerprint"]]),env))
                self.assertEqual(json.loads(receipt.read_text())["schema"],1)
