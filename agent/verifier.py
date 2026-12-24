import subprocess, json
from .context import resolve
from .context import tree

def verify(root, engine, *, existing_missing=None):
    """Static gate only in AI job. Runtime must happen separately without secrets."""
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
        return True, "Godot static resource and scope checks passed; runtime/export pending." if not missing else "Pre-existing resource gaps remain; final static gate pending."
    for path in tree(root):
        if path.endswith(".js"):
            r=subprocess.run(["node","--check",path],cwd=root,capture_output=True,text=True,timeout=20)
            if r.returncode: return False,(r.stderr+r.stdout)[-6000:]
    return True,"JavaScript syntax passed; runtime pending."
