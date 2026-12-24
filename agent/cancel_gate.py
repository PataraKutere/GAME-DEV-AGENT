"""Fail-closed cooperative cancellation at runner work boundaries.

GitHub Actions cancellation remains authoritative for an already running
process. This independent guard prevents another model call, build, or
external publication from starting after an observed cancellation intent.
"""
import json,os,re,urllib.error,urllib.request,uuid
from .progress import WORKER,PAGES,NoRedirect

RESERVED={"51523132-2930-4000-8000-000000000005","51541173-2920-4000-8000-000000000006"}

def check(env=None,opener=None):
    env=os.environ if env is None else env
    if env.get("GDA_CANCEL_ENFORCE")!="1":return
    job=env.get("JOB_ID","")
    if not job or job in RESERVED:return # Explicit legacy manual/diagnostic workflows.
    run=env.get("GITHUB_RUN_ID","");token=env.get("GDA_CANCEL_TOKEN","")
    origin=(env.get("PANEL_URL") or WORKER).rstrip("/")
    try:valid=str(uuid.UUID(job))==job.lower()
    except (ValueError,AttributeError):valid=False
    if not valid or not re.fullmatch(r"\d{1,20}",run) or origin not in (WORKER,PAGES) or not token:
        raise SystemExit("Cancellation preflight unavailable; no new work started")
    opener=opener or urllib.request.build_opener(NoRedirect)
    body=json.dumps({"job_id":job,"run_id":run}).encode()
    for base in (origin,PAGES if origin==WORKER else WORKER):
        request=urllib.request.Request(base+"/api/runner/cancel-intent",data=body,headers={"Authorization":"Bearer "+token,"Content-Type":"application/json","User-Agent":"GameDevAgent-Cancel/1.0"})
        try:
            with opener.open(request,timeout=8) as reply:
                value=json.loads(reply.read(1024))
            if not isinstance(value,dict) or type(value.get("cancel_requested")) is not bool or set(value)!={"cancel_requested"}:break
            if value["cancel_requested"]:raise SystemExit("User cancellation requested; no new work started")
            return
        except urllib.error.HTTPError as e:
            mark=e.headers.get("X-GDA-Response") if e.headers else None
            if mark=="1" and e.code in (400,401,404,409):break
            if e.code not in (403,404,429,500,502,503,504):break
        except (OSError,ValueError,TypeError):continue
    raise SystemExit("Cancellation preflight not verified; no new work started")

class GuardedProvider:
    def __init__(self,provider):
        self._provider=provider
    def __getattr__(self,name):return getattr(self._provider,name)
    def ask(self,*args,**kwargs):
        check()
        return self._provider.ask(*args,**kwargs)

def guard(provider):
    return GuardedProvider(provider) if os.getenv("GDA_CANCEL_ENFORCE")=="1" else provider

if __name__=="__main__":check()
