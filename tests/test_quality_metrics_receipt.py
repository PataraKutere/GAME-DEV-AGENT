from importlib.util import spec_from_file_location,module_from_spec
from pathlib import Path
import unittest

spec=spec_from_file_location("quality_metrics_receipt", Path(__file__).resolve().parents[1]/"scripts/quality-metrics-receipt.py")
module=module_from_spec(spec);spec.loader.exec_module(module)

class QualityReceiptTests(unittest.TestCase):
    def env(self, **kwargs):
        return dict(JOB_ID="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",GITHUB_RUN_ID="123",GITHUB_RUN_ATTEMPT="1",ENGINE="godot",QUOTA_DEFERRED="false",RESUME_MODE="",GENERATE="success",VERIFY="success",GREEN_GATE="success",QUALITY_BUILDS="1",QUALITY_REPAIRS="0",QUALITY_EARLY_STOP="0") | kwargs
    def test_valid_and_early(self):
        self.assertEqual(module.receipt(self.env())["repairs"],0)
        r=module.receipt(self.env(VERIFY="failure",GREEN_GATE="skipped",QUALITY_EARLY_STOP="1"))
        self.assertTrue(r["early_stop"])
        self.assertEqual(module.receipt(self.env(QUALITY_BUILDS="3",QUALITY_REPAIRS="2"))["repairs"],2)
    def test_generation_failed_without_build(self):
        r=module.receipt(self.env(GENERATE="failure",VERIFY="skipped",GREEN_GATE="skipped",QUALITY_BUILDS="",QUALITY_REPAIRS="",QUALITY_EARLY_STOP=""))
        self.assertEqual(r["build_attempts"],0)
        self.assertEqual(r["repairs"],0)
        self.assertFalse(r["early_stop"])
    def test_missing_and_bad(self):
        for kwargs in [{"QUALITY_BUILDS":""},{"QUALITY_BUILDS":"0"},{"QUALITY_BUILDS":"3","QUALITY_REPAIRS":"0"},{"QUOTA_DEFERRED":"true"},{"RESUME_MODE":"rebuild"},{"VERIFY":"cancelled"},{"QUALITY_EARLY_STOP":"1"},{"JOB_ID":"51541173-2920-4000-8000-000000000006"}]:
            self.assertIsNone(module.receipt(self.env(**kwargs)),kwargs)

if __name__=="__main__":unittest.main()
