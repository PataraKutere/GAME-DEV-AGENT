import re
from pathlib import Path

def allowed(path):
    p=Path(path)
    return (not p.is_absolute() and len(p.parts)>=2 and p.parts[0]=="src"
            and all(re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*",part) for part in p.parts)
            and p.suffix in {".js",".ts",".gd",".css",".json"})

def resolve(root,path):
    if not allowed(path): raise ValueError("Forbidden path: "+path)
    p=root/path
    if any(q.is_symlink() for q in [p,*p.parents] if q!=root.parent):
        raise ValueError("Symlink rejected")
    if not p.resolve().is_relative_to(root.resolve()): raise ValueError("Path escape")
    return p

def tree(root):
    return sorted(p.relative_to(root).as_posix() for p in root.rglob("*")
                  if p.is_file() and not p.is_symlink() and allowed(p.relative_to(root).as_posix()))[:120]

def collect(root, paths, limit=24000):
    data={}
    remaining=limit
    for path in paths:
        p=resolve(root,path)
        if p.exists():
            if p.stat().st_size>remaining: raise ValueError("Context limit; split task")
            content=p.read_text()
            if len(content)>remaining: raise ValueError("Context limit; split task")
            data[path]=content
            remaining-=len(content)
    return {"tree":tree(root),"files":data}
