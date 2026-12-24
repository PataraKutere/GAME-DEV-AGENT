import json,tempfile,unittest
from pathlib import Path
from unittest.mock import Mock,patch
from agent.progress import Progress
from agent.orchestrator import develop,git

class Reply:
 def __enter__(self):return self
 def __exit__(self,*args):return False
 def read(self,n):return b'{"updated":1}'
class ProgressTests(unittest.TestCase):
 def test_private_bounded_callback_and_monotonic_sequence(self):
    opener=Mock();opener.open.return_value=Reply()
    p=Progress("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","123","fixture-secret",opener=opener)
    p.emit("planning",0,0);p.emit("planning",0,0)
    p.emit("coding",3,1,"Compile control\n",2)
    p.emit("coding",3,4,"bad",1)
    self.assertEqual(opener.open.call_count,2)
    report=json.loads(opener.open.call_args.args[0].data)
    self.assertEqual(report,{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","run_id":"123","seq":2,"phase":"coding","planned":3,"completed":1,"title":"Compile control ","attempt":2})
    self.assertNotIn("fixture-secret",json.dumps(report))
    self.assertEqual(opener.open.call_args.args[0].full_url,"https://game-dev-agent.28berat28.workers.dev/api/runner/progress")
 def test_unavailable_callback_cools_down_and_never_fails_job(self):
    opener=Mock();opener.open.side_effect=OSError("fixture")
    p=Progress("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","123","fixture",opener=opener)
    p.emit("planning",0,0);p.emit("coding",1,0,"title",1)
    self.assertEqual(opener.open.call_count,2)
 def test_real_orchestration_counts_completed_commits_only(self):
    with tempfile.TemporaryDirectory() as d:
        root=Path(d)/"game";root.mkdir();(root/"src").mkdir();(root/"src/main.gd").write_text("extends Node3D\nvar score=0\n")
        for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(root,*args)
        provider=Mock();provider.ask.return_value=json.dumps([{"path":"src/main.gd","old":"score=0","new":"score=2"}])
        progress=Mock()
        with patch("agent.orchestrator.plan",return_value=[{"title":"Score","acceptance":"Start score at two","files":["src/main.gd"]}]):
            self.assertTrue(develop(provider,root,"Start score at two","godot",root.parent/"report.json",progress=progress))
        progress.emit.assert_any_call("planned",1,0);progress.emit.assert_any_call("coding",1,0,"Score",1)
        progress.emit.assert_any_call("task_pass",1,1,"Score",1);progress.emit.assert_any_call("generation_done",1,1)

 def test_meaningful_progress_is_not_dropped_at_old_80_event_limit(self):
    opener=Mock();opener.open.return_value=Reply()
    p=Progress("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","123","fixture",opener=opener)
    p.seq=80
    p.emit("task_pass",60,25,"Real accepted commit",1)
    self.assertEqual(json.loads(opener.open.call_args.args[0].data)["seq"],81)
    p.seq=512;p.emit("task_pass",60,26,"Cap",1)
    self.assertEqual(opener.open.call_count,1)
