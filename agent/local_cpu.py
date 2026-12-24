"""Optional, keyless CPU inference on a standard runner; no inference service or billing."""
import hashlib
import os
import time
from .runner_window import trusted_deadline
import signal
import threading
from pathlib import Path

MODEL = "Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF:Q4_K_M"
MODEL_SHA256 = "cc324af070c2ecbfd324a30884d2f951a7ff756aba85cb811a6ec436933bb046"
MODEL_7B = "Qwen/Qwen2.5-Coder-7B-Instruct-GGUF:Q4_K_M"
MODEL_7B_SHA256 = "509287f78cb4d4cf6b3843734733b914b2c158e43e22a7f4bf5e963800894d3c"
CONTEXT = 8192
CALL_LIMIT = 8
TOTAL_SECONDS = 600
CREATOR_SECONDS = 900
CREATOR_CALL_LIMIT = 12
CREATOR_RESPONSE_SECONDS = 210
TOKEN_STALL_SECONDS = 180

def verify_model(path, variant="1.5b"):
    if variant not in ("1.5b","7b"): raise ValueError("Unsupported local model")
    digest=MODEL_7B_SHA256 if variant=="7b" else MODEL_SHA256
    size_limit=5_100_000_000 if variant=="7b" else 1_500_000_000
    p = Path(path)
    if not p.is_file() or p.stat().st_size > size_limit:
        raise ValueError("Missing or oversized local GGUF model")
    with p.open("rb") as stream:
        if stream.read(4) != b"GGUF":
            raise ValueError("Not a GGUF model")
        stream.seek(0)
        if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
            raise ValueError("Local GGUF checksum mismatch")
    return p

def grammar_safe_schema(schema):
    """Keep structural JSON constraints, avoid native llama grammar stack overflow.

    Long string length bounds expand to hundreds/thousands of nested GBNF
    optionals in the pinned llama.cpp converter. The application validators
    still enforce exact text/patch limits after decoding; token budgets and
    output limits remain unchanged. Never mutate the caller's schema.
    """
    if isinstance(schema,list):
        return [grammar_safe_schema(item) for item in schema]
    if isinstance(schema,dict):
        return {key:grammar_safe_schema(value) for key,value in schema.items()
                if not (schema.get("type")=="string" and key in ("minLength","maxLength"))}
    return schema

class LocalCpuProvider:
    name = "local_cpu"
    models = {"plan": MODEL, "code": MODEL}
    def __init__(self, path, factory=None, variant=None):
        variant=variant or os.environ.get("GDA_LOCAL_MODEL_VARIANT","1.5b")
        self.path=verify_model(path,variant)
        self.model_id=MODEL_7B if variant=="7b" else MODEL
        self.models={"plan":self.model_id,"code":self.model_id}
        self.factory=factory
        self.engine=None
        self.calls=0
        self.response_metadata=[]
        self.started=None
        self.creator=os.environ.get("GDA_TEMPLATE_PROFILE")=="creator3d"
        self.runner_deadline=trusted_deadline()

    def ask(self, role, system, prompt, schema=None):
        if role not in self.models:
            raise ValueError("Unknown local inference role")
        call_limit=CREATOR_CALL_LIMIT if self.creator else CALL_LIMIT
        total=CREATOR_SECONDS if self.creator else TOTAL_SECONDS
        continuous=self.runner_deadline is not None
        if not continuous and self.calls >= call_limit:
            raise RuntimeError("Local CPU call budget exhausted")
        if self.started is None:
            self.started=time.monotonic()
        hard_deadline=self.runner_deadline if continuous else self.started+total
        if time.monotonic() >= hard_deadline:
            raise RuntimeError("Local CPU time budget exhausted")
        # Long contexts cannot be silently cut: incorrect partial source is unsafe.
        if len(system)+len(prompt)>24000:
            raise ValueError("Local CPU context too large; split the task")
        self.calls+=1
        if self.engine is None:
            if self.factory is None:
                try:
                    from llama_cpp import Llama
                except ImportError as exc:
                    raise RuntimeError("Local CPU runtime not installed") from exc
                self.factory=Llama
            self.engine=self.factory(model_path=str(self.path),n_ctx=CONTEXT,n_gpu_layers=0,
                n_threads=max(1,min(4,os.cpu_count() or 1)),verbose=False,seed=42,chat_format="chatml")
        max_tokens=1536 if role=="code" else 1024
        if len(self.engine.tokenize((system+"\n"+prompt).encode())) + max_tokens + 128 > CONTEXT:
            raise ValueError("Local CPU context too large; split the task")
        start=time.monotonic()
        # Stream tokens so the public chat-completion API needs no private
        # stopping-criteria parameter. Always close the iterator on expiry.
        deadline=hard_deadline if continuous else min(hard_deadline,start+(CREATOR_RESPONSE_SECONDS if self.creator else 150))
        options={"response_format":{"type":"json_object","schema":grammar_safe_schema(schema)}} if schema else {}
        # Keep generating while real tokens arrive. A stalled response still
        # gets rejected; the trusted job deadline always takes priority.
        stream=None
        alarm=continuous and threading.current_thread() is threading.main_thread() and hasattr(signal,"setitimer")
        old_handler=None
        last_token=start
        def stalled(_signum,_frame):
            if time.monotonic()>=hard_deadline:raise RuntimeError("Local CPU time budget exhausted")
            raise ValueError("Local CPU response truncated; no token progress")
        def arm():
            if alarm:signal.setitimer(signal.ITIMER_REAL,max(0.01,min(TOKEN_STALL_SECONDS,hard_deadline-time.monotonic())))
        if alarm:
            old_handler=signal.signal(signal.SIGALRM,stalled)
            arm()
        chunks=[]
        reason=None
        try:
            stream=self.engine.create_chat_completion(messages=[{"role":"system","content":system},{"role":"user","content":prompt}],
                max_tokens=max_tokens,temperature=0.0,stream=True,**options)
            for frame in stream:
                now=time.monotonic()
                if now>=hard_deadline:
                    raise RuntimeError("Local CPU time budget exhausted")
                if now>=deadline or continuous and now-last_token>=TOKEN_STALL_SECONDS:
                    raise ValueError("Local CPU response truncated; no token progress")
                received=False
                for choice in frame.get("choices",[]):
                    part=choice.get("delta",{}).get("content")
                    if isinstance(part,str) and part:
                        chunks.append(part);received=True
                    if choice.get("finish_reason"): reason=choice["finish_reason"]
                if received and continuous:
                    last_token=now
                    arm()
        finally:
            if alarm:
                signal.setitimer(signal.ITIMER_REAL,0)
                signal.signal(signal.SIGALRM,old_handler)
            if stream is not None:
                close=getattr(stream,"close",None)
                if close: close()
        now=time.monotonic()
        if now>=hard_deadline:
            raise RuntimeError("Local CPU time budget exhausted")
        if now>=deadline or reason!="stop":
            raise ValueError("Local CPU response truncated; use smaller edits")
        content="".join(chunks)
        if not isinstance(content,str) or not content.strip():
            raise ValueError("Empty local CPU response")
        self.response_metadata.append({"role":role,"model":self.model_id,"cost":0,"local":True})
        return content
