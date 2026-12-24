import json,tempfile,unittest
from pathlib import Path
from unittest.mock import Mock,patch
from agent.compact_edits import prepare,resolve_ranges,SCHEMA,range_schema,anchor_options,anchor_schema,resolve_anchors,anchor_prompt
from agent.orchestrator import develop,git
from agent.providers import QuotaDeferred

TASK={"title":"Score update","acceptance":"Double points","files":["src/main.gd"]}
SOURCE="extends Node\nvar score=0\nfunc add_point():\n\tscore+=1\n"
class CompactTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)/"game";(self.root/"src").mkdir(parents=True)
        self.path=self.root/"src/main.gd";self.path.write_text(SOURCE)
        (self.root/"src/other.gd").write_text("extends Node\n")
        for a in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(self.root,*a)
        self.report=self.root.parent/"game-report.json"
    def test_truncated_response_uses_compact_numbered_retry_without_old_text(self):
        p=Mock();p.ask.side_effect=[RuntimeError("Model response truncated or context too large; split task"),json.dumps({"edits":[{"start":4,"end":4,"new":"\tscore+=2"}]})]
        with patch("agent.orchestrator.plan",return_value=[TASK]):
            self.assertTrue(develop(p,self.root,"Double score without changing other gameplay","godot",self.report))
        self.assertEqual(self.path.read_text(),SOURCE.replace("score+=1","score+=2"))
        self.assertEqual((self.root/"src/other.gd").read_text(),"extends Node\n")
        self.assertEqual(p.ask.call_count,2)
        self.assertEqual(p.ask.call_args.kwargs["schema"],SCHEMA)
        prompt=json.loads(p.ask.call_args.args[2])
        self.assertEqual(prompt["allowed_edit_paths"],["src/main.gd"])
        self.assertIn("4|\tscore+=1",prompt["numbered_source"][0])
        self.assertEqual(json.loads(self.report.read_text())[0]["edit_mode"],"compact_ranges")
    def test_failed_checkpoint_resume_starts_compact_without_replanning(self):
        p=Mock();p.ask.side_effect=QuotaDeferred("fixture")
        with patch("agent.orchestrator.plan",return_value=[TASK]):
            self.assertFalse(develop(p,self.root,"Double score","godot",self.report))
        p.ask.side_effect=None;p.ask.return_value=json.dumps({"edits":[{"start":4,"end":4,"new":"\tscore+=2"}]})
        with patch.dict("os.environ",{"RESUME_MODE":"resume_failed"}),patch("agent.orchestrator.plan") as planner:
            self.assertTrue(develop(p,self.root,"Double score","godot",self.report,True));planner.assert_not_called()
        self.assertEqual(self.path.read_text(),SOURCE.replace("score+=1","score+=2"))
    def test_compact_quota_resume_keeps_mode_and_original_tree(self):
        p=Mock();p.ask.side_effect=[RuntimeError("Model response truncated"),QuotaDeferred("fixture","local_cpu_budget")]
        with patch("agent.orchestrator.plan",return_value=[TASK]):
            self.assertFalse(develop(p,self.root,"Double score","godot",self.report))
        checkpoint=json.loads(self.report.with_suffix(".pending.json").read_text())
        self.assertTrue(checkpoint["compact_first"])
        self.assertEqual(checkpoint["tasks"],[TASK])
        self.assertEqual(self.path.read_text(),SOURCE)
        p.ask.side_effect=None;p.ask.return_value=json.dumps({"edits":[{"start":4,"end":4,"new":"\tscore+=2"}]})
        with patch.dict("os.environ",{"RESUME_MODE":"resume_tasks"}),patch("agent.orchestrator.plan") as planner:
            self.assertTrue(develop(p,self.root,"Double score","godot",self.report,True));planner.assert_not_called()
        self.assertEqual(self.path.read_text(),SOURCE.replace("score+=1","score+=2"))
        self.assertEqual(p.ask.call_args.kwargs["schema"],SCHEMA)
    def test_single_line_indent_bound_to_observed_old_line(self):
        p=prepare(self.root,TASK,"Double score","")
        # Reproduce the actual 1.5B output that omitted a GDScript tab.
        edits=resolve_ranges({"edits":[{"start":4,"end":4,"new":"score+=2"}]},p)
        self.assertEqual(edits[0]["new"],"\tscore+=2\n")
        with self.assertRaisesRegex(ValueError,"indentation"):
            resolve_ranges({"edits":[{"start":4,"end":4,"new":"    score+=2"}]},p)
    def test_invalid_ranges_do_not_grant_paths_or_unseen_text(self):
        p=prepare(self.root,TASK,"Double score","")
        good={"start":4,"end":4,"new":"\tscore+=2"}
        self.assertEqual(resolve_ranges({"edits":[good]},p),[{"path":"src/main.gd","old":"\tscore+=1\n","new":"\tscore+=2\n"}])
        for items in [[{**good,"path":"src/other.gd"}],[{**good,"end":99}],[{**good,"start":True}],[good,good],[{**good,"new":""}],[{**good,"new":"x"*2001}]]:
            with self.assertRaises(ValueError):resolve_ranges({"edits":items},p)
        # Reject even a range whose individual lines are visible in different windows.
        p["bounds"]=[(1,2),(3,4)]
        with self.assertRaisesRegex(ValueError,"visible"):resolve_ranges({"edits":[{"start":2,"end":3,"new":"var score=1"}]},p)

    def test_number_grammar_and_anchors_never_expand_visible_scope(self):
        p=prepare(self.root,TASK,"Double score","")
        self.assertEqual(range_schema(p)["properties"]["edits"]["items"]["properties"]["start"]["enum"],[1,2,3,4])
        self.assertNotIn("enum",SCHEMA["properties"]["edits"]["items"]["properties"]["start"])
        options=anchor_options(p)
        self.assertIn("L4",options)
        self.assertIn("F3",options)
        self.assertEqual(anchor_schema(options)["properties"]["edits"]["items"]["properties"]["anchor"]["enum"],list(options))
        self.assertEqual(resolve_anchors({"edits":[{"anchor":"L4","new":"score+=2"}]},p,options)[0]["new"],"\tscore+=2\n")
        for ids in (["L99"],["L4","F3"],["L4","L4"]):
            with self.assertRaises(ValueError):
                resolve_anchors({"edits":[{"anchor":i,"new":"score+=2"} for i in ids]},p,options)
        with self.assertRaisesRegex(ValueError,"requested 4-9"):
            resolve_ranges({"edits":[{"start":4,"end":9,"new":"score+=2"}]},p)
