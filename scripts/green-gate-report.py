"""Trusted gate job: hash the separately downloaded artifact before D1 receipt."""
import importlib.util
import json
import os
import re
import subprocess
import zipfile
from pathlib import Path
import sys
import urllib.request
import urllib.error
from agent.provenance import sha

def verify_downloaded_apk(root,tools=None):
    """Independent post-export signature, package, archive and size checks."""
    apk=root/"game-arm64-debug.apk"
    size=apk.stat().st_size
    if not 0<size<=512*1024*1024:raise ValueError("APK size outside gate bounds")
    if tools is None:
        home=Path(os.environ.get("ANDROID_HOME",""))
        candidates=sorted((home/"build-tools").glob("*"),reverse=True)
        tools=next((p for p in candidates if (p/"apksigner").is_file() and (p/"zipalign").is_file()),None)
        if tools is None:raise ValueError("Trusted SDK signing tools missing")
    tools=Path(tools)
    subprocess.run([str(tools/"zipalign"),"-c","-P","16","4",str(apk)],check=True,timeout=60,stdout=subprocess.DEVNULL)
    result=subprocess.run([str(tools/"apksigner"),"verify","--verbose","--print-certs","--min-sdk-version","24",str(apk)],check=True,timeout=90,capture_output=True,text=True)
    output=result.stdout
    if not re.search(r"Verified using v2 scheme.*: true",output) or not re.search(r"Verified using v3 scheme.*: true",output):raise ValueError("APK v2/v3 signature not verified")
    # Reuse the same strict signer parser as the isolated build. SDK 37 labels
    # each scheme separately; one unique certificate and one signer remain required.
    spec=importlib.util.spec_from_file_location("apk_signing_cert",Path(__file__).with_name("apk-signing-cert.py"))
    signing=importlib.util.module_from_spec(spec);spec.loader.exec_module(signing)
    cert=signing.single_fingerprint(output)
    meta=json.loads((root/"game-arm64-debug.apk.signing.json").read_text())
    if cert!=str(meta.get("certificate_sha256","")).lower():raise ValueError("APK signer certificate differs from build receipt")
    if meta.get("apk_sha256")!=sha(apk):raise ValueError("APK signing receipt SHA-256 differs")
    with zipfile.ZipFile(apk) as z:
        names=z.namelist()
        if len(names)!=len(set(names)) or "AndroidManifest.xml" not in names or not any(n.startswith("lib/arm64-v8a/") and n.endswith(".so") for n in names) or any(n.startswith(("lib/armeabi","lib/x86")) for n in names):raise ValueError("APK ARM64 archive identity mismatch")
        if z.testzip() is not None:raise ValueError("APK archive CRC mismatch")
    print("PASS separate signed APK verification, ARM64 and exact size")
    return size

def main():
    root=Path(sys.argv[1])
    workflow=sys.argv[2]
    p=json.loads((root/"green-apk-proof.json").read_text())
    apk=root/"game-arm64-debug.apk"
    actual=sha(apk)
    expected={"schema":1,"apk_sha256":actual,"apk_bytes":apk.stat().st_size,"syntax":True,"smoke":True,"arm64_sign":True}
    from agent.green2d import is_locked,profile,validate_locked,version_for_root
    from agent.creator3d import PROFILE,VERSION,expected_profile,verify_observation
    active_profile=expected_profile(root,os.getenv("GDA_TEMPLATE_PROFILE","green2d"),os.getenv("GDA_TEMPLATE_VERSION") or None,build=True)
    iscreator=active_profile==PROFILE
    is3d=not iscreator and is_locked(root) and profile(root)=="3d_starter"
    if workflow=="green3d-acceptance.yml" and not is3d:raise ValueError("3D acceptance requires the locked 3D source")
    if os.environ.get("GDA_TEMPLATE_PROFILE")=="3d_starter" and not is3d:raise ValueError("3D task requires its own locked source")
    if is3d:
        validate_locked(root,"3d_starter",os.getenv("GDA_TEMPLATE_VERSION") or None)
        expected.update(schema=2,profile="3d_starter",scene_3d=True,template_version=version_for_root(root))
    if iscreator:
        if workflow!="develop.yml":raise ValueError("Creator3D proof restricted to explicit develop workflow")
        verify_observation(root)
        expected.update(schema=3,profile=PROFILE,scene_3d=True,template_version=VERSION,source_changed=True,input_observed=True)
    if p != expected or actual!=(root/"game-arm64-debug.apk.sha256").read_text().split()[0]:
        raise ValueError("APK actual SHA-256 does not match trusted build proof")
    verify_downloaded_apk(root)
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
