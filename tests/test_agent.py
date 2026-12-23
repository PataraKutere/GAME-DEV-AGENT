import unittest, tempfile, json, shutil
from pathlib import Path
from agent.context import allowed,collect
from agent.patch import apply_blocks
from agent.orchestrator import develop,git
from agent.providers import Provider
from agent.verifier import verify
from agent.planner import plan

class Fake:
    def __init__(self): self.n=0
    def ask(self,role,system,prompt):
        if role=="plan": return json.dumps([{"title":"Speed","acceptance":"Change speed","files":["src/state.js"]}])
        self.n+=1
        return json.dumps([{"path":"src/state.js","old":"*180*dt","new":"*??" if self.n==1 else "*200*dt"}])

class AgentTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.root=Path(self.temp.name)/"game"
        shutil.copytree(Path(__file__).resolve().parents[1]/"templates/canvas",self.root)
        git(self.root,"init");git(self.root,"config","user.email","test@example.com");git(self.root,"config","user.name","Test")
        git(self.root,"add",".");git(self.root,"commit","-m","base")
    def tearDown(self): self.temp.cleanup()
    def test_traversal(self):
        for path in ["../src/file.js","src/../file.js","/src/file.js",".github/workflows/a.js","src/.env"]:
            self.assertFalse(allowed(path))
    def test_patch(self):
        p=self.root/"src/state.js"
        diff=apply_blocks(self.root,[{"path":"src/state.js","old":"x:100","new":"x:50"}],["src/state.js"])
        self.assertIn("diff --git",diff);self.assertIn("x:50",p.read_text())
    def test_new_file(self):
        apply_blocks(self.root,[{"path":"src/physics.js","old":"","new":"export const gravity=9.8;\n"}],["src/physics.js"])
        self.assertTrue((self.root/"src/physics.js").exists())
    def test_reject_ambiguous(self):
        p=self.root/"src/state.js"; before=p.read_text()
        with self.assertRaises(ValueError): apply_blocks(self.root,[{"path":"src/state.js","old":"180","new":"200"}],["src/state.js"])
        self.assertEqual(before,p.read_text())
    def test_outside_scope(self):
        with self.assertRaises(ValueError): apply_blocks(self.root,[{"path":"src/main.js","old":"let last","new":"let other"}],["src/state.js"])
    def test_context(self):
        c=collect(self.root,["src/state.js"])
        self.assertEqual(list(c["files"]),["src/state.js"])
        self.assertIn("src/main.js",c["tree"])
    def test_paid_openrouter_rejected(self):
        with self.assertRaises(ValueError): Provider("openrouter","paid","paid")
    def test_self_heal(self):
        class Repair(Fake):
            def ask(self,role,system,prompt):
                if role=="plan": return super().ask(role,system,prompt)
                self.n+=1
                return json.dumps([{"path":"src/state.js","old":"x:100","new":"x:??" if self.n==1 else "x:200"}])
        report=Path(self.temp.name)/"report.json"
        self.assertTrue(develop(Repair(),self.root,"test","canvas",report))
        r=json.loads(report.read_text())
        self.assertEqual(r[0]["attempt"],2)
        self.assertEqual(len(r[0]["previous_failures"]),1)
        self.assertEqual(r[0]["status"],"static_pass")
        self.assertIn("x:200",(self.root/"src/state.js").read_text())
        self.assertEqual(git(self.root,"status","--porcelain").strip(),"")
    def test_failed_rollback(self):
        class Broken(Fake):
            def ask(self,role,system,prompt):
                if role=="plan": return super().ask(role,system,prompt)
                return json.dumps([{"path":"src/state.js","old":"x:100","new":"x:??"}])
        before=git(self.root,"rev-parse","HEAD")
        self.assertFalse(develop(Broken(),self.root,"test","canvas",Path(self.temp.name)/"report.json"))
        self.assertEqual(before,git(self.root,"rev-parse","HEAD"))
        self.assertEqual(git(self.root,"status","--porcelain").strip(),"")
    def test_invalid_edit_schema(self):
        with self.assertRaises(ValueError): apply_blocks(self.root,[None],["src/state.js"])
    def test_invalid_json(self):
        (self.root/"src/bad.json").write_text("{")
        self.assertFalse(verify(self.root,"canvas")[0])
    def test_unknown_engine(self):
        self.assertFalse(verify(self.root,"unknown")[0])
    def test_invalid_plan_object(self):
        class Invalid:
            def ask(self,*args): return "[null]"
        with self.assertRaises(ValueError): plan(Invalid(),self.root,"test","canvas")
if __name__=="__main__": unittest.main()
