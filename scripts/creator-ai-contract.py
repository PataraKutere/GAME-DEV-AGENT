"""Independent test receipt from the actual router report; no user job or publish."""
import argparse,json
from pathlib import Path
from agent.creator3d import VERSION,validate
from agent.diff_scope_guard import check
from agent.orchestrator import git

def validate_generation(root, report_path, scope_path, allow_partial=False):
    source=validate(root,VERSION,require_changed=True)
    changed=check(root,json.loads(scope_path.read_text()))
    records=json.loads(report_path.read_text())
    if not isinstance(records,list) or not records:
        raise ValueError("Missing actual model task report")
    partial=records[-1].get("status")=="deferred"
    if partial:
        if not allow_partial or records[-1].get("quota_reason") not in ("local_cpu_budget","free_model_budget","remote_quota"):
            raise ValueError("Unverified or non-quota partial generation")
        pending_path=report_path.with_suffix(".pending.json")
        pending=json.loads(pending_path.read_text())
        if (pending.get("schema")!=2 or pending.get("tree")!=git(root,"rev-parse","HEAD^{tree}").strip()
            or git(root,"status","--porcelain").strip() or pending.get("completed")!=records[:-1]
            or not pending.get("tasks") or pending["tasks"][0]!=records[-1].get("task")):
            raise ValueError("Partial checkpoint does not match exact committed model source")
    elif any(row.get("status") not in ("static_pass","split","pipeline_pending") for row in records):
        raise ValueError("Generation failed; cannot certify source")
    passed=[row for row in records if row.get("status")=="static_pass"]
    receipts=[r for row in passed for r in row.get("model_responses",[]) if r.get("role")=="code"]
    plan_receipts=[r for row in passed for r in row.get("planner_model_responses",[]) if r.get("role")=="plan"]
    if not passed or not plan_receipts or not receipts or "src/main.gd" not in changed:
        raise ValueError("Actual planner and coder response receipts plus changed main source required")
    if any(r.get("provider") not in ("openrouter","local_cpu") or not r.get("model") or r.get("reported_cost",0)>0 for r in receipts+plan_receipts):
        raise ValueError("Unexpected provider or charged response")
    if any(r.get("provider")=="local_cpu" and r.get("local") is not True for r in receipts+plan_receipts):
        raise ValueError("Local model evidence incomplete")
    return {"kind":"creator3d_real_model_contract","source_sha256":source,"changed_files":changed,"completed_code_tasks":len(passed),"planner":plan_receipts,"coder":receipts,"generation_complete":not partial,"full_gameplay_verified":False,"user_job_created":False}

def main():
    p=argparse.ArgumentParser();p.add_argument("root",type=Path);p.add_argument("report",type=Path);p.add_argument("scope",type=Path);p.add_argument("output",type=Path)
    p.add_argument("--allow-partial",action="store_true")
    args=p.parse_args()
    result=validate_generation(args.root,args.report,args.scope,args.allow_partial)
    args.output.write_text(json.dumps(result,sort_keys=True,indent=2)+"\n")
    print("PASS real model planner and coder receipts; bounded source change:",result["changed_files"])
if __name__=="__main__":main()
