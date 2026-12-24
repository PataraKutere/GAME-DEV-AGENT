import json,tempfile,unittest
from pathlib import Path
from unittest.mock import Mock,patch
from agent.pipeline_tasks import build_only
from agent.orchestrator import develop,git
from agent.providers import QuotaDeferred

APK={"title":"Build APK","acceptance":"ARM64 APK successfully built and ready for deployment.","files":["src/main.gd","src/systems.gd","src/zones.gd"]}
CODE={"title":"Implement score","acceptance":"Change points to two","files":["src/main.gd"]}
class PipelineTasksTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)/"game";(self.root/"src").mkdir(parents=True)
        self.path=self.root/"src/main.gd";self.path.write_text("extends Node\nvar score=0\n")
        for a in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(self.root,*a)
        self.report=self.root.parent/"report.json"
    def test_narrow_build_only_classification(self):
        self.assertTrue(build_only(APK,"godot"))
        self.assertFalse(build_only(APK,"canvas"))
        self.assertFalse(build_only({**APK,"acceptance":"ARM64 APK successfully built and ready for deployment. Add new inventory."},"godot"))
        self.assertFalse(build_only({**APK,"title":"Implement game and build APK"},"godot"))
    def test_actual_code_then_export_delegation_does_not_call_coder_or_claim_apk(self):
        provider=Mock();provider.ask.return_value=json.dumps([{"old":"score=0","new":"score=2"}])
        with patch("agent.orchestrator.plan",return_value=[CODE,APK]):
            self.assertTrue(develop(provider,self.root,"Develop score and build APK","godot",self.report))
        self.assertEqual(provider.ask.call_count,1)
        rows=json.loads(self.report.read_text())
        self.assertEqual([r["status"] for r in rows],["static_pass","pipeline_pending"])
        self.assertIn("no APK built",rows[-1]["verification"])
        self.assertEqual(git(self.root,"rev-list","--count","HEAD").strip(),"2")
        self.assertIn("score=2",self.path.read_text())
    def test_build_only_does_not_pass_generation(self):
        provider=Mock()
        with patch("agent.orchestrator.plan",return_value=[APK]):
            self.assertFalse(develop(provider,self.root,"New game","godot",self.report))
        provider.ask.assert_not_called()
        self.assertEqual(json.loads(self.report.read_text())[-1]["status"],"failed")
    def test_deferred_after_packaging_marker_resumes_exact_source(self):
        provider=Mock();provider.ask.side_effect=QuotaDeferred("fixture")
        with patch("agent.orchestrator.plan",return_value=[APK,CODE]):
            self.assertFalse(develop(provider,self.root,"New game","godot",self.report))
        pending=json.loads(self.report.with_suffix(".pending.json").read_text())
        self.assertEqual(pending["completed"][0]["status"],"pipeline_pending")
        self.assertEqual(pending["tasks"],[CODE])
        provider.ask.side_effect=None;provider.ask.return_value=json.dumps([{"old":"score=0","new":"score=2"}])
        with patch("agent.orchestrator.plan") as planner:
            self.assertTrue(develop(provider,self.root,"New game","godot",self.report,True))
            planner.assert_not_called()
