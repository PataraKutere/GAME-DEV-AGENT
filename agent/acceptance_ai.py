"""Single bounded real free-API continuation; never runs a demo or uses fixture output."""
import argparse,json,os,subprocess
from pathlib import Path
from .providers import Provider,free_quota_status,QuotaDeferred
from .planner import decode,plan as production_plan
from .patch import apply_blocks
from .provenance import sha,snapshot

JOB="51541173-2920-4000-8000-000000000006"
PARENT="51541173292"
FILE="src/main.gd"
GOAL="Improve the existing Crystal Run HUD only: show Crystals: <collected>/8 | Time: <seconds> immediately and during play; final YOU WIN | Score: 8/8 when all eight are collected, and TIME UP | Score: <n>/8 at timeout. Preserve existing gameplay mechanics, input, meshes, timer duration and scene. Change only src/main.gd."
def main():
    p=argparse.ArgumentParser()
    p.add_argument("root",type=Path);p.add_argument("receipt",type=Path)
    a=p.parse_args()
    if os.environ.get("JOB_ID")!=JOB or os.environ.get("RESUME_RUN")!=PARENT or os.environ.get("RESUME_MODE")!="continue":
        raise ValueError("Wrong diagnostic continuation identity")
    root=a.root.resolve()
    before=snapshot(root)
    original=(root/FILE).read_text()
    provider=Provider("openrouter","openrouter/free","openrouter/free")
    provider.timeout=45
    quota=free_quota_status(provider.key)
    remaining=quota.get("remaining")
    if quota["state"]!="known" or remaining<2: raise QuotaDeferred("Free model quota check: "+quota["state"]+(" HTTP "+str(quota["status"]) if "status" in quota else "")+(" (remaining "+str(remaining)+")" if remaining is not None else ""))
    budget=min(6,remaining)
    def ask(role,system,prompt):
        if provider.calls>=budget: raise QuotaDeferred("Bounded diagnostic free call limit")
        prior=len(provider.response_metadata)
        content=provider.ask(role,system,prompt)
        meta=provider.response_metadata[-1] if len(provider.response_metadata)>prior else {}
        model=meta.get("model","")
        if meta.get("role")!=role or not (model.endswith(":free") or model=="openrouter/free") or (meta.get("cost") not in (None,0)):
            raise RuntimeError("Unexpected provider response metadata or nonzero reported cost")
        return content
    class BoundedProvider:
        def ask(self,*args): return ask(*args)
    plan=production_plan(BoundedProvider(),root,GOAL,"godot")
    if any(task["files"]!=[FILE] for task in plan):
        raise ValueError("Diagnostic planning exceeded file scope")
    error=""
    for _ in range(budget-provider.calls):
        try:
            reply=ask("code","Return exact small JSON array of {path,old,new}; path must be src/main.gd. No other files. Preserve gameplay. Use existing source blocks.",json.dumps({"goal":GOAL,"plan":plan,"source":original,"previous_error":error}))
            edits=decode(reply)
            apply_blocks(root,edits,[FILE])
            after=snapshot(root)
            if set(before)!=set(after) or {k for k in before if before[k]!=after[k]}!={FILE}:
                raise ValueError("Diagnostic changed unexpected files or made no change")
            a.receipt.write_text(json.dumps({"job_id":JOB,"source_run":PARENT,"provider":"openrouter","requested_model":"openrouter/free","generation_calls":provider.calls,"responses":provider.response_metadata,"free_quota_before":remaining,"changed_file":FILE,"before_sha256":before[FILE],"after_sha256":after[FILE],"source_before":before,"source_after":after},sort_keys=True)+"\n")
            print("Real free provider plan/code returned; scoped source change verified; runtime acceptance pending.")
            return
        except (ValueError,KeyError,TypeError) as exc:
            (root/FILE).write_text(original)
            error=str(exc)[:1000]
    raise ValueError("Bounded coding attempts failed")
if __name__=="__main__":
    try: main()
    except QuotaDeferred as e:
        # Only explicit quota exhaustion is deferred, not unknown/missing credentials.
        if "exhausted" in str(e).lower() or "(remaining 0)" in str(e) or "(remaining 1)" in str(e):
            Path("out/game-report.json").write_text(json.dumps([{"stage":"diagnostic","status":"deferred","error":"Free quota unavailable"}]))
        raise
