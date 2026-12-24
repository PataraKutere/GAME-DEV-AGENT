"""Build a bounded quality receipt only from trusted GitHub step outcomes."""
import json
import os
import re
from pathlib import Path


def receipt(env):
    job = env.get("JOB_ID", "")
    rid = env.get("GITHUB_RUN_ID", "")
    attempt = env.get("GITHUB_RUN_ATTEMPT", "")
    if not re.fullmatch(r"[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}", job) or not re.fullmatch(r"[1-9][0-9]{0,19}", rid) or not re.fullmatch(r"[1-9][0-9]{0,3}", attempt):
        return None
    if env.get("ENGINE") != "godot" or env.get("QUOTA_DEFERRED") != "false" or env.get("RESUME_MODE") == "rebuild":
        return None
    if job in {"51541173-2920-4000-8000-000000000006", "51523132-2930-4000-8000-000000000005"}:
        return None
    generate, verify, gate = (env.get(k) for k in ("GENERATE", "VERIFY", "GREEN_GATE"))
    vals = [env.get(k, "") for k in ("QUALITY_BUILDS", "QUALITY_REPAIRS", "QUALITY_EARLY_STOP")]
    if generate == "failure" and verify == "skipped" and gate == "skipped" and vals == ["", "", ""]:
        # GitHub will independently prove generation actually failed during the
        # scoped generation or verification step. No build/repair loop ran.
        builds, repairs, early = 0, 0, 0
    elif generate == "success" and verify in ("success", "failure") and gate in ("success", "failure", "skipped"):
        # A failed/missing instrumentation step is unknown, not zero.
        if any(not re.fullmatch("[0-4]", v) for v in vals):
            return None
        builds, repairs, early = map(int, vals)
        if not (1 <= builds <= 4 and builds - 1 <= repairs <= builds and early in (0, 1)):
            return None
    else:
        return None
    if early and (builds != 1 or repairs != 0 or verify != "failure"):
        return None
    return {"schema": 1, "job_id": job, "run_id": rid, "run_attempt": int(attempt),
            "build_attempts": builds, "repairs": repairs, "early_stop": bool(early)}


if __name__ == "__main__":
    result = receipt(os.environ)
    if result is not None:
        Path("quality-metrics-receipt.json").write_text(json.dumps(result, separators=(",", ":"), sort_keys=True))
        print("Trusted quality measurement receipt recorded.")
    else:
        print("Quality measurement unavailable; no sample fabricated.")
