"""Trusted structured quota evidence and exact mission checkpoint validation."""
import argparse,json,re,os
from pathlib import Path
from .orchestrator import git
from .context import allowed
from .provenance import snapshot

def deferred(path):
    try:
        r=json.loads(path.read_text())
        return isinstance(r,list) and bool(r) and isinstance(r[-1],dict) and r[-1].get("status")=="deferred"
    except (OSError,ValueError,TypeError): return False

def mission(root, engine, idea, exact, mode="generation"):
    d={"schema":1,"engine":engine,"idea":idea,"exact":exact,"mode":mode,
       "identity_mode":"preserve" if mode=="repair" else ("continue" if os.getenv("RESUME_RUN") else "new"),
       "identity_run":os.getenv("GITHUB_RUN_ID",""),"initial_tree":git(root,"rev-parse","HEAD^{tree}").strip()}
    path=root.parent/(root.name+"-mission.json")
    path.write_text(json.dumps(d,ensure_ascii=False))
    return d

def restore(root,engine,idea):
    data=json.loads((root.parent/(root.name+"-mission.json")).read_text())
    if data.get("schema")!=1 or data.get("engine")!=engine or data.get("idea")!=idea:
        raise ValueError("Archived mission differs from requested mission")
    if not isinstance(data.get("exact"),str) or len(data["exact"])>32000 or not data["exact"]:
        raise ValueError("Invalid archived mission")
    pending=root.parent/(root.name+"-report.pending.json")
    if pending.exists():
        saved=json.loads(pending.read_text())
        if saved.get("engine")!=engine or saved.get("idea")!=data["exact"] or saved.get("tree")!=git(root,"rev-parse","HEAD^{tree}").strip():
            raise ValueError("Pending checkpoint mission/tree mismatch")
        tasks=saved.get("tasks")
        if not isinstance(tasks,list) or len(tasks)>12 or (not tasks and saved.get("schema")!=2):
            raise ValueError("Invalid pending tasks")
        for task in tasks:
            if not isinstance(task,dict) or not isinstance(task.get("files"),list) or not task["files"] or any(not isinstance(x,str) or not allowed(x) for x in task["files"]):
                raise ValueError("Pending task exceeds scope")
    elif data.get("initial_tree")!=git(root,"rev-parse","HEAD^{tree}").strip():
        raise ValueError("Planner-deferred source tree mismatch")
    return data["exact"]

def main():
    p=argparse.ArgumentParser()
    p.add_argument("report",type=Path)
    p.add_argument("--output",type=Path)
    a=p.parse_args()
    if not deferred(a.report): raise SystemExit("No structured quota-deferred evidence")
    result=json.loads(a.report.read_text())[-1]
    reason=result.get("quota_reason","unknown")
    if reason not in ("local_cpu_budget","free_model_budget","remote_quota"):reason="unknown"
    if a.output:
        with a.output.open("a") as f:f.write("deferred=true\nquota_reason="+reason+"\n")
    print("Free model or compute budget deferred; no successful generation or verified build asserted.")
if __name__=="__main__":main()
