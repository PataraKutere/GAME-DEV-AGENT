"""Trusted transaction boundary for model-authored source trees.

Receipts are written outside the game tree by CI, never returned by a model.
Hash only regular files; reject symlinks, hardlinks and unknown output files.
"""
import argparse, hashlib, json, os, re, stat, tempfile
from pathlib import Path
from .context import allowed
from .green2d import CONFIG, MARKER, initialize, validate_locked, profile
from .provenance import BUILD_FILES, MAX_FILES, MAX_BYTES
from . import creator3d

MAX_LEGACY_FILES = 12
MAX_LEGACY_BYTES = 512 * 1024
CACHE_DIRS = {".git", ".godot", "node_modules", "dist", "__pycache__"}

def inventory(root, allow_build_outputs=False):
    root = Path(root)
    if not root.is_dir() or root.is_symlink():
        raise ValueError("Invalid game source root")
    files = {}
    total = 0
    for base, dirs, names in os.walk(root, followlinks=False):
        base=Path(base)
        for name in dirs:
            if (base/name).is_symlink(): raise ValueError("Source symlink directory rejected")
        # Only root Git internals are excluded during model transactions.
        # Cache/output directories are ignored only during explicitly trusted
        # post-build comparison, not while checking a model patch.
        dirs[:] = sorted(d for d in dirs if not (base==root and (d==".git" or (allow_build_outputs and d in CACHE_DIRS))))
        for name in sorted(names):
            p=base/name
            rel=p.relative_to(root).as_posix()
            st=p.lstat()
            if not stat.S_ISREG(st.st_mode) or st.st_nlink!=1:
                raise ValueError("Source link or special file rejected")
            if rel in BUILD_FILES:
                if not allow_build_outputs:
                    raise ValueError("Unexpected build output within model source: "+rel)
                continue
            if any(not re.fullmatch(r"[A-Za-z0-9_.-]+",part) for part in p.relative_to(root).parts):
                raise ValueError("Invalid source path")
            total+=st.st_size
            if len(files)>=MAX_FILES or total>MAX_BYTES:
                raise ValueError("Source snapshot exceeds safe limits")
            digest=hashlib.sha256()
            with p.open('rb') as stream:
                for chunk in iter(lambda:stream.read(1024*1024),b""):
                    digest.update(chunk)
            files[rel]={"sha256":digest.hexdigest(),"size":st.st_size,"executable":bool(st.st_mode & 0o111)}
    return files

def capture(root, locked, legacy_authorized=False):
    root=Path(root)
    if creator3d.is_creator(root):
        creator3d.validate(root,creator3d.VERSION)
        return {"schema":1,"policy":"creator3d","files":inventory(root)}
    if locked:
        validate_locked(root)
    elif not legacy_authorized:
        raise ValueError("Unlocked legacy patch not explicitly authorized")
    elif (root/MARKER).exists():
        raise ValueError("Locked profile cannot be downgraded")
    return {"schema":1,"policy":("locked3d" if profile(root)=="3d_starter" else "locked2d") if locked else "legacy","files":inventory(root)}

def fresh_locked(name="green2d"):
    with tempfile.TemporaryDirectory() as temp:
        root=Path(temp)/"game"
        initialize(root,name)
        return capture(root,True)

def check(root, receipt, allow_build_outputs=False):
    if not isinstance(receipt,dict) or receipt.get("schema")!=1 or receipt.get("policy") not in ("locked2d","locked3d","legacy","creator3d") or not isinstance(receipt.get("files"),dict):
        raise ValueError("Invalid trusted scope receipt")
    root=Path(root)
    original=receipt["files"]
    current=inventory(root,allow_build_outputs)
    changed=sorted(k for k in set(original)|set(current) if original.get(k)!=current.get(k))
    if receipt["policy"]=="creator3d":
        creator3d.validate(root,creator3d.VERSION,allow_build_outputs=allow_build_outputs)
        if any(not creator3d.permitted_source(k) for k in changed):
            raise ValueError("Creator3D patch escaped source scope")
        size=sum(original.get(k,{}).get("size",0)+current.get(k,{}).get("size",0) for k in changed)
        if len(changed)>MAX_LEGACY_FILES or size>MAX_LEGACY_BYTES:
            raise ValueError("Creator3D cumulative patch exceeds changed-file or byte limit")
    elif receipt["policy"] in ("locked2d","locked3d"):
        validate_locked(root,"3d_starter" if receipt["policy"]=="locked3d" else "green2d")
        if any(k!=CONFIG for k in changed):
            raise ValueError("Locked patch escaped src/level.json: "+", ".join(changed[:12]))
    else:
        if (root/MARKER).exists():
            raise ValueError("Legacy patch cannot introduce a profile marker")
        if any(not allowed(k) for k in changed):
            raise ValueError("Legacy patch escaped approved source paths: "+", ".join(changed[:12]))
        # Conservative old+new byte bound. This overestimates diff size by design.
        size=sum(original.get(k,{}).get("size",0)+current.get(k,{}).get("size",0) for k in changed)
        if len(changed)>MAX_LEGACY_FILES or size>MAX_LEGACY_BYTES:
            raise ValueError("Legacy patch exceeds changed-file or byte limit")
    if any(current[k]["executable"]!=original.get(k,{}).get("executable",False) for k in changed if k in current):
        raise ValueError("Source patch changed executable permissions")
    return changed

def main():
    p=argparse.ArgumentParser();sub=p.add_subparsers(dest="command",required=True)
    for name in ("fresh","capture","check","transport"):
        a=sub.add_parser(name)
        a.add_argument("receipt",type=Path)
        if name!="fresh": a.add_argument("root",type=Path)
        if name=="capture":a.add_argument("--legacy-authorized",action="store_true")
        if name=="check":a.add_argument("--allow-build-outputs",action="store_true")
    a=p.parse_args()
    if a.command=="fresh":data=fresh_locked()
    elif a.command=="capture":data=capture(a.root,(a.root/MARKER).is_file(),a.legacy_authorized)
    elif a.command=="transport":
        receipt=json.loads(a.receipt.read_text())
        check(a.root,receipt)
        receipt["files"]={k:v for k,v in receipt["files"].items() if not any(part.startswith(".") for part in Path(k).parts)}
        a.receipt.write_text(json.dumps(receipt,sort_keys=True)+"\n")
        print("PASS exact scope for visible CI artifact exported")
        return
    else:
        changed=check(a.root,json.loads(a.receipt.read_text()),a.allow_build_outputs)
        print("PASS source scope: %d changed file(s)"%len(changed))
        return
    if a.command=="capture" and a.receipt.resolve().is_relative_to(a.root.resolve()):
        raise ValueError("Scope receipts must live outside model tree")
    a.receipt.write_text(json.dumps(data,sort_keys=True)+"\n")
if __name__=="__main__":main()
