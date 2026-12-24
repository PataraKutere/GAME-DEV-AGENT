"""Create a small panel report only from the selected verified source/APK receipt."""
import argparse,json,os
from pathlib import Path
from .provenance import verify_receipt
from .gameplay_contract import NAME
from .gameplay_repair import REPAIR_NAME

def text_for_panel(value,limit):
    if not isinstance(value,str):return value
    cleaned="".join(c if ord(c)>=32 and ord(c)!=127 else " " for c in value)
    return cleaned.encode("utf-16-le")[:limit*2].decode("utf-16-le",errors="ignore")


def summarize(root,attempt):
    root=Path(root)
    if type(attempt) is not int or not 1<=attempt<=10000:raise ValueError("Invalid GitHub run attempt")
    receipt=verify_receipt(root,"godot")
    if "gameplay_observation_sha256" not in receipt:return None
    e=json.loads((root/NAME).read_text())
    checks=[{"name":text_for_panel(f"{i+1}. "+c["name"],80),"result":r["result"],"before":text_for_panel(r["before"],100),"after":text_for_panel(r["after"],100)} for i,(c,r) in enumerate(zip(e["contract"]["cases"],e["results"]))]
    repair={"state":"not_attempted","baseline":None}
    if "gameplay_repair_sha256" in receipt:
        r=json.loads((root/REPAIR_NAME).read_text())
        repair={"state":r["state"],"baseline":r["baseline_counts"]}
    summary={"schema":1,"run_attempt":attempt,"scope":"bounded_cases_only","candidate_sha256":e["contract"]["candidate_sha256"],
            "evidence_sha256":receipt["gameplay_observation_sha256"],"cases":checks,"repair":repair}
    from . import creator3d
    if "runtime_probe_sha256" in receipt and creator3d.is_creator(root):
        raw=json.loads((root/"game-runtime-probe.json").read_text())
        motion=raw.get("creator3d_observation",{})
        if motion.get("schema")==2:
            observed=creator3d.verify_observation(root,raw)
            summary["motion"]={"responsive_moving":observed["responsive_moving"],"stable_baseline":observed["stable_baseline"],"ambient_moving":observed["ambient_moving"],"runtime_sha256":receipt["runtime_probe_sha256"]}
        camera=raw.get("creator3d_camera_observation")
        if camera is not None:
            obs=creator3d.verify_observation(root,raw)
            camera=creator3d.validate_camera(camera,obs)
            summary["camera"]={**camera,"runtime_sha256":receipt["runtime_probe_sha256"]}
        touch=raw.get("creator3d_touch_observation")
        if touch is not None:
            obs=creator3d.verify_observation(root,raw)
            touch=creator3d.validate_touch(touch,obs["action"])
            summary["touch"]={"status":touch["status"],"action":touch["action"],"new_moving":touch.get("responsive_moving",touch["new_moving"]),"runtime_sha256":receipt["runtime_probe_sha256"]}
    return summary

def main():
    p=argparse.ArgumentParser();p.add_argument("root",type=Path);p.add_argument("--output",type=Path);p.add_argument("--attempt",type=int,default=None);a=p.parse_args()
    attempt=a.attempt if a.attempt is not None else int(os.getenv("GITHUB_RUN_ATTEMPT","1"))
    data=summarize(a.root,attempt)
    if data is None:return
    compact=json.dumps(data,ensure_ascii=False,separators=(",",":"))
    if len(compact)>5000:raise ValueError("Gameplay result summary too large")
    if a.output:
        with a.output.open("a",encoding="utf-8") as f:f.write("gameplay="+compact+"\n")
    else:print(compact)
if __name__=="__main__":main()
