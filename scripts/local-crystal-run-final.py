"""Independently verify actual local-model source receipt and final built APK provenance."""
import argparse
import json
from pathlib import Path
from agent.local_cpu import MODEL,MODEL_7B
from agent.provenance import snapshot, write_receipt, verify_receipt, sha

def main():
    p=argparse.ArgumentParser()
    p.add_argument("root",type=Path);p.add_argument("receipt",type=Path);p.add_argument("runtime_log",type=Path)
    a=p.parse_args()
    r=json.loads(a.receipt.read_text())
    before,after=r["source_before"],r["source_after"]
    final=snapshot(a.root)
    if (r["source_run"]!="51541173292" or r["provider"]!="local_cpu" or r["model"] not in (MODEL,MODEL_7B)
        or len(r["responses"])<2 or len(r["responses"])>8
        or any(x.get("local") is not True or x.get("cost")!=0 or x.get("model")!=r["model"] for x in r["responses"])
        or {x["role"] for x in r["responses"]}!={"plan","code"}
        or set(before)!=set(after) or {k for k in before if before[k]!=after[k]}!={"src/main.gd"}
        or set(after)!=set(final) or {k for k in after if after[k]!=final[k]}!={"export_presets.cfg"}
        or "PASS Crystal Run: initial HUD, actual collection, eight-crystal victory, timeout" not in a.runtime_log.read_text()):
        raise ValueError("Real local CPU game acceptance provenance mismatch")
    meta=write_receipt(a.root,"godot")
    if meta["apk_identity"]["package"]!="org.gamedevagent.game" or meta["apk_identity"]["version_code"]!=2:
        raise ValueError("Continuation changed package or wrong version code")
    verify_receipt(a.root,"godot")
    r["runtime_acceptance"]="passed";r["apk_sha256"]=sha(a.root/"game-arm64-debug.apk");r["apk_identity"]=meta["apk_identity"]
    a.receipt.write_text(json.dumps(r,sort_keys=True,indent=2)+"\n")
    print("PASS existing game: local AI plan, source change, runtime objectives and final APK receipt")
if __name__=="__main__": main()
