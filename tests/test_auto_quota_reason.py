import json,subprocess,tempfile,unittest
from pathlib import Path
from agent.providers import ModelRouter,QuotaDeferred
from unittest.mock import Mock
class Reasons(unittest.TestCase):
    def test_router_work_cap_is_checkpoint_deferral_not_generic_failure(self):
        router=ModelRouter.__new__(ModelRouter);p=Mock();p.name="fixture";router.providers=[p];router.calls=25
        with self.assertRaises(QuotaDeferred) as e:router.ask("plan","s","p")
        self.assertEqual(e.exception.reason,"free_model_budget")
        p.ask.assert_not_called()
    def test_local_cpu_budget_is_typed(self):
        router=ModelRouter.__new__(ModelRouter);p=Mock();p.name="local_cpu";p.ask.side_effect=RuntimeError("Local CPU call budget exhausted");router.providers=[p];router.calls=0
        with self.assertRaises(QuotaDeferred) as e:router.ask("plan","s","p")
        self.assertEqual(e.exception.reason,"local_cpu_budget")
    def test_remote_truncation_does_not_mask_actual_local_budget_exhaustion(self):
        router=ModelRouter.__new__(ModelRouter)
        remote=Mock();remote.name="fixture";remote.ask.side_effect=ValueError("Truncated model response")
        local=Mock();local.name="local_cpu";local.ask.side_effect=RuntimeError("Local CPU time budget exhausted")
        router.providers=[remote,local];router.calls=0
        with self.assertRaises(QuotaDeferred) as e:router.ask("code","s","p")
        self.assertEqual(e.exception.reason,"local_cpu_budget")
    def test_structured_checkpoint_not_raw_error_controls_reason(self):
        with tempfile.TemporaryDirectory() as t:
            report=Path(t)/"report.json";out=Path(t)/"output"
            report.write_text(json.dumps([{"status":"deferred","error":"Local CPU work budget exhausted","quota_reason":"local_cpu_budget"}]))
            subprocess.run(["python","-m","agent.quota_checkpoint",str(report),"--output",str(out)],check=True,capture_output=True)
            self.assertIn("quota_reason=local_cpu_budget",out.read_text())
            report.write_text(json.dumps([{"status":"deferred","error":"Local CPU work budget exhausted"}]))
            out.unlink()
            subprocess.run(["python","-m","agent.quota_checkpoint",str(report),"--output",str(out)],check=True,capture_output=True)
            self.assertIn("quota_reason=unknown",out.read_text())
if __name__=="__main__":unittest.main()
