"""Trusted public-runner deadline; no paid-service or unbounded stalled work."""
import os,time

# GitHub's documented hosted job maximum is six hours. The workflow records
# its own start and reserves time before that hard expiry to archive progress.
MAX_WINDOW_SECONDS=6*3600

def trusted_deadline(env=None, *, wall=None, monotonic=None):
    env=os.environ if env is None else env
    if env.get("GITHUB_ACTIONS")!="true" or env.get("GDA_PROGRESS_WINDOW")!="1" or env.get("GDA_TEMPLATE_PROFILE")!="creator3d":
        return None
    raw=env.get("GDA_RUNNER_DEADLINE_EPOCH","")
    if not raw.isascii() or not raw.isdigit() or len(raw)>12:return None
    wall=time.time() if wall is None else wall
    monotonic=time.monotonic() if monotonic is None else monotonic
    remaining=int(raw)-wall
    if remaining>MAX_WINDOW_SECONDS:return None
    return monotonic+remaining
