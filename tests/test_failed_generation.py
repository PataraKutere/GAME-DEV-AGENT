import json,tempfile,unittest
from pathlib import Path
from agent.failed_generation import validate,require_generation_failure
from agent.orchestrator import git
from agent.quota_checkpoint import mission

def proof():
 return {"jobs":[{"name":"generate","conclusion":"failure","steps":[{"name":"Generate scoped patches","conclusion":"failure"},{"name":"Record quota deferred","conclusion":"failure"}]},{"name":"verify","conclusion":"skipped"}]}
class FailureRecoveryTests(unittest.TestCase):
 def setUp(self):
    temp=tempfile.TemporaryDirectory();self.addCleanup(temp.cleanup);self.root=Path(temp.name)/"out";self.root.mkdir();self.game=self.root/"game";self.game.mkdir();(self.game/"src").mkdir()
    self.src=self.game/"src/main.gd";self.src.write_text("extends Node3D\nvar score=0\n")
    for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(self.game,*args)
    self.idea="Original exact mission";mission(self.game,"godot",self.idea,self.idea)
    self.src.write_text("extends Node3D\nvar score=1\n");git(self.game,"add","src");git(self.game,"commit","-qm","accepted step")
    self.tree=git(self.game,"rev-parse","HEAD^{tree}").strip()
    self.task={"title":"Finish game logic","acceptance":"Implement score and controls","files":["src/main.gd"]}
    self.pending={"schema":2,"tree":self.tree,"engine":"godot","idea":self.idea,"tasks":[self.task],"depths":[0],"completed":[{"status":"static_pass","task":{"title":"Accepted source"}}],"split_budget":4}
    (self.root/"game-report.pending.json").write_text(json.dumps(self.pending));(self.root/"game-report.json").write_text(json.dumps([{"status":"static_pass"},{"status":"failed","task":self.task}]))
    import shutil;shutil.rmtree(self.game/".git")
 def test_exact_pending_git_tree_restored_without_new_game(self):
    self.assertTrue(validate(self.root,"godot",self.idea,proof()))
    self.assertEqual(git(self.game,"rev-parse","HEAD^{tree}").strip(),self.tree);self.assertIn("score=1",self.src.read_text())
 def test_rejects_tampered_source(self):
    self.src.write_text("extends Node3D\nvar score=999\n")
    with self.assertRaisesRegex(ValueError,"mismatch"):validate(self.root,"godot",self.idea,proof())
 def test_rejects_different_mission(self):
    with self.assertRaisesRegex(ValueError,"mission"):validate(self.root,"godot","Different game",proof())
 def test_rejects_pending_task_mismatch(self):
    self.pending["tasks"][0]["title"]="Other task";(self.root/"game-report.pending.json").write_text(json.dumps(self.pending))
    with self.assertRaisesRegex(ValueError,"exact failed task"):validate(self.root,"godot",self.idea,proof())
 def test_rejects_quota_and_non_generation_failure(self):
    p=proof();p["jobs"][0]["steps"][1]["conclusion"]="success"
    with self.assertRaisesRegex(ValueError,"Quota"):require_generation_failure(p)
    p=proof();p["jobs"][1]["conclusion"]="failure"
    with self.assertRaisesRegex(ValueError,"Not a generation"):require_generation_failure(p)

class CreatorInterruptedPlannerTests(unittest.TestCase):
 def setUp(self):
    from agent.creator3d import initialize,VERSION
    from agent.diff_scope_guard import capture
    from agent.mission_batches import batches
    import shutil
    temp=tempfile.TemporaryDirectory();self.addCleanup(temp.cleanup)
    self.root=Path(temp.name)/"out";self.root.mkdir();self.game=self.root/"game"
    initialize(self.game,VERSION)
    for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(self.game,*args)
    self.idea="Original 3D mission"
    exact=self.idea+"\n"+''.join(f"- feature {i}\n" for i in range(7))
    m=mission(self.game,"godot",self.idea,exact)
    self.pending={"schema":2,"tree":m["initial_tree"],"engine":"godot","idea":exact,"tasks":[],"depths":[],"completed":[],"split_budget":5,"batch":{"index":0,"total":len(batches(exact)),"needs_plan":True}}
    self.path=self.root/"game-report.pending.json";self.path.write_text(json.dumps(self.pending))
    (self.root/"scope-baseline.json").write_text(json.dumps(capture(self.game,True)))
    shutil.rmtree(self.game/".git")
    self.proof=proof();self.proof["jobs"][0]["steps"].append({"name":"Verify cumulative model patch scope","conclusion":"success"})
 def test_native_planner_abort_without_report_resumes_exact_source(self):
    self.assertTrue(validate(self.root,"godot",self.idea,self.proof))
    self.assertFalse((self.root/"game-report.json").exists())
    self.assertEqual(git(self.game,"rev-parse","HEAD^{tree}").strip(),self.pending["tree"])
 def test_missing_report_requires_initial_batch_and_empty_tasks(self):
    self.pending["batch"]["needs_plan"]=False;self.path.write_text(json.dumps(self.pending))
    with self.assertRaisesRegex(ValueError,"interrupted first creator"):validate(self.root,"godot",self.idea,self.proof)
 def test_missing_report_rejects_tampered_source(self):
    with (self.game/"src/main.gd").open("a") as f:f.write("\n# tamper\n")
    with self.assertRaisesRegex(ValueError,"differs from original scope"):validate(self.root,"godot",self.idea,self.proof)
 def test_explicit_first_planner_failure(self):
    (self.root/"game-report.json").write_text(json.dumps([{"stage":"planner","status":"failed","batch":1,"error":"invalid model JSON"}]))
    self.assertTrue(validate(self.root,"godot",self.idea,self.proof))
 def test_explicit_planner_wrong_batch_is_rejected(self):
    (self.root/"game-report.json").write_text(json.dumps([{"stage":"planner","status":"failed","batch":2,"error":"invalid model JSON"}]))
    with self.assertRaisesRegex(ValueError,"does not match"):validate(self.root,"godot",self.idea,self.proof)
 def test_later_planner_preserves_accepted_source(self):
    g=self.game
    for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(g,*args)
    (g/"src/main.gd").write_text("extends Node3D\nvar score = 1\n")
    git(g,"add","src");git(g,"commit","-qm","Accepted source")
    completed=[{"status":"static_pass","task":{"title":"Source"},"commit":git(g,"rev-parse","HEAD").strip()}]
    self.pending.update(tree=git(g,"rev-parse","HEAD^{tree}").strip(),completed=completed,batch={"index":1,"total":2,"needs_plan":True})
    self.path.write_text(json.dumps(self.pending))
    (self.root/"game-report.json").write_text(json.dumps(completed+[{"stage":"planner","status":"failed","batch":2,"error":"invalid model JSON"}]))
    import shutil;shutil.rmtree(g/".git")
    self.assertTrue(validate(self.root,"godot",self.idea,self.proof))
    self.assertIn("score = 1",(g/"src/main.gd").read_text())
 def test_scope_proof_is_required(self):
    self.proof["jobs"][0]["steps"].pop()
    with self.assertRaisesRegex(ValueError,"successful trusted scope"):validate(self.root,"godot",self.idea,self.proof)

if __name__=="__main__":unittest.main()
