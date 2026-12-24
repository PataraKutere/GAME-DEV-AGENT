"""Validate archived build diagnostics and preserve prior game identity, without executing source."""
import argparse,json,re
from pathlib import Path

def prepare(out, source_run):
    out=Path(out)
    if not re.fullmatch(r"\d{1,20}",source_run):raise ValueError("Invalid failed source run")
    source=out/"game"
    if not (source/"project.godot").is_file() or not (source/"src").is_dir():raise ValueError("Failed Godot source missing")
    prior=out/"prior-diagnostics"
    candidates=[]
    for p in prior.iterdir():
        m=re.fullmatch(r"godot-([0-3])\.log",p.name)
        if m and p.is_file() and not p.is_symlink() and p.stat().st_size>0:
            candidates.append((int(m.group(1)),p))
    if not candidates:raise ValueError("Exact prior Godot build log missing")
    selected=max(candidates,key=lambda x:x[0])[1]
    with selected.open("rb") as stream:
        stream.seek(0,2);stream.seek(max(0,stream.tell()-100_000))
        body=stream.read()
    if not body.strip():raise ValueError("Empty prior compiler diagnostics")
    if not re.search(rb"(?im)^(?:SCRIPT ERROR|Parse Error|ERROR: Node not found)",body):
        raise ValueError("No Godot source diagnostic; infrastructure/package failures must not request AI code changes")
    # Retain identity across successive failed-repair runs. No guessed package ID.
    identity_source=out/"recovery-identity.json"
    mission_source=out/"game-mission.json"
    if identity_source.is_file():data=json.loads(identity_source.read_text())
    elif mission_source.is_file():data=json.loads(mission_source.read_text())
    else:raise ValueError("Original game identity lineage unavailable")
    mode,run=data.get("identity_mode"),data.get("identity_run")
    if mode not in ("new","continue","preserve") or type(run)!=str or not re.fullmatch(r"\d{1,20}",run):
        raise ValueError("Prior game identity is invalid")
    identity_source.write_text(json.dumps({"identity_mode":mode,"identity_run":run,"source_run":source_run}))
    (out/"prior-build.log").write_bytes(body)
    print("Validated failed-build checkpoint, actual previous compiler log and original APK identity")

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("out",type=Path);p.add_argument("source_run");a=p.parse_args()
    prepare(a.out,a.source_run)
