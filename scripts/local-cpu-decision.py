"""Decide whether scarce remote free quota warrants preparing the local CPU model."""
import os
from agent.providers import free_quota_status

def local_needed(status, mode="auto", optout=""):
    if optout=="0" or mode not in ("auto","openrouter"):
        return False
    return status.get("state")!="known" or status.get("remaining",0)<4

def main():
    status=free_quota_status(os.environ.get("OPENROUTER_API_KEY",""))
    enabled=local_needed(status,os.environ.get("PROVIDER","auto"),os.environ.get("LOCAL_CPU_AI",""))
    with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as stream:
        stream.write("prepare="+str(enabled).lower()+"\n")
    print("Local CPU preparation:", "needed" if enabled else "not needed", "(remote free quota state:",status["state"]+"; opt-out:",os.environ.get("LOCAL_CPU_AI","").strip()=="0","; provider:",os.environ.get("PROVIDER","auto")+")")
if __name__=="__main__":main()
