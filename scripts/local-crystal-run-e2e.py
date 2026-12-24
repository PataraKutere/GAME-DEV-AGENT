"""One bounded real CPU continuation of the existing verified Crystal Run, never a new demo."""
import argparse
import json
import os
import subprocess
from pathlib import Path
from agent.local_cpu import LocalCpuProvider, MODEL
from agent.planner import plan, decode
from agent.patch import apply_blocks, resolve_indexed_edits
from agent.provenance import verify_receipt, snapshot

SOURCE_RUN="51541173292"
FILE="src/main.gd"
GOAL=("Update only the existing Crystal Run HUD in src/main.gd. At start and in play show "
      "Crystals: <count>/8 | Time: <seconds>. On collecting all 8 show YOU WIN | Score: 8/8; "
      "on timeout show TIME UP | Score: <count>/8. Keep all controls, timer, collision, scene and gameplay unchanged.")

def main():
    p=argparse.ArgumentParser()
    p.add_argument("root",type=Path);p.add_argument("receipt",type=Path)
    a=p.parse_args()
    root=a.root.resolve()
    verify_receipt(root,"godot")
    subprocess.run(["git","init","-q",str(root)],check=True)
    before=snapshot(root)
    original=(root/FILE).read_text()
    if 'score_label.text = "Score: 0"' not in original or 'score_label.text = "Finished! Score: %d" % score' not in original:
        raise ValueError("Unexpected original Crystal Run source")
    model=LocalCpuProvider(os.environ["GDA_LOCAL_MODEL_PATH"])
    plan_schema={"type":"object","properties":{"tasks":{"type":"array","minItems":1,"maxItems":3,"items":{"type":"object","properties":{"title":{"type":"string"},"acceptance":{"type":"string"},"files":{"type":"array","minItems":1,"maxItems":1,"items":{"type":"string","enum":[FILE]}}},"required":["title","acceptance","files"],"additionalProperties":False}}},"required":["tasks"],"additionalProperties":False}
    class ScopedPlanner:
        def ask(self,role,system,prompt):
            return model.ask(role,"Return a JSON object with a tasks array. Plan only changes to src/main.gd. Use short titles and short acceptance criteria.",prompt,schema=plan_schema)
    tasks=plan(ScopedPlanner(),root,GOAL,"godot",scope=[FILE])
    if not tasks or any(task["files"]!=[FILE] for task in tasks):
        raise ValueError("Local planner exceeded exact requested file")
    error=""
    hud_lines=[line for line in original.splitlines() if "score_label.text =" in line]
    if len(hud_lines)!=3: raise ValueError("Unexpected HUD block count")
    blocks={key:{"path":FILE,"old":line} for key,line in zip(("start","live","finish"),hud_lines)}
    edit_schema={"type":"object","properties":{"new":{"type":"string"}},"required":["new"],"additionalProperties":False}
    # Plan first, then ask for each tiny replacement independently. No generated old text.
    goals={
      "start":"At game start display count 0 of 8 crystals and 60 seconds. Use the format Crystals: <count>/8 | Time: <seconds>.",
      "live":"Display the current score as crystal count out of 8 and remaining rounded-up seconds. Use the format Crystals: <count>/8 | Time: <seconds>.",
      "finish":"If score is 8 show YOU WIN | Score: 8/8; otherwise show TIME UP | Score: <score>/8. Use a single valid GDScript assignment with inline conditional."
    }
    selections=[]
    for key,block in blocks.items():
        error=""
        for attempt in range(2):
            reply=model.ask("code","Generate one complete Godot 4 GDScript assignment statement, as JSON object with new string. No markdown or multiline. Preserve expression syntax. Do not output other code.",
                json.dumps({"instruction":goals[key],"old":block["old"],"context":"score is an int, timer.time_left is seconds; Godot 4 supports true_value if condition else false_value.","previous_error":error},ensure_ascii=False),schema=edit_schema)
            try:
                data=decode(reply);line=data["new"].strip()
                if "\n" in line or "\r" in line or not line.startswith("score_label.text ="):
                    raise ValueError("Expected a single HUD assignment")
                if key in ("start","live") and ("Crystals:" not in line or "/8" not in line or "Time:" not in line):
                    raise ValueError("HUD missing crystal count and time format")
                if key=="finish" and ("YOU WIN" not in line or "TIME UP" not in line or "Score:" not in line or "score" not in line):
                    raise ValueError("Finish must distinguish win and timeout")
                indent=block["old"][:len(block["old"])-len(block["old"].lstrip())]
                selections.append({"block":key,"new":indent+line})
                print("PASS actual local replacement format:",key)
                break
            except (ValueError,KeyError,TypeError) as exc:
                error=str(exc)[:500]; print("Retry local block",key,error)
        else: raise ValueError("Local model could not complete "+key+" HUD block")
    edits=resolve_indexed_edits(selections,blocks)
    apply_blocks(root,edits,[FILE])
    after=snapshot(root)

    if set(before)!=set(after) or {k for k in before if before[k]!=after[k]}!={FILE}:
        raise ValueError("Changed unexpected files or no edit")
    # Structural guard: every original non-HUD gameplay line remains unchanged;
    # finish is allowed to choose a label according to score.
    old_core=original.split("func _finish() -> void:",1)[0]
    new_core=(root/FILE).read_text().split("func _finish() -> void:",1)[0]
    clean=lambda v:[x for x in v.splitlines() if "score_label.text" not in x]
    if clean(old_core)!=clean(new_core):
        raise ValueError("Non-HUD gameplay lines modified")
    a.receipt.write_text(json.dumps({"source_run":SOURCE_RUN,"source_artifact":"verified-game-build",
        "provider":"local_cpu","model":model.model_id,"calls":model.calls,"responses":model.response_metadata,
        "source_before":before,"source_after":after,"changed_file":FILE,
        "before_sha256":before[FILE],"after_sha256":after[FILE]},sort_keys=True,indent=2)+"\n")
    print("PASS actual local model planned and changed only existing Crystal Run HUD. Runtime acceptance pending.")
    return

if __name__=="__main__":main()
