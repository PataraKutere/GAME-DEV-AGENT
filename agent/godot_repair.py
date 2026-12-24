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

def repair_variant_inference(line, diagnostic):
    """Explicitly express the Variant type Godot's first diagnostic identifies."""
    if "The variable type is being inferred from a Variant value, so it will be typed as Variant." not in diagnostic or "Warning treated as error" not in diagnostic:
        return None
    # Narrow to a plain variable declaration. No edits to typed declarations,
    # properties, assignments, exported variables or multiple statements.
    m=re.fullmatch(r"(\s*var\s+[A-Za-z_][A-Za-z0-9_]*)\s*:=\s*(.+)",line)
    if not m or not m.group(2).strip() or ";" in m.group(2):return None
    return m.group(1)+": Variant = "+m.group(2)

def repair_from_log(root, log):
    """Apply one rule to the first concrete compiler diagnostic's exact line."""
    from pathlib import Path
    from .context import allowed, resolve
    from .patch import apply_blocks
    from .diagnostics import first_build_error
    root=Path(root).resolve()
    diagnostic=first_build_error(log)
    if "Parse Error:" not in diagnostic:return False
    match=re.search(r"res://(src/[A-Za-z0-9_.\-/]+\.gd):(\d+)\)",diagnostic)
    if not match:return False
    path=match.group(1)
    if not allowed(path):return False
    p=resolve(root,path)
    if not p.is_file() or p.stat().st_size>512*1024:return False
    lines=p.read_text().splitlines()
    idx=int(match.group(2))-1
    if not 0<=idx<len(lines):return False
    old=lines[idx]
    for rule,name in [(repair_gdscript_ternary,"ternary"),(repair_variant_inference,"explicit Variant")]:
        new=rule(old,diagnostic)
        if new is None:continue
        apply_blocks(root,[{"path":path,"old":old,"new":new}],[path])
        print("Applied compiler-proven GDScript "+name+" syntax conversion:",path,idx+1)
        return True
    return False

if __name__=="__main__":
    import argparse
    p=argparse.ArgumentParser();p.add_argument("root");p.add_argument("log");a=p.parse_args()
    raise SystemExit(0 if repair_from_log(a.root,a.log) else 3)
