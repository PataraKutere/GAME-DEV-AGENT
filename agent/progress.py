"""Bounded private runner progress. Never sends code, prompts, credentials in data or fake percentages."""
import json,os,re,time,urllib.error,urllib.request,uuid

WORKER="https://game-dev-agent.28berat28.workers.dev"
PAGES="https://game-dev-agent.pages.dev"
MAX_PROGRESS_SEQ=512 # 64 source tasks plus three attempts and batch transitions
PHASES={"planning","planned","coding","task_pass","split","paused","failed","review","review_correction","generation_done"}

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):return None

class Progress:
    def __init__(self,job_id,run_id,token,origin=WORKER,opener=None):
        if str(uuid.UUID(job_id))!=job_id.lower() or not re.fullmatch(r"\d{1,20}",run_id) or origin not in (WORKER,PAGES):
            raise ValueError("Invalid progress callback identity")
        self.job_id,self.run_id,self.token=job_id,run_id,token
        self.origins=[origin,PAGES if origin==WORKER else WORKER]
        self.opener=opener or urllib.request.build_opener(NoRedirect)
        self.seq=0;self.cooldown=0;self.last=None

    @classmethod
    def from_env(cls,env=None):
        env=os.environ if env is None else env
        token=env.get("GDA_PROGRESS_TOKEN","")
        if not token:return None
        try:return cls(env.get("JOB_ID",""),env.get("GITHUB_RUN_ID",""),token,(env.get("PANEL_URL") or WORKER).rstrip("/"))
        except (ValueError,AttributeError):return None

    def emit(self,phase,planned,completed,title="",attempt=0):
        # No callback failures may abort or slow the model loop unboundedly.
        if phase not in PHASES or type(planned)!=int or type(completed)!=int or not 0<=completed<=planned<=64 or type(attempt)!=int or not 0<=attempt<=3:return
        if not isinstance(title,str):title=""
        title=re.sub(r"[\x00-\x1f\x7f]"," ",title)[:100]
        state=(phase,planned,completed,title,attempt)
        if self.seq>=MAX_PROGRESS_SEQ or state==self.last or time.monotonic()<self.cooldown:return
        self.seq+=1;self.last=state
        data={"id":self.job_id,"run_id":self.run_id,"seq":self.seq,"phase":phase,"planned":planned,"completed":completed,"title":title,"attempt":attempt}
        payload=json.dumps(data,ensure_ascii=False).encode()
        for origin in self.origins:
            req=urllib.request.Request(origin+"/api/runner/progress",data=payload,headers={"Authorization":"Bearer "+self.token,"Content-Type":"application/json","User-Agent":"GameDevAgent-Progress/1.0"})
            try:
                with self.opener.open(req,timeout=5) as reply:
                    response=json.loads(reply.read(2048))
                    if type(response.get("updated"))is int and response["updated"] in (0,1):return
            except urllib.error.HTTPError as e:
                if e.code in (400,401,409) and e.headers and e.headers.get("X-GDA-Response")=="1":break
                if e.code not in (403,404,429,500,502,503,504):break
            except (OSError,ValueError):pass
        self.cooldown=time.monotonic()+120
