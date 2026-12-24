import subprocess, json, os, re
from pathlib import Path
from .context import resolve
from .context import tree

def touch_button_requested(task):
    """Gate explicit movement-button requirements, not unsupported custom gestures."""
    if not isinstance(task,dict):return False
    text=(str(task.get("title",""))+" "+str(task.get("acceptance",""))).casefold()
    return bool(re.search(r"touch(?:screen| screen)?\s*button|dokunmatik\s+(?:düğme|buton|tuş)|ekran\s+tuşu",text)) and bool(re.search(r"move|movement|walk|drive|hareket|yürü|sür",text))

def verify(root, engine, *, existing_missing=None, require_touch=False):
    """Static scope and optional isolated compiler plus early runtime; APK remains separate."""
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
                r=subprocess.run(["bash",str(script),str(root),binary],capture_output=True,text=True,timeout=120)
            except (OSError,subprocess.TimeoutExpired):
                return False,"Isolated Godot compiler failed or timed out; no patch accepted"
            log=r.stdout+"\n"+r.stderr
            if r.returncode or "PASS isolated Godot compiler per-patch check" not in log or "PASS isolated Godot runtime per-patch check" not in log:
                from tempfile import NamedTemporaryFile
                from .diagnostics import first_build_error
                # Only the first compiler error and location go back to the model.
                # A setup failure is a separate failure, never a guessed repair.
                with NamedTemporaryFile(mode="w+",encoding="utf-8") as stream:
                    stream.write(log[:100000]);stream.flush()
                    detail=first_build_error(stream.name)
                if detail=="Build failed without a concrete compiler diagnostic.":
                    tool_error=next((line.strip()[:500] for line in log.splitlines() if re.match(r"^(?:bash|install|sudo|unshare|setpriv|cp|timeout|realpath|mktemp):",line.strip())),None)
                    if tool_error:detail=tool_error
                return False,("Isolated Godot runtime: " if "GDA_TRUSTED_STAGE=smoke" in log else "Isolated Godot compiler: ")+detail
            if require_touch:
                from .creator3d import validate_touch
                try:
                    observed=[json.loads(line.removeprefix("GDA_CREATOR3D_PROBE ")) for line in log.splitlines() if line.startswith("GDA_CREATOR3D_PROBE ")]
                    touches=[json.loads(line.removeprefix("GDA_CREATOR3D_TOUCH ")) for line in log.splitlines() if line.startswith("GDA_CREATOR3D_TOUCH ")]
                    if len(observed)!=1 or len(touches)!=1 or validate_touch(touches[0],observed[0]["action"])["status"]!="observed":
                        raise ValueError("touch button did not cause measured movement")
                except (ValueError,KeyError,TypeError):
                    return False,"Isolated Godot runtime: requested movement touch button failed actual screen-touch input. Add a visible TouchScreenButton with a texture or shape and bind it to the same registered movement action as keyboard input."
            return True,"Godot actual isolated compiler and movement/camera runtime passed"+("; screen-touch movement passed" if require_touch else "")+"; independent final runtime/export pending."
        return True, "Godot static resource and scope checks passed; runtime/export pending." if not missing else "Pre-existing resource gaps remain; final static gate pending."
    for path in tree(root):
        if path.endswith(".js"):
            r=subprocess.run(["node","--check",path],cwd=root,capture_output=True,text=True,timeout=20)
            if r.returncode: return False,(r.stderr+r.stdout)[-6000:]
    return True,"JavaScript syntax passed; runtime pending."
