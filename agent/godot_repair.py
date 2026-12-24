"""Deterministic, compiler-diagnostic-gated repairs that preserve model-written expressions."""
import re

def repair_gdscript_ternary(line, diagnostic):
    """Convert a single top-level C-style conditional assignment only when Godot reports it."""
    if 'Unexpected "?" in source' not in diagnostic or "truthy_value if true_condition else falsy_value" not in diagnostic:
        return None
    m=re.fullmatch(r"(\s*[A-Za-z_][\w.]*\s*=\s*)(.+)",line)
    if not m: return None
    prefix,expr=m.groups()
    stack=[]; quote=None;escaped=False;markers=[]
    closing={")":"(","]":"[","}":"{"}
    for i,c in enumerate(expr):
        if quote is not None:
            if escaped: escaped=False
            elif c=="\\": escaped=True
            elif c==quote: quote=None
            continue
        if c in ("'",'"'): quote=c
        elif c in "([{": stack.append(c)
        elif c in ")]}":
            if not stack or stack.pop()!=closing[c]: return None
        elif c=="#": return None
        elif c in "?:" and not stack: markers.append((c,i))
    if quote or stack or [x[0] for x in markers]!=["?",":"]: return None
    q,c=markers[0][1],markers[1][1]
    condition,yes,no=expr[:q].strip(),expr[q+1:c].strip(),expr[c+1:].strip()
    if not all((condition,yes,no)):return None
    # Parenthesize each original expression to preserve operator precedence.
    return prefix+"("+yes+") if ("+condition+") else ("+no+")"

def repair_from_log(root, log):
    """Apply exactly one compiler-proven assignment correction, or report no applicable rule."""
    from pathlib import Path
    from .context import allowed, resolve
    from .patch import apply_blocks
    root=Path(root).resolve()
    data=Path(log).read_text(errors="replace")[-100_000:]
    if 'Unexpected "?" in source' not in data or "truthy_value if true_condition else falsy_value" not in data:
        return False
    for m in re.finditer(r"res://(src/[A-Za-z0-9_.\-/]+\.gd):(\d+)\)",data):
        path=m.group(1)
        if not allowed(path): continue
        p=resolve(root,path)
        if not p.is_file() or p.stat().st_size>512*1024:continue
        lines=p.read_text().splitlines()
        idx=int(m.group(2))-1
        if not 0<=idx<len(lines):continue
        old=lines[idx]
        new=repair_gdscript_ternary(old,data)
        if new is None: continue
        apply_blocks(root,[{"path":path,"old":old,"new":new}],[path])
        print("Applied compiler-proven GDScript ternary syntax conversion:",path,idx+1)
        return True
    return False

if __name__=="__main__":
    import argparse
    p=argparse.ArgumentParser();p.add_argument("root");p.add_argument("log");a=p.parse_args()
    raise SystemExit(0 if repair_from_log(a.root,a.log) else 3)
