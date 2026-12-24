"""Validate explicit failed-generation recovery before any provider request."""
import argparse,json,subprocess
from pathlib import Path
from .quota_checkpoint import restore
from . import creator3d
from .diff_scope_guard import check as check_scope
from .mission_batches import batches

def require_generation_failure(jobs):
    records=jobs.get("jobs",[])
    g=[j for j in records if j.get("name")=="generate"]
    if len(g)!=1 or g[0].get("conclusion")!="failure" or not any(s.get("name")=="Generate scoped patches" and s.get("conclusion")=="failure" for s in g[0].get("steps",[])):
        raise ValueError("No actual failed generation step")
    if any(j.get("name")=="verify" and j.get("conclusion")!="skipped" for j in records):
        raise ValueError("Not a generation failure")
    if any(s.get("name")=="Record quota deferred" and s.get("conclusion")=="success" for j in records if j.get("name") in ("generate","verify") for s in j.get("steps",[]) or []):
        raise ValueError("Quota failure must use quota recovery")
def _json(path):
    if not path.is_file() or path.is_symlink() or path.stat().st_size>128*1024:
        raise ValueError("Invalid failed-generation receipt: "+path.name)
    return json.loads(path.read_text())

def validate(root,engine,idea,jobs):
    require_generation_failure(jobs)
    game=root/"game"
    creator=engine=="godot" and creator3d.is_creator(game)
    pending=root/"game-report.pending.json"
    data=_json(pending)
    report_path=root/"game-report.json"
    interrupted=creator and not report_path.exists()
    report=None if interrupted else _json(report_path)
    planner_failed=(creator and isinstance(report,list) and bool(report)
                    and isinstance(report[-1],dict) and report[-1].get("stage")=="planner"
                    and report[-1].get("status")=="failed")
    if interrupted or planner_failed:
        # A planner can fail with a structured report or be interrupted before
        # returning. Checkpoint is written BEFORE any planner request, even
        # for one-batch creator jobs. Never discard completed code or replan it.
        batch=data.get("batch")
        mission_data=_json(root/"game-mission.json")
        exact=mission_data.get("exact")
        completed=data.get("completed")
        if (data.get("schema")!=2 or data.get("tasks")!=[] or data.get("depths")!=[]
            or not isinstance(completed,list) or len(completed)>64
            or any(not isinstance(r,dict) or r.get("status") not in ("static_pass","split","pipeline_pending") for r in completed)
            or type(data.get("split_budget")) is not int or not 0<=data["split_budget"]<=5
            or data.get("compact_first")
            or not isinstance(batch,dict) or set(batch)!={"index","total","needs_plan"}
            or type(batch.get("index")) is not int or batch.get("needs_plan") is not True
            or type(batch.get("total")) is not int or not isinstance(exact,str)
            or batch["total"]!=len(batches(exact)) or not 0<=batch["index"]<batch["total"]):
            raise ValueError("Not a provable interrupted first creator or structured planner checkpoint")
        if interrupted:
            # Missing structured report is still limited to pristine first
            # planner attempts; later interrupted calls are not inferred.
            if completed or batch["index"]!=0 or data["split_budget"]!=5 or data.get("dependency_moves") or data.get("tree")!=mission_data.get("initial_tree"):
                raise ValueError("Not a provable interrupted first creator planner checkpoint")
        elif (report[:-1]!=completed or report[-1].get("batch")!=batch["index"]+1
              or not isinstance(report[-1].get("error"),str) or not report[-1]["error"]):
            raise ValueError("Planner report does not match the saved batch and completed receipts")
    else:
        if not isinstance(report,list) or not report or report[-1].get("status")!="failed" or not isinstance(report[-1].get("task"),dict):
            raise ValueError("Missing failed task and pending source checkpoint")
        if not data.get("tasks") or data["tasks"][0]!=report[-1]["task"]:
            raise ValueError("Pending task is not the exact failed task")

    if creator:
        g=next(j for j in jobs["jobs"] if j.get("name")=="generate")
        if not any(s.get("name")=="Verify cumulative model patch scope" and s.get("conclusion")=="success" for s in g.get("steps",[])):
            raise ValueError("Creator checkpoint lacked successful trusted scope validation")
        if (game/".git").exists() or (game/".git").is_symlink():
            raise ValueError("Creator checkpoint contains Git internals")
        creator3d.validate(game,creator3d.VERSION)
        scope=_json(root/"scope-baseline.json")
        if scope.get("policy")!="creator3d":
            raise ValueError("Creator checkpoint lacked creator scope proof")
        changed=check_scope(game,scope)
        if interrupted and changed:
            raise ValueError("Interrupted planner source differs from original scope")

    # Reconstruct exactly the Git tree, not just the filenames. No provider is used.
    def git(*args):subprocess.run(["git","-C",str(game),*args],check=True,capture_output=True)
    git("init","-q");git("config","user.name","DemirGame");git("config","user.email","agent@localhost");git("add",".");git("commit","-qm","Restore exact failed-generation checkpoint")
    restore(game,engine,idea)
    return True

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("root",type=Path);p.add_argument("engine");p.add_argument("idea");p.add_argument("jobs",type=Path)
    a=p.parse_args()
    validate(a.root,a.engine,a.idea,json.loads(a.jobs.read_text()))
    print("Exact failed generation mission and pending Git tree verified; no new game; an interrupted planner may finish its preserved plan.")
