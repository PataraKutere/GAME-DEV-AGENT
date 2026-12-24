#!/usr/bin/env python3
"""Set trusted standalone Android identity and verify actual APK badging."""
import argparse
import json
from pathlib import Path
import re

PACKAGE = re.compile(r"[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+")
AGENT = "com.patarakutere.gamedevagent"
MAX_CODE = 2100000000

def validate(package, code, name):
    if not PACKAGE.fullmatch(package) or package.lower() == AGENT:
        raise ValueError("Unsafe or reserved Android package")
    if not 1 <= code <= MAX_CODE or not name or len(name) > 100 or any(ord(c)<32 for c in name):
        raise ValueError("Invalid Android version")
    return {"package": package, "version_code": code, "version_name": name}

def preset(path, mode, run):
    raw = path.read_text()
    # Restrict to the exact Android ARM64 preset used by export.
    names = [m.group(1) for m in re.finditer(r'^\[(preset\.\d+)\]\s*\n(?:(?!^\[).)*?^name="Android ARM64"\s*$', raw, re.M|re.S)]
    if len(names) != 1:
        raise ValueError("Expected one Android ARM64 export preset")
    section = f"[{names[0]}.options]"
    match = re.search(r'^'+re.escape(section)+r'\s*\n(.*?)(?=^\[|\Z)', raw, re.M|re.S)
    if not match: raise ValueError("Missing export options")
    body = match.group(1)
    def get(key, default):
        found = re.findall(r"^"+re.escape(key)+r"=(.*)$", body, re.M)
        if len(found)>1: raise ValueError("Ambiguous export option")
        return found[0].strip() if found else default
    package = json.loads(get("package/unique_name", '""'))
    code = int(get("version/code", "1"))
    name = json.loads(get("version/name", '"1.0.0"'))
    if mode == "new":
        if not re.fullmatch(r"[1-9][0-9]{0,19}",run):
            raise ValueError("Missing stable GitHub run ID")
        package = "org.gamedevagent.game.g"+run
        code, name = 1, "1.0.0"
    elif mode == "continue":
        code += 1
    expected = validate(package,code,name)
    if mode in ("new","continue"):
        for key,value in [("package/unique_name",json.dumps(package)),("version/code",str(code)),("version/name",json.dumps(name))]:
            pattern = r"^"+re.escape(key)+r"=.*$"
            if re.search(pattern,body,re.M): body=re.sub(pattern,lambda _:key+"="+value,body,flags=re.M)
            else: body=body.rstrip()+"\n"+key+"="+value+"\n"
        path.write_text(raw[:match.start(1)]+body+raw[match.end(1):])
    return expected

def badging(path):
    line = next((l for l in path.read_text().splitlines() if l.startswith("package: ")), "")
    m = re.match(r"package: name='([^']+)' versionCode='([0-9]+)' versionName='([^']+)'",line)
    if not m: raise ValueError("Missing actual Android package/version")
    return validate(m[1],int(m[2]),m[3])

def main():
    parser=argparse.ArgumentParser()
    sub=parser.add_subparsers(dest="command",required=True)
    p=sub.add_parser("prepare");p.add_argument("preset",type=Path);p.add_argument("mode",choices=["new","continue","preserve"]);p.add_argument("run")
    p=sub.add_parser("verify");p.add_argument("badging",type=Path);p.add_argument("expected",type=Path)
    a=parser.parse_args()
    if a.command=="prepare": result=preset(a.preset,a.mode,a.run)
    else:
        result=badging(a.badging)
        if result!=json.loads(a.expected.read_text()): raise ValueError("APK package/version differs from expected source")
    print(json.dumps(result,sort_keys=True))
if __name__=="__main__": main()
