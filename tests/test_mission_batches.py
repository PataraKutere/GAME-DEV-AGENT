import json,tempfile,unittest
from pathlib import Path
from unittest.mock import Mock,patch
from agent.mission_batches import batches,planning_scope
from agent.orchestrator import develop,git
from agent.quota_checkpoint import mission,restore,deferred
from agent.providers import QuotaDeferred

IDEA="Native Android only. Preserve existing controls.\n"+"".join(f"- Feature {i}\n  Detail {i}.\n" for i in range(1,9))+"No paid API."

class MissionBatchTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)/"game";self.root.mkdir();(self.root/"src").mkdir()
        self.source=self.root/"src/main.gd"
        self.source.write_text("extends Node3D\nvar first=0\nvar second=0\n")
        for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(self.root,*args)
        self.report=self.root.parent/"game-report.json"
        mission(self.root,"godot",IDEA,IDEA)
        self.first={"title":"First phase","acceptance":"First value becomes one","files":["src/main.gd"]}
        self.second={"title":"Second phase","acceptance":"Second value becomes two","files":["src/main.gd"]}
        self.edit1=json.dumps([{"path":"src/main.gd","old":"first=0","new":"first=1"}])
        self.edit2=json.dumps([{"path":"src/main.gd","old":"second=0","new":"second=2"}])

    def test_partition_preserves_every_character_and_order(self):
        parts=batches(IDEA)
        self.assertEqual(len(parts),2);self.assertEqual("".join(parts),IDEA)
        self.assertIn("Detail 4.",parts[0]);self.assertNotIn("Feature 5",parts[0])
        self.assertIn("No paid API.",parts[1])
        self.assertEqual(batches("Short request"),["Short request"])

    def test_planning_receives_full_constraints_and_current_batch(self):
        scope=planning_scope(IDEA,batches(IDEA),1,[{"status":"static_pass","task":self.first}])
        self.assertIn("Batch 2/2:",scope);self.assertIn("First phase",scope)
        self.assertIn("Native Android only",scope);self.assertIn("No paid API",scope)

    def test_real_commits_and_ordered_resume_when_next_planner_runs_out_of_quota(self):
        p=Mock();p.ask.return_value=self.edit1;progress=Mock()
        with patch("agent.orchestrator.plan",side_effect=[[self.first],QuotaDeferred("fixture budget")]) as planner:
            self.assertFalse(develop(p,self.root,IDEA,"godot",self.report,progress=progress))
            self.assertEqual(planner.call_count,2)
            self.assertIn("Batch 2/2:",planner.call_args.args[2])
        self.assertTrue(deferred(self.report));self.assertEqual(restore(self.root,"godot",IDEA),IDEA)
        first_commit=git(self.root,"rev-parse","HEAD").strip()
        self.assertIn("first=1",self.source.read_text());self.assertIn("second=0",self.source.read_text())
        saved=json.loads(self.report.with_suffix(".pending.json").read_text())
        self.assertEqual(saved["batch"],{"index":1,"total":2,"needs_plan":True})
        self.assertEqual(saved["completed"][0]["commit"],first_commit)
        p.ask.return_value=self.edit2
        with patch("agent.orchestrator.plan",return_value=[self.second]) as planner:
            self.assertTrue(develop(p,self.root,IDEA,"godot",self.report,True,progress))
            self.assertEqual(planner.call_count,1)
            self.assertIn("Batch 2/2:",planner.call_args.args[2])
        self.assertIn("first=1",self.source.read_text());self.assertIn("second=2",self.source.read_text())
        self.assertEqual(git(self.root,"rev-parse","HEAD^").strip(),first_commit)
        records=json.loads(self.report.read_text())
        self.assertEqual([r["batch"] for r in records],[1,2])
        self.assertEqual([r["status"] for r in records],["static_pass","static_pass"])
        self.assertFalse(self.report.with_suffix(".pending.json").exists())
        progress.emit.assert_any_call("generation_done",2,2,"Paket 2/2",0)

    def test_resume_mid_batch_does_not_replan_completed_work(self):
        p=Mock();p.ask.side_effect=[self.edit1,QuotaDeferred("fixture budget")]
        with patch("agent.orchestrator.plan",side_effect=[[self.first],[self.second]]):
            self.assertFalse(develop(p,self.root,IDEA,"godot",self.report))
        self.assertEqual(restore(self.root,"godot",IDEA),IDEA)
        p.ask.side_effect=None;p.ask.return_value=self.edit2
        with patch("agent.orchestrator.plan") as planner:
            self.assertTrue(develop(p,self.root,IDEA,"godot",self.report,True))
            planner.assert_not_called()
        self.assertIn("second=2",self.source.read_text())

    def test_tampered_batch_rejected(self):
        p=Mock();p.ask.side_effect=QuotaDeferred("fixture")
        with patch("agent.orchestrator.plan",return_value=[self.first]):
            self.assertFalse(develop(p,self.root,IDEA,"godot",self.report))
        checkpoint=self.report.with_suffix(".pending.json")
        data=json.loads(checkpoint.read_text());data["batch"]["index"]=99;checkpoint.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError,"batch checkpoint"):
            develop(p,self.root,IDEA,"godot",self.report,True)

if __name__=="__main__":unittest.main()
