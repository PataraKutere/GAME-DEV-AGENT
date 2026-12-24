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
SCHEMA_3D={**SCHEMA,"required":[*SCHEMA["required"],"camera_mode"],"properties":{**SCHEMA["properties"],"camera_mode":{"type":"string","enum":["topdown","follow"]}}}
SCHEMA_3D_COMBAT={**SCHEMA_3D,"required":[*SCHEMA_3D["required"],"combat_mode"],"properties":{**SCHEMA_3D["properties"],"combat_mode":{"type":"string","enum":["collect","arena"]}}}
SCHEMA_3D_WAVE={**SCHEMA_3D_COMBAT,"required":[*SCHEMA_3D_COMBAT["required"],"wave_count"],"properties":{**SCHEMA_3D_COMBAT["properties"],"wave_count":{"type":"integer","minimum":1,"maximum":3}}}
SCHEMA_3D_THEME={**SCHEMA_3D_WAVE,"required":[*SCHEMA_3D_WAVE["required"],"arena_theme"],"properties":{**SCHEMA_3D_WAVE["properties"],"arena_theme":{"type":"string","enum":["default","neon"]}}}
SYSTEM=("Choose only the six JSON parameters of the fixed offline 2D energy collection game. "
 "No code or new mechanics. Title is short plain text; goal 3–8, time_limit 30–90 seconds, "
 "health 3–5, difficulty easy/normal/hard, accent cyan/violet/amber. "
 "Return ONLY a JSON object matching this schema. The user's request may exceed the fixed game; "
 "do not claim unsupported features or invent files.")
def explicit_game_title(idea):
 # Only explicit labels/named games from the first instruction paragraph.
 # Do not mistake camera/theme parameters or context diagnostics for names.
 first=str(idea).split("\n\n",1)[0][:600]
 patterns=(
  r"(?i)\b(?:oyunu|oyun adı|oyunun adı|başlık|title)\s*:\s*([^.;\n,]{1,40})",
  r"(?m)\b([A-ZÇĞİÖŞÜ0-9][A-ZÇĞİÖŞÜ0-9 \-]{1,29})\s+(?:isimli|adlı)\b",
 )
 for pattern in patterns:
  match=re.search(pattern,first)
  if match:
   name=match.group(1).strip().strip('“”"\'').replace("–","-").replace("—","-")
   if 1<=len(name)<=30 and re.fullmatch(r"[\w\s\-!?]+",name,re.UNICODE) and not any(ord(c)<32 for c in name):return name
 return None

def validate_config(d,camera=False,combat=False,waves=False,theme=False):
 base=set(SCHEMA["required"])
 allowed=base|({"camera_mode"} if camera else set())|({"combat_mode"} if combat else set())|({"wave_count"} if waves else set())|({"arena_theme"} if theme else set())
 if not isinstance(d,dict) or not base<=set(d)<=allowed:raise ValueError("Wrong locked parameter set")
 d=dict(d)
 if camera:d["camera_mode"]="follow" if d.get("camera_mode")=="follow" else "topdown"
 if combat:d["combat_mode"]="arena" if d.get("combat_mode")=="arena" else "collect"
 if waves:d["wave_count"]=d.get("wave_count") if type(d.get("wave_count")) is int and 1<=d["wave_count"]<=3 else 1
 if theme:d["arena_theme"]="neon" if d.get("arena_theme")=="neon" else "default"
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

LEGACY_3D_VERSION="b62b00afc55a685aaaf06f78b45ca02a919d068c968860052cb389f704bf193b"
LEGACY_3D_V2="d1e654401cdf37ea8c5c7ec5b7cc7ace5c3354f724a83f5fbcbe8daf4630bd96"
LEGACY_3D_V3="e16496be9c94b7ffede5c9aa31cc44e9f62b9fdfa5e7a2616df4f7c6ca276099"
LEGACY_3D_V4="ef2c488c27e8b698ab68341418c1ff1c8d52d665ffaa681b5fc6bca461adfe54"
LEGACY_3D_FILES={LEGACY_3D_V4:"green3d-v4-manifest.json",LEGACY_3D_V3:"green3d-v3-manifest.json",LEGACY_3D_VERSION:"green3d-v1-manifest.json",LEGACY_3D_V2:"green3d-v2-manifest.json"}
LEGACY_3D_VERSIONS=set(LEGACY_3D_FILES)
def manifest_version(manifest):
 return hashlib.sha256(json.dumps(manifest,sort_keys=True,separators=(",",":")).encode()).hexdigest()
def version_for(name):
 return manifest_version(locked_files(PROFILES[name]))
def legacy_3d_files(version=LEGACY_3D_VERSION):
 manifest=json.loads(Path(__file__).with_name(LEGACY_3D_FILES[version]).read_text())
 if manifest_version(manifest)!=version:raise ValueError("Historical 3D manifest integrity mismatch")
 return manifest
def version_for_root(root):
 name=profile(root)
 marker=json.loads((Path(root)/MARKER).read_text())
 version=manifest_version(marker.get("locked_files"))
 if version!=version_for(name) and not (name=="3d_starter" and version in LEGACY_3D_VERSIONS):raise ValueError("Unknown locked template version")
 return version

def initialize(root,name="green2d"):
 if name not in PROFILES:raise ValueError("Unknown locked template profile")
 shutil.copytree(PROFILES[name],root)
 (root/MARKER).write_text(json.dumps({"schema":1,"profile":name,"locked_files":locked_files(PROFILES[name])},sort_keys=True))
 validate_locked(root,name)

def is_locked(root):
 return (root/MARKER).is_file()

def validate_locked(root,expected_profile=None,expected_version=None):
 name=profile(root)
 if expected_profile and name!=expected_profile:raise ValueError("Locked template profile mismatch")
 version=version_for_root(root)
 if expected_version and version!=expected_version:raise ValueError("Locked template version mismatch")
 expected=legacy_3d_files(version) if name=="3d_starter" and version in LEGACY_3D_VERSIONS else locked_files(PROFILES[name])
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
 validate_config(json.loads((root/CONFIG).read_text()),camera=name=="3d_starter" and version!=LEGACY_3D_VERSION,combat=name=="3d_starter" and version not in (LEGACY_3D_VERSION,LEGACY_3D_V2),waves=name=="3d_starter" and version not in (LEGACY_3D_VERSION,LEGACY_3D_V2,LEGACY_3D_V3),theme=name=="3d_starter" and version not in LEGACY_3D_VERSIONS)
 return True

def configure(provider,root,idea,report,progress=None,repair=False):
 from .orchestrator import git,write_json_atomic,receipts,receipt_count
 validate_locked(root)
 start=receipt_count(provider)
 template=profile(root)
 revision=version_for_root(root)
 camera=template=="3d_starter" and revision!=LEGACY_3D_VERSION
 combat=template=="3d_starter" and revision not in (LEGACY_3D_VERSION,LEGACY_3D_V2)
 waves=template=="3d_starter" and revision not in (LEGACY_3D_VERSION,LEGACY_3D_V2,LEGACY_3D_V3)
 theme=template=="3d_starter" and revision not in LEGACY_3D_VERSIONS
 prompt=SYSTEM if template=="green2d" else SYSTEM.replace("2D energy collection game","3D starter with camera and interaction")
 if camera:prompt=prompt.replace("six JSON parameters","seven JSON parameters")+" camera_mode must be topdown or follow; default topdown."
 if combat:prompt=prompt.replace("seven JSON parameters","eight JSON parameters")+" combat_mode must be collect (one interaction) or arena (two close-range hits per existing target); default collect."
 if waves:prompt=prompt.replace("eight JSON parameters","nine JSON parameters")+" wave_count must be an integer 1–3; default 1. Targets respawn after each nonfinal wave; health and time remain unchanged."
 if theme:prompt=prompt.replace("nine JSON parameters","ten JSON parameters")+" arena_theme must be default or neon; default default. The neon option affects only wall/floor contrast. Arena target hits flash briefly."
 label="Kilitli 3D Starter ayarları" if template=="3d_starter" else "Kilitli 2D ayarları"
 if progress:progress.emit("coding",1,0,label,1)
 error=""
 for attempt in range(1 if repair else 2):
  try:
   current=json.loads((root/CONFIG).read_text())
   reply=provider.ask("plan",prompt,json.dumps({"instruction":idea,"current":current,"previous_error":error},ensure_ascii=False),schema=SCHEMA_3D_THEME if theme else SCHEMA_3D_WAVE if waves else SCHEMA_3D_COMBAT if combat else SCHEMA_3D if camera else SCHEMA)
   value=validate_config(decode(reply),camera=camera,combat=combat,waves=waves,theme=theme)
   requested_name=explicit_game_title(idea)
   if requested_name:value["title"]=requested_name
   write_json_atomic(root/CONFIG,value)
   validate_locked(root)
   git(root,"add",CONFIG)
   if git(root,"diff","--cached","--name-only").strip():git(root,"commit","-m","Validated locked template parameters")
   write_json_atomic(report,[{"status":"static_pass","stage":"locked_parameters","task":{"title":label,"acceptance":"Validated bounded parameters; no new mechanics claimed","files":[CONFIG]},"model_responses":receipts(provider,start),"configuration":value,"verification":"Locked template source unchanged; actual Godot and APK gate pending."}])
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
