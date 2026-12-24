"""Validate explicit failed-generation recovery before any provider request."""
import argparse,json,subprocess
from pathlib import Path
from .quota_checkpoint import restore

def require_generation_failure(jobs):
    records=jobs.get("jobs",[])
    g=[j for j in records if j.get("name")=="generate"]
    if len(g)!=1 or g[0].get("conclusion")!="failure" or not any(s.get("name")=="Generate scoped patches" and s.get("conclusion")=="failure" for s in g[0].get("steps",[])):
        raise ValueError("No actual failed generation step")
    if any(j.get("name")=="verify" and j.get("conclusion")!="skipped" for j in records):
        raise ValueError("Not a generation failure")
    if any(s.get("name")=="Record quota deferred" and s.get("conclusion")=="success" for j in records if j.get("name") in ("generate","verify") for s in j.get("steps",[]) or []):
        raise ValueError("Quota failure must use quota recovery")
def validate(root,engine,idea,jobs):
    require_generation_failure(jobs)
    report=json.loads((root/"game-report.json").read_text())
    pending=root/"game-report.pending.json"
    if not isinstance(report,list) or not report or report[-1].get("status")!="failed" or not isinstance(report[-1].get("task"),dict) or not pending.is_file():
        raise ValueError("Missing failed task and pending source checkpoint")
    data=json.loads(pending.read_text())
    if not data.get("tasks") or data["tasks"][0]!=report[-1]["task"]:
        raise ValueError("Pending task is not the exact failed task")
    # Reconstruct exactly the Git tree, not just the filenames. No provider is used.
    game=root/"game"
    def git(*args):subprocess.run(["git","-C",str(game),*args],check=True,capture_output=True)
    git("init","-q");git("config","user.name","Game Dev Agent");git("config","user.email","agent@localhost");git("add",".");git("commit","-qm","Restore exact failed-generation checkpoint")
    restore(game,engine,idea)
    return True

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("root",type=Path);p.add_argument("engine");p.add_argument("idea");p.add_argument("jobs",type=Path)
    a=p.parse_args()
    validate(a.root,a.engine,a.idea,json.loads(a.jobs.read_text()))
    print("Exact failed generation mission and pending Git tree verified; no replan or new game.")
