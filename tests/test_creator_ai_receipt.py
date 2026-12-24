import importlib.util,json,tempfile,unittest
from pathlib import Path
from agent.creator3d import initialize,VERSION
from agent.diff_scope_guard import capture
from agent.orchestrator import git

spec=importlib.util.spec_from_file_location("creator_ai_contract",Path(__file__).resolve().parents[1]/"scripts/creator-ai-contract.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class CreatorAIReceiptTests(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup)
        self.root=Path(d.name)/"game";initialize(self.root,VERSION)
        self.scope=self.root.parent/"scope.json";self.scope.write_text(json.dumps(capture(self.root,True)))
        for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(self.root,*args)
        (self.root/"src/main.gd").write_text("extends Node3D\nvar score = 1\n")
        git(self.root,"add","src");git(self.root,"commit","-qm","Model fixture")
        receipt={"provider":"local_cpu","model":"free fixture","local":True}
        self.passrow={"status":"static_pass","planner_model_responses":[{**receipt,"role":"plan"}],"model_responses":[{**receipt,"role":"code"}]}
        self.task={"title":"Secondary feature","files":["src/main.gd"]}
        self.defer={"status":"deferred","task":self.task,"quota_reason":"local_cpu_budget"}
        self.report=self.root.parent/"game-report.json"
        self.pending=self.report.with_suffix(".pending.json")
    def write(self,rows):
        self.report.write_text(json.dumps(rows))
    def test_complete_source(self):
        self.write([self.passrow])
        self.assertTrue(m.validate_generation(self.root,self.report,self.scope)["generation_complete"])
    def test_partial_requires_explicit_exact_checkpoint_and_stays_partial(self):
        self.write([self.passrow,self.defer])
        with self.assertRaises(ValueError):m.validate_generation(self.root,self.report,self.scope)
        state={"schema":2,"tree":git(self.root,"rev-parse","HEAD^{tree}").strip(),"completed":[self.passrow],"tasks":[self.task]}
        self.pending.write_text(json.dumps(state))
        result=m.validate_generation(self.root,self.report,self.scope,True)
        self.assertFalse(result["generation_complete"]);self.assertFalse(result["full_gameplay_verified"])
        state["tree"]="0"*40;self.pending.write_text(json.dumps(state))
        with self.assertRaises(ValueError):m.validate_generation(self.root,self.report,self.scope,True)
    def test_other_failure_not_certified(self):
        self.write([self.passrow,{"status":"failed"}])
        with self.assertRaises(ValueError):m.validate_generation(self.root,self.report,self.scope,True)
