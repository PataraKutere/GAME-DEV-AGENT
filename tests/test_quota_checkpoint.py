import json,subprocess,tempfile,unittest
from pathlib import Path
from unittest.mock import Mock,patch
from agent.quota_checkpoint import mission,restore,deferred
from agent.orchestrator import develop
from agent.providers import QuotaDeferred
class QuotaCheckpointTests(unittest.TestCase):
    def setUp(self):
        self.d=tempfile.TemporaryDirectory();self.addCleanup(self.d.cleanup)
        self.root=Path(self.d.name)/"game";self.root.mkdir();(self.root/"src").mkdir()
        (self.root/"src/main.gd").write_text("extends Node3D\n")
        for args in [["init","-q"],["config","user.name","fixture"],["config","user.email","fixture@localhost"],["add","."],["commit","-qm","base"]]:
            subprocess.run(["git","-C",str(self.root),*args],check=True)
        self.report=self.root.parent/"game-report.json"
    def test_planner_deferred_exact_mission(self):
        mission(self.root,"godot","user idea","user idea plus diagnostics")
        p=Mock()
        with patch("agent.orchestrator.plan",side_effect=QuotaDeferred("zero")):
            self.assertFalse(develop(p,self.root,"user idea plus diagnostics","godot",self.report))
        self.assertTrue(deferred(self.report))
        p.ask.assert_not_called()
        self.assertEqual(restore(self.root,"godot","user idea"),"user idea plus diagnostics")
        with self.assertRaisesRegex(ValueError,"mission"):
            restore(self.root,"godot","changed")
    def test_pending_checkpoint_resumes_without_planning(self):
        effective="exact source instruction"
        mission(self.root,"godot","user idea",effective)
        provider=Mock();provider.ask.side_effect=QuotaDeferred("zero")
        task={"title":"Change","acceptance":"exact","files":["src/main.gd"]}
        with patch("agent.orchestrator.plan",return_value=[task]):
            self.assertFalse(develop(provider,self.root,effective,"godot",self.report))
        self.assertTrue(deferred(self.report));self.assertEqual(restore(self.root,"godot","user idea"),effective)
        provider.ask.side_effect=None
        provider.ask.return_value=json.dumps([{"path":"src/main.gd","old":"extends Node3D","new":"extends Node3D\n# updated"}])
        with patch("agent.orchestrator.plan") as planner,patch("agent.orchestrator.verify",return_value=(True,"static pass")):
            self.assertTrue(develop(provider,self.root,effective,"godot",self.report,True))
            planner.assert_not_called()
        self.assertIn("# updated",(self.root/"src/main.gd").read_text())
        self.assertFalse(deferred(self.report))
    def test_marker_rejects_unstructured_or_stale_status(self):
        for text in ["quota",json.dumps([{"status":"deferred"},{"status":"failed"}]),json.dumps({"status":"deferred"})]:
            self.report.write_text(text);self.assertFalse(deferred(self.report))
if __name__=="__main__": unittest.main()
