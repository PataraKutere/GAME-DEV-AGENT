"""One bounded real CPU continuation of the existing verified Crystal Run, never a new demo."""
import argparse
import json
import os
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
    edit_schema={"type":"object","properties":{"edits":{"type":"array","minItems":3,"maxItems":3,"items":{"type":"object","properties":{"block":{"type":"string","enum":["start","live","finish"]},"new":{"type":"string"}},"required":["block","new"],"additionalProperties":False}}},"required":["edits"],"additionalProperties":False}
    # IDs are tool-owned; the model generates all three new GDScript expressions.
    for attempt in range(3):
        try:
            reply=model.ask("code","Return ONLY a JSON object with edits array of {block,new}. Each block is start, live or finish, and new is one complete GDScript assignment statement. Replace start, live, finish exactly once. The finish assignment must use a valid conditional expression to select the correct result. No multiline or comments.",
                json.dumps({"goal":GOAL,"plan":tasks,"original_hud_blocks":{k:v["old"] for k,v in blocks.items()},"context":"score is int, timer.time_left is seconds, _finish runs on timeout or after all crystals. In Godot 4, conditional expressions have form true_value if condition else false_value.","previous_error":error},ensure_ascii=False),schema=edit_schema)
            data=decode(reply)
            edits=resolve_indexed_edits(data["edits"],blocks)
            if len(edits)!=3: raise ValueError("Expected all three HUD edits")
            for edit in edits:
                line=edit["new"].strip()
                if "\n" in line or "\r" in line or not line.startswith("score_label.text ="):
                    raise ValueError("Expected one HUD assignment per block")
                edit["new"]=edit["old"][:len(edit["old"])-len(edit["old"].lstrip())]+line
            replacements={e["old"]:e["new"] for e in edits}
            for key in ("start","live"):
                line=replacements[blocks[key]["old"]]
                if "Crystals:" not in line or "/8" not in line or "Time:" not in line:
                    raise ValueError("Start and live HUD must include crystal count and time")
            line=replacements[blocks["finish"]["old"]]
            if "YOU WIN" not in line or "TIME UP" not in line or "Score:" not in line or "score" not in line:
                raise ValueError("Finish must distinguish victory and timeout")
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
                "provider":"local_cpu","model":MODEL,"calls":model.calls,"responses":model.response_metadata,
                "source_before":before,"source_after":after,"changed_file":FILE,
                "before_sha256":before[FILE],"after_sha256":after[FILE]},sort_keys=True,indent=2)+"\n")
            print("PASS actual local model planned and changed only existing Crystal Run HUD. Runtime acceptance pending.")
            return
        except (ValueError,KeyError,TypeError) as exc:
            (root/FILE).write_text(original)
            error=str(exc)[:500]
            print("Retry bounded code patch:",error)
    raise ValueError("Local model failed bounded existing game edits")

if __name__=="__main__":main()
