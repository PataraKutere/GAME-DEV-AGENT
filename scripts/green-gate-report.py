"""Trusted gate job: hash the separately downloaded artifact before D1 receipt."""
import importlib.util
import json
import os
from pathlib import Path
import sys
import urllib.request
import urllib.error
from agent.provenance import sha

def main():
    root=Path(sys.argv[1])
    workflow=sys.argv[2]
    p=json.loads((root/"green-apk-proof.json").read_text())
    apk=root/"game-arm64-debug.apk"
    actual=sha(apk)
    if p != {"schema":1,"apk_sha256":actual,"apk_bytes":apk.stat().st_size,"syntax":True,"smoke":True,"arm64_sign":True} or actual!=(root/"game-arm64-debug.apk.sha256").read_text().split()[0]:
        raise ValueError("APK actual SHA-256 does not match trusted build proof")
    b={"run_id":os.environ["GITHUB_RUN_ID"],"run_attempt":int(os.environ["GITHUB_RUN_ATTEMPT"]),"job_id":os.environ.get("JOB_ID") or None,"workflow":workflow,"proof":p}
    if "--receipt-only" in sys.argv:
        Path("green-gate-receipt.json").write_text(json.dumps(b,sort_keys=True))
        print("PASS independently hashed APK; D1 match pending")
        return 0
    spec=importlib.util.spec_from_file_location("runner",Path(__file__).with_name("runner-report.py"))
    runner=importlib.util.module_from_spec(spec);spec.loader.exec_module(runner)
    opener=urllib.request.build_opener(runner.NoRedirect)
    auth=runner.oidc_token(os.environ,opener,runner.WORKER+"/api/runner/green-gate")
    for origin in runner.configured_origins(os.environ.get("PANEL_URL")):
        try:
            req=urllib.request.Request(origin+"/api/runner/green-gate",data=json.dumps(b).encode(),headers={"Authorization":auth,"Content-Type":"application/json"})
            with opener.open(req,timeout=30) as r: result=json.loads(r.read(8192))
            if result.get("verified") is True and result.get("apk_sha256")==actual:
                print("PASS D1 SHA-256 matches actual APK bytes: "+actual);return 0
        except urllib.error.HTTPError as e:
            print("Green gate callback HTTP "+str(e.code))
        except OSError: print("Green gate endpoint unavailable")
    return 1
if __name__=="__main__":sys.exit(main())
