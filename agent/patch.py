import difflib, subprocess
from .context import resolve

def apply_blocks(root, edits, scope):
    """Exact, unique block replacement; git apply validates the resulting unified diff."""
    if not isinstance(edits,list) or not 1<=len(edits)<=12: raise ValueError("Invalid edits")
    # git apply from a nested working directory can silently skip all hunks.
    from pathlib import Path
    root=Path(root).resolve()
    top=subprocess.run(["git","rev-parse","--show-toplevel"],cwd=root,capture_output=True,text=True)
    if top.returncode==0 and Path(top.stdout.strip()).resolve()!=root:
        raise ValueError("Game source must be isolated from its parent Git workspace")
    from .green2d import is_locked, CONFIG
    from . import creator3d
    if creator3d.is_creator(root):
        creator3d.validate(root,creator3d.VERSION)
        if any(not isinstance(edit,dict) or not isinstance(edit.get("path"),str) or not creator3d.permitted_source(edit["path"]) for edit in edits):
            raise ValueError("SCOPE_BLOCKED: Creator3D permits only approved src/ code/resources")
    elif is_locked(root) and any(not isinstance(edit,dict) or edit.get("path")!=CONFIG for edit in edits):
        raise ValueError("SCOPE_BLOCKED: locked source permits only "+CONFIG)
    originals, updates = {}, {}
    for edit in edits:
        if not isinstance(edit, dict) or set(edit) != {"path","old","new"}: raise ValueError("Invalid edit schema")
        path, old, new = (edit[k] for k in ("path","old","new"))
        if not isinstance(path,str): raise ValueError("Invalid path")
        if path not in scope: raise ValueError("Outside task scope")
        p=resolve(root,path)
        if not isinstance(old,str) or not isinstance(new,str) or len(new)>16000: raise ValueError("Invalid block")
        if path not in originals: originals[path]=p.read_text() if p.exists() else None
        current=updates.get(path,originals[path])
        if current is None:
            if old!="" or not new: raise ValueError("Bad new file")
            updated=new
        else:
            if not old or current.count(old)!=1: raise ValueError("Block missing or ambiguous")
            updated=current.replace(old,new,1)
        if not updated.endswith("\n"): updated+="\n"
        if len(updated)>40000: raise ValueError("File too large")
        updates[path]=updated
    # Use Git itself to calculate exact patches, including no-final-newline markers.
    import tempfile
    with tempfile.TemporaryDirectory() as temp:
        from pathlib import Path
        t=Path(temp)
        subprocess.run(["git","init","-q",str(t)],check=True,capture_output=True)
        for path, original in originals.items():
            if original is not None:
                p=t/path;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(original)
        subprocess.run(["git","-C",str(t),"add","."],check=True)
        for path, updated in updates.items():
            p=t/path;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(updated)
        subprocess.run(["git","-C",str(t),"add","-N","."],check=True)
        patch=subprocess.check_output(["git","-C",str(t),"diff","--binary"])
    if not patch: raise ValueError("No changes")
    for args in (["--check"],[]):
        r=subprocess.run(["git","apply",*args,"-"],cwd=root,input=patch,capture_output=True)
        if r.returncode: raise ValueError(r.stderr.decode(errors="replace"))
    for name,expected in updates.items():
        actual=resolve(root,name)
        if not actual.is_file() or actual.read_text()!=expected:
            raise ValueError("Git reported success but exact source postcondition failed")
    return patch.decode(errors="replace")

def resolve_indexed_edits(edits, blocks):
    """Turn model-chosen block IDs into exact, tool-owned old source text."""
    if not isinstance(edits,list) or not edits or len(edits)>12: raise ValueError("Invalid indexed edits")
    result=[];seen=set()
    for edit in edits:
        if not isinstance(edit,dict) or set(edit)!={"block","new"}: raise ValueError("Invalid indexed edit schema")
        block=edit["block"]
        if not isinstance(block,str) or block not in blocks or block in seen: raise ValueError("Unknown or repeated source block ID")
        if not isinstance(edit["new"],str) or not edit["new"].strip(): raise ValueError("Empty indexed replacement")
        seen.add(block)
        source=blocks[block]
        result.append({"path":source["path"],"old":source["old"],"new":edit["new"]})
    return result
