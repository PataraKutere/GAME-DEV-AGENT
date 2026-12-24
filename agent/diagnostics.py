import re
from pathlib import Path

def build_feedback(path):
    with Path(path).open("rb") as stream:
        stream.seek(0,2)
        stream.seek(max(0,stream.tell()-65536))
        raw=stream.read().decode("utf-8",errors="replace")
    raw=re.sub(r"\x1b\[[0-9;]*[A-Za-z]","",raw)
    lines=[line[:500] for line in raw.splitlines() if re.search(r"script error|parse error|error:|failed|^\s*at:|res://[^\s]+:\d+",line,re.I)]
    return "\n".join(lines[-20:])[:6000]

def first_build_error(path):
    """Only the earliest concrete diagnostic and its location, never trailing logs."""
    with Path(path).open("r",errors="replace") as stream:
        first=None
        for line in stream:
            line=re.sub(r"\x1b\[[0-9;]*[A-Za-z]","",line).strip()
            if first is not None:
                return first+"\n"+line[:500] if line.startswith("at:") else first
            if re.search(r"script error|parse error|^error:|^curl:|^timeout:",line,re.I):
                first=line[:500]
        return first or "Build failed without a concrete compiler diagnostic."

# The persistent receipt contains only fixed enums and a one-way normalized
# signature, never compiler output, prompts, paths, credentials or user text.
import hashlib
import json
import os
import sys

_STAGE_VALUES={"generate","verify","syntax","smoke","android_export","sign","scope","build","green_gate","gameplay","runner","unknown"}
_CONCRETE=re.compile(r"script error|parse error|^error:|^curl:|^timeout:|\b(?:ValueError|RuntimeError|SecurityError|OSError|FileNotFoundError|PermissionError|AssertionError):|SCOPE_BLOCKED|apk.*(?:failed|mismatch)|(?:zipalign|apksigner).*error",re.I)
_MARKER=re.compile(r"^GDA_TRUSTED_STAGE=(syntax|smoke|android_export|sign|scope|build|generate)$")
_LOCATION=re.compile(r"res://([A-Za-z0-9_.\-/]{1,180})(?::\d+)?")
_KNOWN_HASH=re.compile(r"^[0-9a-f]{64}$")
_UUID=re.compile(r"^[0-9a-fA-F-]{36}$")

def error_signature(path,default_stage="build"):
    """First concrete failure only; do not conflate all unknown failures."""
    stage=default_stage if default_stage in _STAGE_VALUES else "unknown"
    first=None;location=""
    try:
        with Path(path).open("r",errors="replace") as stream:
            for idx,line in enumerate(stream):
                if idx>=20000:break
                line=re.sub(r"\x1b\[[0-9;]*[A-Za-z]","",line[:2000]).strip()
                if first is not None:
                    if line.startswith("at:"):
                        match=_LOCATION.search(line)
                        if match:location=match.group(1)
                    break
                marker=_MARKER.fullmatch(line)
                if marker:stage=marker.group(1);continue
                if _CONCRETE.search(line):
                    first=line[:500]
                    match=_LOCATION.search(line)
                    if match:location=match.group(1)
    except OSError:return None
    if not first:return None
    low=first.lower()
    if "scope_blocked" in low or "locked game source changed" in low or "unexpected file in locked" in low or "scope" in low and default_stage=="scope":kind="scope";stage="scope"
    elif "parse error" in low or "indented block" in low:kind="gdscript_parse";stage="syntax"
    elif re.search(r"(?:resource|res://|dependency|preload|load).*(?:missing|not found|does not exist|could not|failed|cannot)",low) or "failed loading resource" in low:kind="missing_resource"
    elif re.search(r"apksigner|zipalign|certificate|signature|sha.?256|signing",low):kind="signature";stage="sign"
    elif re.search(r"curl:|connection|network|http |timed out|timeout:",low):kind="network"
    elif stage=="android_export" or re.search(r"\bexport\b|android.*(?:apk|sdk)",low):kind="build_export";stage="android_export"
    elif re.search(r"runtime|script error|crash|assertionerror",low):kind="runtime"
    elif re.search(r"permission denied|no such file|not installed|toolchain|not found|command failed",low):kind="toolchain"
    else:kind="unknown"
    # Canonicalize location line numbers, volatile IDs, credentials, URLs,
    # quoted fragments and absolute paths. Only the hash is persisted.
    canonical=re.sub(r"https?://\S+","<url>",low)
    canonical=re.sub(r"(?i)(?:bearer|token|password|api[_ -]?key)\s*[:= ]\s*\S+","<secret>",canonical)
    canonical=re.sub(r'["\x27]([^"\x27]{0,400})["\x27]',lambda m:m.group(1) if re.fullmatch(r'[a-z_][a-z0-9_]{0,60}|res://[a-z0-9_./-]{1,160}',m.group(1)) else '<quoted>',canonical)
    canonical=re.sub(r"\b[0-9a-f]{16,}\b","<id>",canonical)
    canonical=re.sub(r"(?<![A-Za-z0-9])/(?:[^\s:]+/)*[^\s:]+","<path>",canonical)
    canonical=re.sub(r"\b\d+\b","<n>",canonical)
    canonical=" ".join(canonical.split())
    signature=hashlib.sha256(("demirgame-error-v1\0"+stage+"\0"+kind+"\0"+location+"\0"+canonical).encode()).hexdigest()
    return {"fingerprint":signature,"stopped_step":stage,"error_kind":kind}

def known_errors(raw):
    if not isinstance(raw,str) or len(raw)>4000:return set()
    try:values=json.loads(raw or "[]")
    except ValueError:return set()
    if not isinstance(values,list) or len(values)>50 or any(not isinstance(x,str) or not _KNOWN_HASH.fullmatch(x) for x in values):return set()
    return set(values)

def lookup_known_error(env,job,run,fingerprint):
    # A bounded dispatch snapshot works even when the runner callback is blocked.
    # For older than the snapshot, attempt an authenticated exact read; a failed
    # connection never becomes a false repeated-error assertion.
    token=env.get("GDA_CANCEL_TOKEN","")
    if not token:return False
    import urllib.request,urllib.error
    from .progress import WORKER,PAGES,NoRedirect
    origin=(env.get("PANEL_URL") or WORKER).rstrip("/")
    if origin not in (WORKER,PAGES):return False
    opener=urllib.request.build_opener(NoRedirect)
    body=json.dumps({"job_id":job,"run_id":run,"fingerprint":fingerprint}).encode()
    for base in (origin,PAGES if origin==WORKER else WORKER):
        try:
            req=urllib.request.Request(base+"/api/runner/error-fingerprint",data=body,headers={"Authorization":"Bearer "+token,"Content-Type":"application/json","User-Agent":"DemirGame-ErrorMemory/1"})
            with opener.open(req,timeout=6) as response:r=json.loads(response.read(1024))
            return r=={"recognized":True,"reason":"same_error_seen"}
        except (OSError,ValueError):continue
    return False

def capture_first(path,receipt_path,default_stage,known,env=None):
    """Save one immutable first real error and return whether it was seen earlier."""
    env=os.environ if env is None else env
    receipt_path=Path(receipt_path)
    if receipt_path.exists():
        saved=json.loads(receipt_path.read_text())
        return bool(saved.get("repeat"))
    result=error_signature(path,default_stage)
    if result is None:return False
    job=env.get("JOB_ID","");run=env.get("GITHUB_RUN_ID","");attempt=env.get("GITHUB_RUN_ATTEMPT","")
    if not _UUID.fullmatch(job) or not re.fullmatch(r"[1-9][0-9]{0,19}",run) or not re.fullmatch(r"[1-9][0-9]{0,3}",attempt):return False
    # Unknown causes are remembered for audit but never used for early stopping.
    repeat=result["error_kind"]!="unknown" and (result["fingerprint"] in known_errors(known) or lookup_known_error(env,job,run,result["fingerprint"]))
    receipt={"schema":1,"job_id":job,"run_id":run,"run_attempt":int(attempt),**result,"repeat":repeat}
    receipt_path.parent.mkdir(parents=True,exist_ok=True)
    with receipt_path.open("x") as out:json.dump(receipt,out,sort_keys=True)
    print("First real error fingerprint recorded; stage="+result["stopped_step"]+" kind="+result["error_kind"]+" repeated="+str(repeat).lower())
    return repeat

if __name__=="__main__":
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument("log");parser.add_argument("receipt");parser.add_argument("--stage",default="build",choices=sorted(_STAGE_VALUES))
    args=parser.parse_args()
    sys.exit(10 if capture_first(args.log,args.receipt,args.stage,os.environ.get("GDA_KNOWN_ERRORS","[]")) else 0)
