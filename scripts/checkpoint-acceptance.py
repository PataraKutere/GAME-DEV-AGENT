#!/usr/bin/env python3
"""One-shot acceptance of an existing, explicitly user-created failed job.

No panel mutation, new game, public release, API keys or source publication.
The same production orchestrator runs from the authenticated archived tree.
"""
import argparse,json,os,subprocess,sys,zipfile
from pathlib import Path,PurePosixPath
from agent.failed_generation import validate
from agent.quota_checkpoint import deferred,restore

def extract(archive,destination):
    with zipfile.ZipFile(archive) as z:
        if sum(i.file_size for i in z.infolist())>50_000_000:raise ValueError("Oversized checkpoint")
        for i in z.infolist():
            p=PurePosixPath(i.filename)
            if p.is_absolute() or ".." in p.parts or "\\" in i.filename or (i.external_attr>>16)&0o170000==0o120000:
                raise ValueError("Unsafe checkpoint member")
        z.extractall(destination)

def generate(root):
    game=root/"game"
    mission=json.loads((root/"game-mission.json").read_text())
    idea=mission["idea"]
    for attempt in range(2):
        restore(game,mission["engine"],idea)
        env={**os.environ,"RESUME_MODE":"resume_failed" if attempt==0 else "resume_tasks","GDA_CANCEL_ENFORCE":"0"}
        cmd=[sys.executable,"-m","agent.orchestrator","--engine",mission["engine"],"--idea",idea,
             "--provider","auto","--planner","","--coder","","--output",str(game),"--resume","--continue-tasks","--review"]
        run=subprocess.run(cmd,env=env,check=False)
        report=root/"game-report.json"
        if run.returncode==0:
            if (root/"game-report.pending.json").exists():raise ValueError("Success with pending code")
            print("PASS exact archived mission completed all pending generation tasks")
            return True
        if not deferred(report):
            print("Generation failed; source retained, no build success claimed")
            return False
        reason=json.loads(report.read_text())[-1].get("quota_reason")
        if reason!="local_cpu_budget":
            print("Non-local quota deferral; stop acceptance")
            return False
        print("Local compute exhausted; exact pending checkpoint retained")
    return False

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("action",choices=["restore","generate"]);p.add_argument("root",type=Path)
    p.add_argument("--archive",type=Path);p.add_argument("--jobs",type=Path)
    a=p.parse_args()
    if a.action=="restore":
        if not a.archive or not a.jobs:raise SystemExit("Archive and GitHub job proof required")
        a.root.mkdir(parents=True,exist_ok=False);extract(a.archive,a.root)
        m=json.loads((a.root/"game-mission.json").read_text())
        validate(a.root,m["engine"],m["idea"],json.loads(a.jobs.read_text()))
        print("PASS exact existing failed mission, pending queue and source tree")
    elif not generate(a.root):raise SystemExit(1)
