"""Check that engine execution did not alter the input game source tree."""
import argparse
from pathlib import Path
from .provenance import snapshot

def compare(before,after):
    # Existing resource metadata is immutable like source. Only NEW Godot
    # UID/import metadata is permitted, alongside excluded caches/APK outputs.
    a,b=snapshot(Path(before)),snapshot(Path(after))
    added=set(b)-set(a)
    permitted={key for key in added if key.endswith((".gd.uid",".tscn.uid",".tres.uid",".import"))}
    changed=sorted(k for k in (set(a)|set(b))-permitted if a.get(k)!=b.get(k))
    if changed:
        raise ValueError("Isolated build changed source files: "+", ".join(changed[:12]))
    return len(a)
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("before",type=Path);p.add_argument("after",type=Path);a=p.parse_args()
    print(f"PASS isolated build preserved {compare(a.before,a.after)} input source files")
