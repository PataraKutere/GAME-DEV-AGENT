import subprocess, json, os, re
from pathlib import Path
from .context import resolve
from .context import tree

def verify(root, engine, *, existing_missing=None):
    """Static scope and optional isolated real compiler; runtime remains separate."""
    if engine not in {"godot","canvas","three"}: return False,"Unknown engine"
    for path in tree(root):
        if path.endswith(".json"):
            try: json.loads(resolve(root,path).read_text())
            except (ValueError, OSError) as e: return False, f"{path}: {e}"
    if engine=="godot":
        # Never execute generated GDScript in a secret-bearing job.
        from .godot_resources import missing_dependencies, describe
        missing=missing_dependencies(root)
        new=missing if existing_missing is None else missing-existing_missing
        if new:
            return False, describe(new)+"\nUse existing resources, create the referenced source under src/ in this task, or construct nodes in code."
        from .creator3d import is_creator
        if os.environ.get("GDA_CREATOR_PARSE_GATE")=="1" and is_creator(root):
            binary=os.environ.get("GDA_CREATOR_CHECK_ENGINE","")
            script=Path(__file__).resolve().parents[1]/"scripts/godot-check-isolated.sh"
            if not binary:return False,"Isolated Godot compiler not prepared"
            try:
                r=subprocess.run(["bash",str(script),str(root),binary],capture_output=True,text=True,timeout=90)
            except (OSError,subprocess.TimeoutExpired):
                return False,"Isolated Godot compiler failed or timed out; no patch accepted"
            log=r.stdout+"\n"+r.stderr
            if r.returncode or "PASS isolated Godot compiler per-patch check" not in log:
                from tempfile import NamedTemporaryFile
                from .diagnostics import first_build_error
                # Only the first compiler error and location go back to the model.
                # A setup failure is a separate failure, never a guessed repair.
                with NamedTemporaryFile(mode="w+",encoding="utf-8") as stream:
                    stream.write(log[-100000:]);stream.flush()
                    detail=first_build_error(stream.name)
                return False,"Isolated Godot compiler: "+detail
            return True,"Godot static scope and actual isolated compiler passed; runtime/export pending."
        return True, "Godot static resource and scope checks passed; runtime/export pending." if not missing else "Pre-existing resource gaps remain; final static gate pending."
    for path in tree(root):
        if path.endswith(".js"):
            r=subprocess.run(["node","--check",path],cwd=root,capture_output=True,text=True,timeout=20)
            if r.returncode: return False,(r.stderr+r.stdout)[-6000:]
    return True,"JavaScript syntax passed; runtime pending."
