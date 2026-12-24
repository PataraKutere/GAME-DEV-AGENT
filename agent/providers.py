"""Free-tier provider adapters. No automatic paid fallback."""
import json, os, time, urllib.request, urllib.error

class TransientProviderError(RuntimeError):
    pass

class QuotaDeferred(RuntimeError):
    def __init__(self,message,reason="unknown"):
        super().__init__(message)
        self.reason=reason if reason in ("local_cpu_budget","free_model_budget","remote_quota") else "unknown"

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def http_open(req,timeout):
    # Credentials may only be sent to the explicitly selected provider host.
    return urllib.request.build_opener(NoRedirect).open(req,timeout=timeout)

def free_quota_status(key):
    if not key: return {"state":"not_configured"}
    req=urllib.request.Request("https://openrouter.ai/api/v1/key",headers={"Authorization":"Bearer "+key,"User-Agent":"GameDevAgent/1.0","Accept":"application/json"})
    try:
        with http_open(req,15) as response:
            data=json.load(response).get("data")
        if not isinstance(data,dict):return {"state":"invalid_metadata"}
        counter=data.get("free_model_daily_requests")
        if not isinstance(counter,dict):return {"state":"counter_not_reported"}
        remaining=counter.get("remaining")
        if type(remaining)!=int or remaining<0:return {"state":"counter_not_reported"}
        return {"state":"known","remaining":remaining}
    except urllib.error.HTTPError as exc:
        return {"state":"http_error","status":int(exc.code)}
    except OSError:
        return {"state":"network_unavailable"}
    except (ValueError,KeyError,TypeError,AttributeError):
        return {"state":"invalid_metadata"}

def free_remaining(key):
    status=free_quota_status(key)
    return status.get("remaining") if status["state"]=="known" else None

class Provider:
    def __init__(self, name, planner, coder):
        if not all(isinstance(m,str) and m.strip() for m in (planner,coder)):
            raise ValueError("Both model identifiers are required")
        if name in ("gemini","nvidia") and os.getenv(name.upper()+"_FREE_ONLY")!="1":
            raise ValueError("Explicit free-only account confirmation required")
        self.name, self.models = name, {"plan": planner, "code": coder}
        self.url, key = {
            "gemini": ("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", "GEMINI_API_KEY"),
            "openrouter": ("https://openrouter.ai/api/v1/chat/completions", "OPENROUTER_API_KEY"),
            "nvidia": ("https://integrate.api.nvidia.com/v1/chat/completions", "NVIDIA_API_KEY"),
            "ollama": ("http://127.0.0.1:11434/v1/chat/completions", None),
        }[name]
        if name == "openrouter" and not all(m.endswith(":free") or m == "openrouter/free" for m in self.models.values()):
            raise ValueError("OpenRouter requires explicit :free models")
        self.key = os.getenv(key, "") if key else ""
        if key and not self.key:
            raise ValueError(f"Missing {key}")
        self.calls = 0
        self.timeout = 120
        self.response_metadata = []

    def ask(self, role, system, prompt, schema=None):
        if self.calls >= 25:
            raise RuntimeError("AI call limit reached")
        self.calls += 1
        body = {"model": self.models[role], "messages": [
            {"role":"system","content":system}, {"role":"user","content":prompt}],
            "temperature":0.1, "max_tokens":8192 if role=="code" else 4096, "stream":False}
        if self.name == "openrouter":
            body["reasoning"] = {"enabled": False}
            body["provider"] = {"max_price":{"prompt":0,"completion":0,"request":0}}
        headers = {"Content-Type":"application/json","User-Agent":"GameDevAgent/1.0","Accept":"application/json"}
        if self.key: headers["Authorization"] = "Bearer " + self.key
        req = urllib.request.Request(self.url, json.dumps(body).encode(), headers, method="POST")
        try:
            with http_open(req,self.timeout) as res:
                result=json.load(res)
        except urllib.error.HTTPError as e:
            if e.code in (408, 429, 500, 502, 503, 504):
                raise TransientProviderError(f"Provider HTTP {e.code}") from None
            raise RuntimeError(f"Provider HTTP {e.code}; stopped, no paid fallback") from None
        model=result.get("model")
        usage=result.get("usage")
        cost=usage.get("cost") if isinstance(usage,dict) else None
        if isinstance(model,str) and len(model)<=160:
            self.response_metadata.append({"role":role,"model":model,"cost":cost if type(cost) in (int,float) else None})
        choice=result["choices"][0]
        if choice.get("finish_reason")=="length": raise ValueError("Truncated model response; use smaller edits")
        content=choice["message"]["content"]
        if not isinstance(content,str) or not content.strip(): raise ValueError("Empty model response")
        return content

class ModelRouter:
    """Select explicitly configured free providers; never infer paid eligibility."""
    def __init__(self, explicit_openrouter=None):
        self.providers = []
        if explicit_openrouter is not None:
            self.providers.append(explicit_openrouter)
        for name in (() if explicit_openrouter is not None else ('openrouter', 'gemini', 'nvidia')):
            prefix = name.upper()
            if name != 'openrouter' and os.getenv(prefix + '_FREE_ONLY') != '1':
                continue
            planner = os.getenv(prefix + '_PLANNER_MODEL')
            coder = os.getenv(prefix + '_CODER_MODEL')
            if name == "openrouter":
                planner = planner or "openrouter/free"
                coder = coder or "openrouter/free"
            if not planner or not coder:
                continue
            try:
                self.providers.append(Provider(name, planner, coder))
            except ValueError:
                continue
        if explicit_openrouter is None and os.getenv("OPENROUTER_API_KEY"):
            for model in os.getenv("OPENROUTER_FREE_FALLBACK_MODELS", "").split(",")[:3]:
                model = model.strip()
                if not model or not model.endswith(":free"):
                    continue
                if any(p.name == "openrouter" and p.models == {"plan":model,"code":model} for p in self.providers):
                    continue
                self.providers.append(Provider("openrouter", model, model))
        # An explicitly prepared, checksum-pinned local model is the last free fallback.
        # Never download models or use an external inference endpoint implicitly here.
        if os.getenv("GDA_LOCAL_MODEL_PATH"):
            from .local_cpu import LocalCpuProvider
            try:
                self.providers.append(LocalCpuProvider(os.environ["GDA_LOCAL_MODEL_PATH"]))
            except (ValueError, OSError):
                pass
        if not self.providers:
            raise ValueError('No explicitly configured free AI provider')
        self.calls = 0
        self.remote_calls = 0
        from .runner_window import trusted_deadline
        self.runner_deadline=trusted_deadline()
        self.response_metadata = []

    def _cached_free_remaining(self, key):
        # Same OpenRouter account across configured free models. Keep the
        # conservative remaining counter per job; refresh only after its TTL.
        import time
        now=time.monotonic()
        cached=getattr(self,"_free_snapshot",None)
        if cached is None or now-cached[0]>=45:
            cached=(now,free_remaining(key))
            self._free_snapshot=cached
        return cached[1]

    def _consume_free_request(self, quota):
        if quota is not None:
            quota=max(0,quota-1)
            self._free_snapshot=(self._free_snapshot[0],quota)
        return quota

    def ask(self, role, system, prompt, schema=None):
        failures = []
        deferred = False
        quota_checked = False
        quota = None
        incomplete = False
        local_problem = None
        continuous=getattr(self,"runner_deadline",None) is not None
        for provider in self.providers:
            local=getattr(provider,"name",None)=="local_cpu"
            if continuous and not local and self.remote_calls>=25 and getattr(provider,"name",None)!="openrouter":
                deferred=True
                continue
            if getattr(provider, 'name', None) == 'openrouter':
                if not quota_checked:
                    quota = self._cached_free_remaining(provider.key)
                    quota_checked = True
                if quota == 0:
                    deferred = True
                    failures.append('OpenRouter daily free quota exhausted')
                    continue
            for attempt in range(2):
                if continuous:
                    if time.monotonic()>=self.runner_deadline:
                        raise QuotaDeferred("Public runner checkpoint deadline reached","local_cpu_budget")
                    if not local and self.remote_calls>=25 and not (getattr(provider,"name",None)=="openrouter" and quota is not None and quota>0):
                        deferred=True
                        break
                elif self.calls >= 25:
                    raise QuotaDeferred('Per-run free router call budget exhausted; preserve checkpoint','free_model_budget')
                if quota == 0 and getattr(provider, 'name', None) == 'openrouter':
                    deferred = True
                    break
                self.calls += 1
                if continuous and not local:self.remote_calls+=1
                if quota is not None and getattr(provider, 'name', None) == 'openrouter':
                    quota = self._consume_free_request(quota)
                try:
                    prior=getattr(provider,"response_metadata",None)
                    count=len(prior) if isinstance(prior,list) else 0
                    answer=provider.ask(role, system, prompt, schema=schema) if schema is not None and getattr(provider,"name",None)=="local_cpu" else provider.ask(role, system, prompt)
                    receipts=getattr(provider,"response_metadata",None)
                    if isinstance(receipts,list) and len(receipts)>count:
                        receipt=receipts[-1]
                        provider_name=getattr(provider,"name",None)
                        if isinstance(receipt,dict) and provider_name in ("openrouter","gemini","nvidia","ollama","local_cpu"):
                            if not hasattr(self,"response_metadata"): self.response_metadata=[]
                            self.response_metadata.append({**{k:receipt[k] for k in ("role","model","cost","local") if k in receipt},"provider":provider_name})
                    return answer
                except (TransientProviderError, OSError) as exc:
                    failures.append(str(exc) if isinstance(exc, TransientProviderError) else type(exc).__name__)
                    if getattr(provider,"name",None)=="openrouter" and isinstance(exc,TransientProviderError) and "429" in str(exc):
                        # A real throttling response is a signal to switch free
                        # providers, not burn repeated requests on the same account.
                        self._free_snapshot=(time.monotonic(),0)
                        quota=0;deferred=True
                        break
                    if attempt == 0 and (continuous and (local or self.remote_calls<25) or not continuous and self.calls<25):
                        time.sleep(2)
                        continue
                    break
                except (RuntimeError, ValueError, KeyError, IndexError) as exc:
                    # Preserve only classified, bounded local/model errors. Raw provider
                    # responses may contain credentials or request data.
                    message=str(exc).lower()
                    if "truncat" in message or "context too large" in message or "context limit" in message:
                        incomplete=True
                    if getattr(provider,"name",None)=="local_cpu":
                        if "call budget exhausted" in message or "time budget exhausted" in message:
                            local_problem="Local CPU work budget exhausted; preserve checkpoint"
                        elif "runtime not installed" in message:
                            local_problem="Local CPU runtime not installed"
                    failures.append(type(exc).__name__)
                    break
        if local_problem and "work budget exhausted" in local_problem:
            # A prior truncated remote answer must not hide actual exhausted
            # local compute; the saved task may safely resume on another run.
            raise QuotaDeferred(local_problem,"local_cpu_budget")
        if incomplete:
            # Do not mislabel a model response-size problem as remote quota.
            # The orchestrator can now split the task or shrink source context.
            raise RuntimeError("Model response truncated or context too large; split task")
        if local_problem:raise RuntimeError(local_problem)
        if deferred:
            local_attempted=any(getattr(p,"name",None)=="local_cpu" for p in self.providers)
            reason="; local CPU fallback did not complete the request" if local_attempted else "; local CPU fallback not prepared"
            raise QuotaDeferred('Free quota exhausted'+reason+'; checkpoint retained','remote_quota')
        raise RuntimeError('All configured free providers unavailable: ' + ', '.join(failures))


def select_provider(name, planner, coder):
    if name=="auto":
        return ModelRouter()
    if name=="openrouter" and os.getenv("GDA_LOCAL_MODEL_PATH"):
        # Keep explicitly chosen free remote models; if no key exists, do not
        # accidentally fail before the verified local CPU fallback is available.
        if os.getenv("OPENROUTER_API_KEY"):
            remote=Provider(name,planner or "openrouter/free",coder or "openrouter/free")
            return ModelRouter(explicit_openrouter=remote)
        return ModelRouter()
    return Provider(name,planner,coder)
