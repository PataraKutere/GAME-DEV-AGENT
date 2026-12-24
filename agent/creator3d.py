"""Explicit bounded model-authored 3D game profile, not a starter template knob."""
import argparse
import hashlib
import json
import os
import re
import shutil
import stat
from pathlib import Path
from . import asset_catalog

TEMPLATE = Path(__file__).resolve().parents[1] / "templates" / "godot-creator3d"
VERSION = "d9822bf0ccace84913aa95f6de1cd22bc2a824dd7757c6891c6fb38a6b77bc83"
MARKER = "demirgame-profile.json"
PROFILE = "creator3d"
MAX_SRC_FILES = 12
MAX_SRC_BYTES = 512 * 1024
FIXED = {"main.tscn", "project.godot", "export_presets.cfg"}
SRC_SUFFIXES = {".gd", ".tscn", ".tres", ".json"}
FORBIDDEN_PROOF_TEXT = ("GDA_RUNTIME_PROBE", "GDA_CREATOR3D_PROBE", "GDA_CREATOR3D_TOUCH", "GDA_CREATOR3D_CAMERA", "PASS isolated Godot compiler per-patch check", "PASS isolated Godot runtime per-patch check", "GDA_TRUSTED_STAGE=smoke", "green-apk-proof.json", "game-runtime-probe.json")
# Defense in depth for obvious external process, network and native extension
# APIs. It is not a substitute for the existing restricted runtime namespace.
EXTERNAL_API = re.compile(r"\bOS\s*\.\s*(?:execute(?:_with_pipe)?|create_process|create_instance|shell_open|shell_show_in_file_manager)\b|\b(?:HTTPRequest|HTTPClient|TCPServer|StreamPeerTCP|PacketPeerUDP|UDPServer|WebSocketPeer|WebSocketMultiplayerPeer|ENetMultiplayerPeer|WebRTCPeerConnection|WebRTCMultiplayerPeer|GDExtensionManager|GDExtension|JavaScriptBridge)\b|https?://",re.I)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def manifest_hash(value):
    return sha(json.dumps(value, sort_keys=True, separators=(",", ":")).encode())

def manifest():
    files = {p.relative_to(TEMPLATE).as_posix(): sha(p.read_bytes()) for p in sorted(TEMPLATE.rglob("*")) if p.is_file()}
    if set(files) != FIXED | {"src/main.gd"} or manifest_hash(files) != VERSION:
        raise ValueError("Creator3D trusted template revision changed")
    return files

def marker():
    return {"schema": 2, "profile": PROFILE, "template_version": VERSION}

def marker_profile(root):
    path = Path(root) / MARKER
    if path.is_symlink():
        raise ValueError("Creator3D marker link rejected")
    if not path.exists():
        return None
    data = json.loads(path.read_text())
    if not isinstance(data, dict):
        raise ValueError("Invalid profile marker")
    return data.get("profile")

def is_creator(root):
    return marker_profile(root) == PROFILE

def permitted_source(rel):
    p = Path(rel)
    return (not asset_catalog.reserved(rel) and p.as_posix() == rel and len(p.parts) >= 2 and p.parts[0] == "src"
            and all(re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*", x) for x in p.parts)
            and p.suffix in SRC_SUFFIXES)

def _export_normalized(raw):
    # Only the trusted APK-identity step may rewrite these exact three fields.
    # Every other line stays byte-equivalent, including permissions/ABI/export flags.
    values = {}
    output = []
    names = {"package/unique_name", "version/code", "version/name"}
    for line in raw.decode("utf-8").splitlines():
        key, _, value = line.partition("=")
        if key not in names:
            output.append(line)
            continue
        if key in values:
            raise ValueError("Duplicate creator APK identity option")
        values[key] = value
    package = json.loads(values.get("package/unique_name", '""'))
    if not isinstance(package,str) or not re.fullmatch(r"org\.gamedevagent\.game(?:\.g[1-9][0-9]{0,19})?",package):
        raise ValueError("Invalid creator APK identity")
    code = int(values.get("version/code", "1"))
    name = json.loads(values.get("version/name", '"1.0.0"'))
    if not 1 <= code <= 2100000000 or not isinstance(name,str) or not re.fullmatch(r"[A-Za-z0-9._-]{1,100}", name):
        raise ValueError("Invalid creator APK version")
    return "\n".join(output).rstrip()

def validate(root, expected_version=None, require_changed=False, allow_build_outputs=False):
    root = Path(root)
    if root.is_symlink():
        raise ValueError("Creator3D root link rejected")
    root = root.resolve()
    expected = manifest()
    if expected_version is not None and expected_version != VERSION:
        raise ValueError("Creator3D template version mismatch")
    if marker_profile(root)!=PROFILE or json.loads((root/MARKER).read_text()) != marker():
        raise ValueError("Creator3D marker mismatch")
    from .provenance import BUILD_FILES
    src = {}
    size = 0
    model_files = 0
    seen_fixed = set()
    for parent, dirs, names in os.walk(root, followlinks=False):
        parent = Path(parent)
        for d in dirs:
            if (parent/d).is_symlink():
                raise ValueError("Creator3D source link rejected")
        dirs[:] = [d for d in dirs if not (parent==root and (d==".git" or (allow_build_outputs and d==".godot")))]
        for name in names:
            path = parent/name
            rel = path.relative_to(root).as_posix()
            st = path.lstat()
            if not stat.S_ISREG(st.st_mode) or st.st_nlink!=1 or st.st_mode & 0o111:
                raise ValueError("Creator3D nonregular/executable file rejected: "+rel)
            if rel == MARKER:
                continue
            if allow_build_outputs and (rel in BUILD_FILES or (rel.endswith((".gd.uid",".tscn.uid",".tres.uid",".import")) and rel.startswith("src/"))):
                continue
            if rel in FIXED:
                seen_fixed.add(rel)
                if rel == "export_presets.cfg":
                    if _export_normalized(path.read_bytes()) != _export_normalized((TEMPLATE/rel).read_bytes()):
                        raise ValueError("Creator3D fixed export settings changed")
                elif sha(path.read_bytes()) != expected[rel]:
                    raise ValueError("Creator3D fixed bootstrap file changed: "+rel)
                continue
            if asset_catalog.reserved(rel):
                if st.st_size>4096:raise ValueError("Oversized trusted material")
                raw=path.read_bytes()
                asset_catalog.validate_entry(rel,raw)
                src[rel]=sha(raw)
                continue
            if not permitted_source(rel):
                raise ValueError("Creator3D file outside allowed source scope: "+rel)
            size += st.st_size
            if model_files>=MAX_SRC_FILES or size>MAX_SRC_BYTES:
                raise ValueError("Creator3D source file or byte limit exceeded")
            model_files+=1
            raw=path.read_bytes()
            text=raw.decode("utf-8")
            if any(x in text for x in FORBIDDEN_PROOF_TEXT):
                raise ValueError("Creator3D source attempts to emit or modify trusted proof")
            if path.suffix==".gd" and re.search(r"(?m)^\s*@tool\b|\bextends\s+Editor(?:Plugin|Script)\b",text):
                raise ValueError("Creator3D editor tool scripts are outside runtime source scope")
            if path.suffix in (".gd",".tscn",".tres") and EXTERNAL_API.search(text):
                raise ValueError("Creator3D explicit external process/network/native API rejected")
            src[rel]=sha(raw)
    if seen_fixed != FIXED or "src/main.gd" not in src:
        raise ValueError("Missing Creator3D fixed scene or source entrypoint")
    if require_changed and src["src/main.gd"] == expected["src/main.gd"]:
        raise ValueError("Creator3D main source unchanged from empty bootstrap")
    return manifest_hash(src)

def initialize(root, expected_version):
    if expected_version != VERSION:
        raise ValueError("Creator3D requires explicit exact template version")
    manifest()
    shutil.copytree(TEMPLATE,root)
    (Path(root)/MARKER).write_text(json.dumps(marker(),sort_keys=True))
    validate(root, expected_version)

def expected_profile(root, requested, version=None, *, build=False):
    """Creator cannot be introduced, removed or downgraded on continuation."""
    actual = marker_profile(root)
    if requested==PROFILE:
        if actual!=PROFILE or version!=VERSION:
            raise ValueError("Creator3D explicit profile/revision required")
        validate(root,version,require_changed=build,allow_build_outputs=build)
    elif actual==PROFILE:
        raise ValueError("Creator3D source cannot be downgraded to a starter or legacy profile")
    return actual

def attach_observation(root, log, report):
    """Join two independent tool-produced runtime observations, never a model assertion."""
    root=Path(root)
    digest=validate(root,VERSION,require_changed=True,allow_build_outputs=True)
    text=Path(log).read_text(errors="replace")
    if re.search(r"(?im)^\s*(?:SCRIPT ERROR|Parse Error|ERROR:)",text):
        raise ValueError("Creator3D probe saw engine error")
    prefix="GDA_CREATOR3D_PROBE "
    rows=[line[len(prefix):] for line in text.splitlines() if line.startswith(prefix)]
    if len(rows)!=1 or len(rows[0])>3000:
        raise ValueError("Missing exactly one Creator3D runtime observation")
    obs=json.loads(rows[0])
    obs["source_sha256"]=digest
    report=Path(report)
    raw=json.loads(report.read_text())
    raw["creator3d_observation"]=obs
    camera_prefix="GDA_CREATOR3D_CAMERA "
    frames=[line[len(camera_prefix):] for line in text.splitlines() if line.startswith(camera_prefix)]
    if len(frames)!=1 or len(frames[0])>2000:raise ValueError("Missing exact new camera observation")
    raw["creator3d_camera_observation"]=json.loads(frames[0])
    verify_observation(root,raw)
    touch_prefix="GDA_CREATOR3D_TOUCH "
    touches=[line[len(touch_prefix):] for line in text.splitlines() if line.startswith(touch_prefix)]
    if touches:
        if len(touches)!=1 or len(touches[0])>2000:raise ValueError("Invalid touch probe output")
        raw["creator3d_touch_observation"]=json.loads(touches[0])
        validate_touch(raw["creator3d_touch_observation"],obs["action"])
    report.write_text(json.dumps(raw,sort_keys=True,indent=2)+"\n")

def validate_camera(camera,obs):
    keys={"schema","before_meshes","after_meshes","controlled_mesh_bodies","near_follow_camera","rendered_pixels_verified"}
    if not isinstance(camera,dict) or set(camera)!=keys or type(camera["schema"]) is not int or camera["schema"]!=1 or camera["rendered_pixels_verified"] is not False or type(camera["near_follow_camera"]) is not bool:
        raise ValueError("Invalid Creator3D geometric camera observation")
    for k in ("before_meshes","after_meshes","controlled_mesh_bodies"):
        if type(camera[k]) is not int or not 0<=camera[k]<=4096:raise ValueError("Invalid camera metric")
    if not camera["before_meshes"] or not camera["after_meshes"] or camera["controlled_mesh_bodies"]>obs.get("responsive_moving",obs["new_moving"]) or not (camera["controlled_mesh_bodies"] or camera["near_follow_camera"]):
        raise ValueError("Missing visible geometric camera/controlled-body observation")
    return camera

def validate_touch(touch,action):
    keys={"status","action","frames","idle_moving","touch_moving","new_moving"}
    if not isinstance(touch,dict) or set(touch) not in (keys,keys|{"responsive_moving","stable_baseline"}) or touch["action"]!=action or touch["status"] not in ("unsupported","no_motion","observed"):
        raise ValueError("Invalid Creator3D screen-touch observation")
    numeric=set(touch)-{"status","action"}
    for k in numeric:
        if type(touch[k]) is not int or not 0<=touch[k]<=4096:raise ValueError("Invalid touch metric")
    response=touch.get("responsive_moving",touch["new_moving"])
    if touch["status"]=="unsupported":
        if any(touch[k] for k in numeric):raise ValueError("Unsupported touch was not measured")
    elif touch["frames"]!=18 or touch["new_moving"]>touch["touch_moving"] or response>touch["touch_moving"] or ("stable_baseline" in touch and response>touch["stable_baseline"]) or (touch["status"]=="observed")!=(response>0):
        raise ValueError("Inconsistent observed touch motion")
    return touch

def verify_observation(root, raw=None):
    from .runtime_evidence import validate as runtime_validate
    root=Path(root)
    data=runtime_validate(json.loads((root/"game-runtime-probe.json").read_text()) if raw is None else raw)
    obs=data.get("creator3d_observation")
    keys={"schema","action","frames_per_phase","active_camera","visible_meshes","collision_shapes","idle_moving","input_moving","new_moving","source_sha256"}
    modern={"responsive_moving","stable_baseline","ambient_moving"}
    if not isinstance(obs,dict) or type(obs.get("schema")) is not int or obs["schema"] not in (1,2) or set(obs)!=(keys|modern if obs["schema"]==2 else keys) or obs["active_camera"] is not True or obs["frames_per_phase"]!=18 or obs["action"] not in ("move_right","move_left","move_forward","move_backward","ui_right","ui_left","ui_up","ui_down"):
        raise ValueError("Incomplete Creator3D input evidence")
    for k in {"visible_meshes","collision_shapes","idle_moving","input_moving","new_moving"}|(modern if obs["schema"]==2 else set()):
        if type(obs[k]) is not int or not 0<=obs[k]<=4096:
            raise ValueError("Invalid Creator3D runtime metric")
    response=obs.get("responsive_moving",obs["new_moving"])
    if obs["schema"]==2 and (response>obs["stable_baseline"] or obs["ambient_moving"]>obs["stable_baseline"]):raise ValueError("Invalid stable motion baseline")
    if not (data["camera_3d_active"] and data["mesh_instances"]>0 and data["collision_objects"]>0 and obs["visible_meshes"]>0 and obs["collision_shapes"]>0 and 0<response<=obs["input_moving"] and obs["new_moving"]<=obs["input_moving"]):
        raise ValueError("Creator3D did not observe actual 3D camera, mesh, collision and input movement")
    if data["schema"]!=2 or data["input_observation"]["status"]!="observed" or data["input_observation"].get("responsive_moving",data["input_observation"]["new_moving"])<1:
        raise ValueError("Creator3D generic runtime observation disagrees")
    if obs["source_sha256"] != validate(root,VERSION,require_changed=True,allow_build_outputs=True):
        raise ValueError("Creator3D observed source SHA mismatch")
    if "creator3d_camera_observation" in data:validate_camera(data["creator3d_camera_observation"],obs)
    if "creator3d_touch_observation" in data:validate_touch(data["creator3d_touch_observation"],obs["action"])
    return obs

def main():
    p=argparse.ArgumentParser()
    p.add_argument("action",choices=["validate","expect","observe","verify"])
    p.add_argument("root",type=Path)
    p.add_argument("extra",nargs="*")
    args=p.parse_args()
    if args.action=="validate":
        print(validate(args.root,VERSION,require_changed=True,allow_build_outputs=True))
    elif args.action=="expect":
        print(expected_profile(args.root,os.getenv("GDA_TEMPLATE_PROFILE","green2d"),os.getenv("GDA_TEMPLATE_VERSION") or None) or "legacy")
    elif args.action=="observe":
        attach_observation(args.root,*args.extra)
        print("PASS Creator3D real 3D input observation and source binding")
    else:
        verify_observation(args.root)
        print("PASS Creator3D independent runtime/source observation")

if __name__=="__main__":
    main()
