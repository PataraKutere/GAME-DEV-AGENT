import subprocess, json
from .context import resolve
from .context import tree

def verify(root, engine):
    """Static gate only in AI job. Runtime must happen separately without secrets."""
    if engine not in {"godot","canvas","three"}: return False,"Unknown engine"
    for path in tree(root):
        if path.endswith(".json"):
            try: json.loads(resolve(root,path).read_text())
            except (ValueError, OSError) as e: return False, f"{path}: {e}"
    if engine=="godot":
        # Never execute generated GDScript in a secret-bearing job.
        return True, "Godot scope gate only; script/runtime/export pending."
    for path in tree(root):
        if path.endswith(".js"):
            r=subprocess.run(["node","--check",path],cwd=root,capture_output=True,text=True,timeout=20)
            if r.returncode: return False,(r.stderr+r.stdout)[-6000:]
    return True,"JavaScript syntax passed; runtime pending."
