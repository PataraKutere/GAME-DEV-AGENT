"""Validate tool-owned runtime observation; never upgrade it to gameplay proof."""
import argparse,json,re
from pathlib import Path

PREFIX="GDA_RUNTIME_PROBE "
NAME="game-runtime-probe.json"

def validate(data):
    if not isinstance(data,dict) or data.get("schema") not in (1,2) or data.get("kind")!="godot_runtime_launch":
        raise ValueError("Missing Godot runtime observation schema")
    if type(data.get("frames_observed")) is not int or data["frames_observed"]!=12:
        raise ValueError("Incomplete runtime frame observation")
    n=data.get("node_count")
    if type(n) is not int or not 1<=n<=4096:
        raise ValueError("Invalid active scene node count")
    for field in ("node_count_capped","camera_3d_active","camera_2d_active"):
        if type(data.get(field)) is not bool: raise ValueError("Invalid runtime metadata: "+field)
    for field in ("mesh_instances","controls","collision_objects"):
        if type(data.get(field)) is not int or not 0<=data[field]<=n: raise ValueError("Invalid runtime metric: "+field)
    kinds=data.get("node_types")
    if not isinstance(kinds,dict) or not kinds or any(not isinstance(k,str) or not k or len(k)>120 or type(v)is not int or v<1 for k,v in kinds.items()) or sum(kinds.values())!=n:
        raise ValueError("Invalid runtime node inventory")
    actions=data.get("input_actions")
    if not isinstance(actions,list) or len(actions)>128 or any(not isinstance(x,str) or len(x)>80 for x in actions):
        raise ValueError("Invalid action inventory")
    if not isinstance(data.get("root_type"),str) or data["root_type"] not in kinds:
        raise ValueError("Missing active root node")
    if not isinstance(data.get("main_scene"),str) or not data["main_scene"].startswith(("res://","uid://")) or len(data["main_scene"])>300:
        raise ValueError("Invalid main scene")
    if not isinstance(data.get("engine_version"),str) or not data["engine_version"] or len(data["engine_version"])>120:
        raise ValueError("Missing engine version")
    if data.get("full_gameplay_verified") is not False or data.get("physical_device_verified") is not False:
        raise ValueError("Launch probe cannot verify full gameplay or physical device")
    if data["schema"]==2:
        obs=data.get("input_observation")
        keys={"status","action","frames_per_phase","idle_moving","input_moving","new_moving"}
        if not isinstance(obs,dict) or set(obs) not in (keys,keys|{"responsive_moving","stable_baseline"}):
            raise ValueError("Invalid input observation")
        if obs["status"] not in ("observed","no_supported_action","scene_changed_or_no_position_nodes"):
            raise ValueError("Invalid input observation status")
        actions_allowed=("move_right","move_left","move_forward","move_backward","ui_right","ui_left","ui_up","ui_down")
        if not isinstance(obs["action"],str) or (obs["action"] and obs["action"] not in actions_allowed):
            raise ValueError("Invalid observed input action")
        if obs["status"]=="observed" and (obs["action"] not in actions_allowed or obs["frames_per_phase"]!=18):
            raise ValueError("Incomplete input observation")
        if obs["status"]!="observed" and any(obs[k]!=0 for k in ("frames_per_phase","idle_moving","input_moving","new_moving")):
            raise ValueError("Unobserved input cannot report movement")
        if any(type(obs[k]) is not int or not 0<=obs[k]<=4096 for k in ("frames_per_phase","idle_moving","input_moving","new_moving")) or obs["new_moving"]>obs["input_moving"]:
            raise ValueError("Invalid measured input motion counts")
        if "responsive_moving" in obs:
            if obs["status"]!="observed" or any(type(obs[k]) is not int or not 0<=obs[k]<=4096 for k in ("responsive_moving","stable_baseline")) or obs["responsive_moving"]>min(obs["input_moving"],obs["stable_baseline"]):
                raise ValueError("Invalid independent input-response observation")
    return data

def from_log(log):
    if re.search(r"(?im)^\s*(?:SCRIPT ERROR|Parse Error|ERROR:)",log):
        raise ValueError("Runtime probe recorded engine error")
    rows=[line[len(PREFIX):] for line in log.splitlines() if line.startswith(PREFIX)]
    if len(rows)!=1 or len(rows[0])>200_000:
        raise ValueError("Expected exactly one complete tool-owned runtime observation")
    return validate(json.loads(rows[0]))

def main():
    p=argparse.ArgumentParser();p.add_argument("log",type=Path);p.add_argument("output",type=Path);a=p.parse_args()
    data=from_log(a.log.read_text(encoding="utf-8",errors="replace"))
    a.output.write_text(json.dumps(data,sort_keys=True,indent=2)+"\n",encoding="utf-8")
    print("PASS: main scene remained active for 12 frames; actual node inventory recorded; full gameplay unverified.")
    if data.get("schema")==2: print("Input observation:",json.dumps(data["input_observation"],sort_keys=True))
if __name__=="__main__":main()
