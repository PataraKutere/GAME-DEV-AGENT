import json,tempfile,unittest
from pathlib import Path
from unittest.mock import Mock,patch
from agent.dependency_order import prerequisite_move
from agent.orchestrator import develop,git
from agent.providers import QuotaDeferred
from agent.quota_checkpoint import mission,restore

def task(title,files):return {"title":title,"acceptance":title,"files":files}
MAIN=task("Link zone",["src/main.gd"])
ZONE=task("Create zone",["src/zone.gd"])
OTHER=task("Score change",["src/score.gd"])
ISSUE={("src/main.gd","res://src/zone.gd")}

class DependencyOrderTests(unittest.TestCase):
    def test_only_exact_already_planned_prerequisite(self):
        entries=[(OTHER,0),(ZONE,0)]
        indices,key=prerequisite_move(MAIN,entries,ISSUE,[])
        self.assertEqual(indices,[1])
        self.assertIsNone(prerequisite_move(MAIN,entries,ISSUE,[key]))
        self.assertIsNone(prerequisite_move(MAIN,[(OTHER,0)],ISSUE,[]))
        self.assertIsNone(prerequisite_move(MAIN,[(ZONE,0),(ZONE,1)],ISSUE,[]))
        self.assertIsNone(prerequisite_move(MAIN,[(task("too broad",["src/zone.gd","src/main.gd"]),0)],ISSUE,[]))
        self.assertIsNone(prerequisite_move(MAIN,entries,{("src/other.gd","res://src/zone.gd")},[]))
        self.assertIsNone(prerequisite_move(MAIN,entries,{("src/main.gd","res://../src/zone.gd")},[]))
        self.assertIsNone(prerequisite_move(MAIN,entries,ISSUE|{("src/main.gd","res://src/unplanned.gd")},[]))
        self.assertIsNone(prerequisite_move(MAIN,entries,ISSUE,["a","b","c","d"]))

    def test_checkpoint_resume_preserves_actual_order_and_rejected_edit_never_committed(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)/"game";root.mkdir();(root/"src").mkdir()
            source=root/"src/main.gd";source.write_text("extends Node\n")
            for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(root,*args)
            base=git(root,"rev-parse","HEAD").strip()
            idea="Link authored game resource";mission(root,"godot",idea,idea)
            report=root.parent/"game-report.json"
            link=json.dumps([{"old":"extends Node","new":'extends Node\nconst ZONE = preload("res://src/zone.gd")'}])
            zone=json.dumps([{"old":"","new":"extends Node\n"}])
            provider=Mock();provider.ask.side_effect=[link,QuotaDeferred("fixture budget")]
            with patch("agent.orchestrator.plan",return_value=[MAIN,ZONE]):
                self.assertFalse(develop(provider,root,idea,"godot",report))
            self.assertEqual(git(root,"rev-parse","HEAD").strip(),base)
            self.assertEqual(source.read_text(),"extends Node\n")
            self.assertFalse((root/"src/zone.gd").exists())
            saved=json.loads(report.with_suffix(".pending.json").read_text())
            self.assertEqual(saved["tasks"],[ZONE,MAIN])
            self.assertEqual(len(saved["dependency_moves"]),1)
            self.assertEqual(restore(root,"godot",idea),idea)
            provider.ask.side_effect=[zone,link]
            with patch("agent.orchestrator.plan") as planner:
                self.assertTrue(develop(provider,root,idea,"godot",report,True))
                planner.assert_not_called()
            self.assertIn("preload",source.read_text())
            self.assertEqual((root/"src/zone.gd").read_text(),"extends Node\n")
            results=json.loads(report.read_text())
            self.assertEqual([r["task"]["title"] for r in results],["Create zone","Link zone"])
            self.assertEqual(git(root,"rev-list","--count","HEAD").strip(),"3")
            self.assertFalse(report.with_suffix(".pending.json").exists())
