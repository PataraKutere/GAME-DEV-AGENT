"""Static dependency checks for Godot source without executing generated code."""
import re
import os
from itertools import islice
from pathlib import Path, PurePosixPath

# Match comments and string literals before scanning the next token. A literal
# preload is a strict dependency; optional dynamic load() calls are not.
_TOKENS = re.compile(
    r'(?P<preload>\bpreload\s*\(\s*(?P<quote>["\'])(?P<target>res://[^"\'\r\n]+)(?P=quote)\s*\))'
    r'|(?P<comment>\#[^\r\n]*)'
    r'|(?P<string>"""[\s\S]*?"""|\'\'\'[\s\S]*?\'\'\'|"(?:\\.|[^"\\\r\n])*"|\'(?:\\.|[^\'\\\r\n])*\')'
)
_EXT = re.compile(r'^\s*\[ext_resource\b[^\n]*?\bpath="([^"\n]+)"', re.M)
_PROJECT = re.compile(r'^\s*(?:run/main_scene|config/icon|[A-Za-z_][A-Za-z0-9_]*)\s*=\s*"\*?(res://[^"\n]+)"', re.M)
_SOURCE_SUFFIXES = {'.gd', '.tscn', '.tres'}
_RESOURCE_SUFFIXES = _SOURCE_SUFFIXES | {'.png','.jpg','.jpeg','.webp','.svg','.ogg','.wav','.glb','.gltf','.res','.scn','.ttf','.otf'}

def _safe_file(root, target):
    if not target.startswith("res://"):
        return False
    relative=target[6:]
    p=PurePosixPath(relative)
    if not relative or relative.startswith("/") or "\\" in relative or any(x in (".","..","") for x in relative.split("/")):
        return False
    file=root.joinpath(*p.parts)
    return (file.is_file() and file.resolve().is_relative_to(root.resolve()) and
            not any(root.joinpath(*p.parts[:i]).is_symlink() for i in range(1,len(p.parts)+1)))

def _visible_files(root):
    # Never recurse into .git/.godot or generated build artifacts. Only
    # bounded game resources and committed project metadata are inspected.
    for directory, dirs, files in os.walk(root, followlinks=False):
        base=Path(directory)
        dirs[:]=sorted(d for d in dirs if not d.startswith(".") and d not in ("node_modules","build","dist") and not (base/d).is_symlink())
        for name in sorted(files):
            f=base/name
            if not name.startswith(".") and f.is_file() and not f.is_symlink() and f.resolve().is_relative_to(root.resolve()):
                yield f

def inventory(root, limit=100):
    root=Path(root)
    return list(islice((f.relative_to(root).as_posix() for f in _visible_files(root)
            if f.suffix.lower() in _RESOURCE_SUFFIXES),limit))

def missing_dependencies(root):
    """Return stable (source, resource) pairs for mandatory missing dependencies."""
    root=Path(root)
    issues=set()
    for f in _visible_files(root):
        if f.suffix not in _SOURCE_SUFFIXES and f.name!="project.godot":
            continue
        if f.stat().st_size>512*1024:
            continue # runtime compiler still validates larger existing files
        try:
            source=f.read_text(encoding="utf-8")
        except UnicodeError:
            continue
        if f.suffix==".gd":
            refs=[m.group("target") for m in _TOKENS.finditer(source) if m.group("preload")]
        elif f.name=="project.godot":
            refs=_PROJECT.findall(source)
        else:
            refs=_EXT.findall(source)
        for target in refs:
            if not _safe_file(root,target):
                issues.add((f.relative_to(root).as_posix(),target))
    return issues

def describe(issues):
    return "\n".join(f"{source}: mandatory Godot resource missing or unsafe: {target}"
                     for source,target in sorted(issues)[:20])

def scene_layout(root, max_chars=1600):
    """Bounded read-only scene layout (paths/types, not scene instructions)."""
    root=Path(root);out=[];size=0
    scenes=sorted((f for f in _visible_files(root) if f.suffix==".tscn"),key=lambda f:(len(f.relative_to(root).parts),str(f)))
    for f in scenes[:5]:
        if f.stat().st_size>512*1024:
            continue
        nodes=[]
        for line in f.read_text(encoding="utf-8",errors="replace").splitlines():
            if not line.strip().startswith("[node "): continue
            attrs=dict(re.findall(r'(\w+)="([^"]*)"',line))
            # Avoid unbounded/user-controlled names or multiline payloads.
            name=attrs.get("name","")[:80];kind=attrs.get("type","instance")[:80];parent=attrs.get("parent","")[:80]
            nodes.append({"name":name,"type":kind,"parent":parent})
            if len(nodes)>=20:break
        item={"scene":f.relative_to(root).as_posix(),"nodes":nodes}
        import json
        size+=len(json.dumps(item,ensure_ascii=False))
        if size>max_chars:break
        out.append(item)
    return out
