"""Trusted optional native materials for original Creator3D games.

These are original procedural Godot resources, not third-party downloads,
games, scripts or templates. Selection is deterministic and only on new
projects. Historical source stays exactly as it was; model edits cannot
create, replace or remove catalog entries.
"""
import hashlib
import re
from pathlib import Path

PREFIX="src/dga_catalog_v1/"
CATALOG=Path(__file__).resolve().parent/"catalog_v1"
ENTRIES={
    "asphalt.tres":("0fe5bd7c36240b52c49904c406f3f5edb97b88222d1ae6ccfc8384a0e51900c5","dark seamless rough road surface"),
    "concrete.tres":("f4780591e95ff2c2b99cc3ec6b2c60519d07102734e32df09c818b061f86d076","light seamless rough building/pavement surface"),
    "grass.tres":("df32b0007508b255430f5f34722fed03cb8c7935c61d64243c3d6132df4022fc","green seamless terrain surface"),
    "weathered_stone.tres":("a42a23c0f0bf08d695896f47e24087f21dd91fc50dfcc8a1c8b9c2c4551e18f5","rough earth-toned weathered rock surface"),
}
def reserved(rel):
    return rel=="src/dga_catalog_v1" or rel.startswith(PREFIX)

def select(idea):
    # Word prefixes allow ordinary Turkish inflections; no network lookup.
    words=re.findall(r"[\w]+",idea.casefold().replace("i\u0307","i"))
    def has(*keys):return any(word.startswith(key) for word in words for key in keys)
    selected=set()
    if has("şehir","sokak","ataşehir","kayışdağ","araba","araç","motosiklet","motor","yol","street","city","urban","driv","vehicle","road","car"):
        selected.update(("asphalt.tres","concrete.tres","grass.tres"))
    if has("orman","köy","doğa","dağ","kale","arazi","forest","terrain","mountain","village","castle","island"):
        selected.update(("grass.tres","weathered_stone.tres"))
    if has("koridor","corridor","station","istasyon","bina","building","warehouse"):
        selected.add("concrete.tres")
    return sorted(selected)

def checked_bytes(name):
    if name not in ENTRIES:raise ValueError("Unknown trusted material")
    data=(CATALOG/name).read_bytes()
    if hashlib.sha256(data).hexdigest()!=ENTRIES[name][0]:
        raise ValueError("Trusted material catalog digest mismatch: "+name)
    return data

def stage(root,idea):
    root=Path(root)
    names=select(idea)
    if not names:return []
    path=root/PREFIX
    if path.exists():raise ValueError("Trusted catalog may only be installed once in fresh source")
    data={name:checked_bytes(name) for name in names}
    path.mkdir(parents=True)
    for name,raw in data.items():
        (path/name).write_bytes(raw)
    return [PREFIX+name for name in names]

def validate_entry(rel,raw):
    name=rel.removeprefix(PREFIX)
    if rel!=PREFIX+name or name not in ENTRIES or hashlib.sha256(raw).hexdigest()!=ENTRIES[name][0]:
        raise ValueError("Unrecognized or modified trusted material: "+rel)

def descriptions(root):
    root=Path(root)
    out=[]
    for name,(_,description) in ENTRIES.items():
        p=root/(PREFIX+name)
        if p.is_file() and not any(x.is_symlink() for x in (root/"src",root/PREFIX,p)):
            if p.stat().st_size>4096:raise ValueError("Oversized trusted material")
            validate_entry(PREFIX+name,p.read_bytes())
            out.append({"path":"res://"+PREFIX+name,"kind":"StandardMaterial3D","purpose":description,"origin":"original procedural resource; no third-party dependency"})
    return out
