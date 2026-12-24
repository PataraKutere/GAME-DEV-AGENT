"""Locked playable 2D profile: AI chooses JSON parameters, never source code."""
import hashlib,json,re,shutil,subprocess
from pathlib import Path
from .planner import decode
from .providers import QuotaDeferred

TEMPLATE=Path(__file__).resolve().parents[1]/"templates"/"godot2d"
TEMPLATE_3D=TEMPLATE.with_name("godot3d")
PROFILES={"green2d":TEMPLATE,"3d_starter":TEMPLATE_3D}
MARKER="demirgame-profile.json"
CONFIG="src/level.json"
SCHEMA={"type":"object","additionalProperties":False,"required":["title","goal","time_limit","health","difficulty","accent"],"properties":{
 "title":{"type":"string","minLength":1,"maxLength":30},
 "goal":{"type":"integer","minimum":3,"maximum":8},
 "time_limit":{"type":"integer","minimum":30,"maximum":90},
 "health":{"type":"integer","minimum":3,"maximum":5},
 "difficulty":{"type":"string","enum":["easy","normal","hard"]},
 "accent":{"type":"string","enum":["cyan","violet","amber"]}
}}
SYSTEM=("Choose only the six JSON parameters of the fixed offline 2D energy collection game. "
 "No code or new mechanics. Title is short plain text; goal 3–8, time_limit 30–90 seconds, "
 "health 3–5, difficulty easy/normal/hard, accent cyan/violet/amber. "
 "Return ONLY a JSON object matching this schema. The user's request may exceed the fixed game; "
 "do not claim unsupported features or invent files.")
def validate_config(d):
 if not isinstance(d,dict) or set(d)!=set(SCHEMA["required"]):raise ValueError("Expected six locked parameters")
 title=d["title"]
 if not isinstance(title,str) or not 1<=len(title)<=30 or not re.fullmatch(r"[\w\s\-!?]+",title,re.UNICODE) or any(ord(c)<32 for c in title) or not title.strip():raise ValueError("Invalid title")
 for key,lo,hi in (("goal",3,8),("time_limit",30,90),("health",3,5)):
  if type(d[key]) is not int or not lo<=d[key]<=hi:raise ValueError("Parameter outside allowed range: "+key)
 if d["difficulty"] not in ("easy","normal","hard") or d["accent"] not in ("cyan","violet","amber"):raise ValueError("Invalid palette or difficulty")
 return d

def locked_files(template=TEMPLATE):
 return {p.relative_to(template).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(template.rglob("*")) if p.is_file() and p.relative_to(template).as_posix() not in (CONFIG,"export_presets.cfg") and not any(x.startswith(".") for x in p.relative_to(template).parts)}

def profile(root):
 marker=json.loads((Path(root)/MARKER).read_text())
 value=marker.get("profile") if isinstance(marker,dict) else None
 if value not in PROFILES:raise ValueError("Unknown locked template profile")
 return value

def version_for(name):
 return hashlib.sha256(json.dumps(locked_files(PROFILES[name]),sort_keys=True,separators=(",",":")).encode()).hexdigest()

def initialize(root,name="green2d"):
 if name not in PROFILES:raise ValueError("Unknown locked template profile")
 shutil.copytree(PROFILES[name],root)
 (root/MARKER).write_text(json.dumps({"schema":1,"profile":name,"locked_files":locked_files(PROFILES[name])},sort_keys=True))
 validate_locked(root,name)

def is_locked(root):
 return (root/MARKER).is_file()

def validate_locked(root,expected_profile=None):
 name=profile(root)
 if expected_profile and name!=expected_profile:raise ValueError("Locked template profile mismatch")
 expected=locked_files(PROFILES[name])
 marker=json.loads((root/MARKER).read_text())
 if marker!={"schema":1,"profile":name,"locked_files":expected}:raise ValueError("Locked template marker mismatch")
 for path,digest in expected.items():
  p=root/path
  if not p.is_file() or p.is_symlink() or hashlib.sha256(p.read_bytes()).hexdigest()!=digest:raise ValueError("Locked game source changed: "+path)
 from .provenance import BUILD_FILES
 allowed=set(expected)|{CONFIG,MARKER,"export_presets.cfg"}|BUILD_FILES
 for p in root.rglob("*"):
  rel=p.relative_to(root)
  if any(x.startswith(".") for x in rel.parts):continue
  if p.is_symlink():raise ValueError("Locked source contains symlink")
  if p.is_file() and rel.as_posix() not in allowed and not rel.as_posix().endswith(".uid"):raise ValueError("Unexpected file in locked template: "+rel.as_posix())
 validate_config(json.loads((root/CONFIG).read_text()))
 return True

def configure(provider,root,idea,report,progress=None,repair=False):
 from .orchestrator import git,write_json_atomic,receipts,receipt_count
 validate_locked(root)
 start=receipt_count(provider)
 template=profile(root)
 prompt=SYSTEM if template=="green2d" else SYSTEM.replace("2D energy collection game","3D starter with camera and interaction")
 label="Kilitli 3D Starter ayarları" if template=="3d_starter" else "Kilitli 2D ayarları"
 if progress:progress.emit("coding",1,0,label,1)
 error=""
 for attempt in range(1 if repair else 2):
  try:
   current=json.loads((root/CONFIG).read_text())
   reply=provider.ask("plan",prompt,json.dumps({"instruction":idea,"current":current,"previous_error":error},ensure_ascii=False),schema=SCHEMA)
   value=validate_config(decode(reply))
   write_json_atomic(root/CONFIG,value)
   validate_locked(root)
   git(root,"add",CONFIG)
   if git(root,"diff","--cached","--name-only").strip():git(root,"commit","-m","Validated locked template parameters")
   write_json_atomic(report,[{"status":"static_pass","stage":"locked_parameters","task":{"title":label,"acceptance":"Validated six bounded parameters; no new mechanics claimed","files":[CONFIG]},"model_responses":receipts(provider,start),"configuration":value,"verification":"Locked template source unchanged; actual Godot and APK gate pending."}])
   if progress:progress.emit("generation_done",1,1)
   return True
  except QuotaDeferred as e:
   write_json_atomic(report,[{"status":"deferred","error":str(e),"quota_reason":e.reason,"stage":"locked_parameters"}])
   if progress:progress.emit("paused",1,0)
   return False
  except (ValueError,RuntimeError,TypeError,KeyError,subprocess.SubprocessError) as e:
   error=str(e)[:300]
   git(root,"reset","--hard","HEAD")
 write_json_atomic(report,[{"status":"failed","error":error,"stage":"locked_parameters"}])
 if progress:progress.emit("failed",1,0)
 return False
