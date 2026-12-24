"""Restore an actual failed AI continuation and repair only compiler-reported HUD blocks."""
import argparse, json, os, re, shutil, subprocess
from pathlib import Path
from agent.local_cpu import LocalCpuProvider, MODEL_7B
from agent.godot_repair import repair_gdscript_ternary
from agent.patch import apply_blocks
from agent.planner import decode
from agent.provenance import snapshot, verify_receipt, sha

FILE="src/main.gd"
PARENT="51541173292"
FAILED_RUN="51553568130"

def restore(root,failure,receipt):
    verify_receipt(root,"godot")
    data=json.loads((failure/"local-ai-receipt.json").read_text())
    before,after=data["source_before"],data["source_after"]
    source=failure/"game"/FILE
    if (data.get("source_run")!=PARENT or data.get("provider")!="local_cpu" or data.get("model")!=MODEL_7B
        or snapshot(root)!=before or set(before)!=set(after)
        or {k for k in before if before[k]!=after[k]}!={FILE} or sha(source)!=after[FILE]):
        raise ValueError("Failed AI checkpoint lineage mismatch")
    shutil.copyfile(source,root/FILE)
    if snapshot(root)!=after: raise ValueError("Restored AI source hash mismatch")
    subprocess.run(["git","init","-q",str(root)],check=True)
    data["recovered_from_failed_run"]=FAILED_RUN
    data["repairs"]=[]
    receipt.write_text(json.dumps(data,sort_keys=True,indent=2)+"\n")
    print("PASS actual failed local AI code restored byte-for-byte; no new game or replan")

def repair(root,receipt,log):
    r=json.loads(receipt.read_text())
    if len(r.get("repairs",[]))>=3: raise ValueError("Repair budget exhausted")
    actual=snapshot(root);expected=r["source_after"]
    if set(actual)!=set(expected) or any(actual[k]!=expected[k] for k in expected if k!="export_presets.cfg"):
        raise ValueError("Repair source differs from prior model receipt")
    lines=(root/FILE).read_text().splitlines()
    diagnostic=log.read_text(errors="replace")
    anchor=re.search(r"res://src/main\.gd:(\d+)\)",diagnostic)
    if anchor:
        n=int(anchor.group(1))-1
        if not 0<=n<len(lines) or not lines[n].lstrip().startswith("score_label.text ="):
            raise ValueError("Compiler issue outside approved HUD block")
        old=lines[n]
    else:
        failure=re.search(r"Crystal acceptance: (initial HUD|actual collection HUD|victory outcome|timeout with one crystal)",diagnostic)
        if not failure: raise ValueError("No specific HUD compiler/runtime failure; do not ask model to guess")
        edits=[line for line in lines if line.lstrip().startswith("score_label.text =")]
        if len(edits)!=3: raise ValueError("HUD source structure changed")
        old=edits[{"initial HUD":0,"actual collection HUD":1,"victory outcome":2,"timeout with one crystal":2}[failure.group(1)]]
    errors=[line.strip() for line in diagnostic.splitlines() if ("SCRIPT ERROR:" in line or "Crystal acceptance:" in line or "res://src/main.gd:" in line)][:5]
    new=repair_gdscript_ternary(old,diagnostic) if anchor else None
    method="compiler_rule.gdscript_ternary"
    model_responses=[]; calls=0
    if new is None:
        method="local_cpu"
        model=LocalCpuProvider(os.environ["GDA_LOCAL_MODEL_PATH"])
        if model.model_id!=MODEL_7B: raise ValueError("Repair model changed unexpectedly")
        schema={"type":"object","properties":{"new":{"type":"string"}},"required":["new"],"additionalProperties":False}
        reply=model.ask("code","Repair one actual GDScript assignment using the compiler or runtime diagnostic. Return a JSON object with new containing exactly one valid Godot 4 GDScript assignment. Preserve the intended HUD labels. Godot does not support question-mark ternary syntax: use true_value if condition else false_value. No markdown, no extra lines.",
            json.dumps({"old":old,"real_build_errors":errors,"goal":"Crystal Run displays initial and ongoing crystal count and time, and distinguishes all-eight victory from timeout. score is an int; timer.time_left is seconds."}),schema=schema)
        new=decode(reply)["new"].strip()
        if "\n" in new or "\r" in new or "?" in new or not new.startswith("score_label.text ="):
            raise ValueError("Model repair not a single valid HUD assignment")
        old_indent=old[:len(old)-len(old.lstrip())]
        new=old_indent+new
        model_responses=model.response_metadata;calls=model.calls
    apply_blocks(root,[{"path":FILE,"old":old,"new":new}],[FILE])
    after=snapshot(root)
    if set(actual)!=set(after) or {k for k in actual if actual[k]!=after[k]}!={FILE}:
        raise ValueError("Repair changed unexpected source")
    r["repairs"].append({"attempt":len(r["repairs"])+1,"diagnostics":errors,"before_sha256":actual[FILE],"after_sha256":after[FILE],"method":method,"model_responses":model_responses})
    r["responses"].extend(model_responses);r["calls"]+=calls
    r["source_after"][FILE]=after[FILE];r["after_sha256"]=after[FILE]
    receipt.write_text(json.dumps(r,sort_keys=True,indent=2)+"\n")
    print("PASS compiler-reported source block repaired by",method)

def main():
    p=argparse.ArgumentParser()
    sub=p.add_subparsers(dest="command",required=True)
    for command in ("restore","repair"):
        q=sub.add_parser(command);q.add_argument("root",type=Path);q.add_argument("receipt",type=Path);q.add_argument("input",type=Path)
    a=p.parse_args()
    if a.command=="restore":restore(a.root,a.input,a.receipt)
    else:repair(a.root,a.receipt,a.input)
if __name__=="__main__":main()
