import re
from pathlib import Path

def allowed(path):
    p=Path(path)
    return (not p.is_absolute() and len(p.parts)>=2 and p.parts[0]=="src"
            and all(re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*",part) for part in p.parts)
            and p.suffix in {".js",".ts",".gd",".css",".json",".tscn",".tres"})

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

def excerpt_context(root, paths, query, limit=10000):
    """Bounded exact source excerpts for long files; never invent or truncate an edit block."""
    if not paths or len(paths)>5 or not 2000<=limit<=24000:
        raise ValueError("Invalid excerpt scope")
    keywords={w.lower() for w in re.findall(r"[\w]+",query,flags=re.UNICODE) if len(w)>=3}
    keywords-=set("the and for with this that only file code from into preserve change existing should when return true false game task error src".split())
    result={"tree":tree(root)[:50],"files":{},"excerpts":{},"missing":[]}
    budget=max(300,limit//len(paths))
    for name in paths:
        p=resolve(root,name)
        if not p.exists():
            result["missing"].append(name);continue
        if p.stat().st_size>512*1024:
            raise ValueError("File too large for bounded source inspection")
        source=p.read_text()
        if len(source.encode())<=budget:
            result["files"][name]=source;continue
        lines=source.splitlines(keepends=True)
        scores=[]
        # Exact identifier matches outrank partial matches; keep the header as a fallback.
        for i,line in enumerate(lines):
            terms={w.lower() for w in re.findall(r"[\w]+",line,flags=re.UNICODE)}
            score=3*len(terms&keywords)
            if score and re.match(r"\s*(func|function|class|def)\b",line): score+=2
            if score: scores.append((score,i))
        # Godot/JS diagnostic path:line anchors take priority over text matches.
        for match in re.finditer(re.escape(Path(name).name)+r":(\d+)",query):
            i=int(match.group(1))-1
            if 0<=i<len(lines): scores.append((100,i))
        centers=[]
        for _,i in sorted(scores,key=lambda x:(-x[0],x[1])):
            if all(abs(i-old)>24 for old in centers): centers.append(i)
            if len(centers)>=4: break
        if not centers: centers=[0]
        # Only complete original lines are returned. Never join disjoint snippets.
        windows=[];remaining=budget
        for center in centers:
            if remaining<100: break
            per=min(remaining,max(300,budget//len(centers)))
            start=max(0,center-8);end=min(len(lines),center+13)
            while start<center and len("".join(lines[start:end]).encode())>per: start+=1
            while end>center+1 and len("".join(lines[start:end]).encode())>per: end-=1
            block="".join(lines[start:end])
            size=len(block.encode())
            if size>remaining or size>per or not block: continue
            windows.append({"start_line":start+1,"end_line":end,"text":block})
            remaining-=size
        if not windows: raise ValueError("No complete source block fits bounded context")
        result["excerpts"][name]=windows
    return result

def enforce_visible_edits(edits, context):
    """Do not allow guessed edits to unobserved portions of an excerpted source file."""
    if not isinstance(edits,list): return
    excerpts=context.get("excerpts",{})
    for edit in edits:
        if not isinstance(edit,dict): continue
        path=edit.get("path");old=edit.get("old")
        if isinstance(path,str) and path in excerpts:
            if not isinstance(old,str) or not old or not any(old in block["text"] for block in excerpts[path]):
                raise ValueError("Edit old block not in a visible source excerpt")
