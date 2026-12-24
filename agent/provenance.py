"""Bounded source receipts and safe application of a verified source tree."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
from .context import allowed, resolve

RECEIPT = "build-provenance.json"
BUILD_FILES = {RECEIPT, "game-arm64-debug.apk", "game-arm64-debug.apk.sha256",
               "game-arm64-debug.apk.signing.json", "game-arm64-debug.apk.idsig", "game-runtime-probe.json", "game-gameplay-evidence.json", "game-gameplay-repair.json", "agent-review.json", "green-apk-proof.json"}
IGNORED_DIRS = {".git", ".godot", "node_modules", "dist", "__pycache__"}
MAX_FILES = 5000
MAX_BYTES = 256 * 1024 * 1024

def sha(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()

def snapshot(root, only_src=False):
    root = root.resolve()
    scope = root / "src" if only_src else root
    if not scope.is_dir() or scope.is_symlink():
        raise ValueError("Missing source directory")
    result = {}
    total = 0
    import os
    for base, dirs, files in os.walk(scope, followlinks=False):
        for name in dirs:
            if (Path(base) / name).is_symlink():
                raise ValueError("Symlink directory is not supported")
        dirs[:] = sorted(d for d in dirs if d not in IGNORED_DIRS and not d.startswith(".") )
        for name in sorted(files):
            path = Path(base) / name
            rel = path.relative_to(root).as_posix()
            if rel in BUILD_FILES or name.startswith("."):
                continue
            if path.is_symlink() or not path.is_file():
                raise ValueError("Unsupported source file type")
            if any(not re.fullmatch(r"[A-Za-z0-9_.-]+", part) for part in Path(rel).parts):
                raise ValueError("Invalid source path")
            total += path.stat().st_size
            if len(result) >= MAX_FILES or total > MAX_BYTES:
                raise ValueError("Source snapshot exceeds free build limits")
            result[rel] = sha(path)
    return result

def git(path, *args):
    return subprocess.check_output(["git", "-C", str(path), *args], text=True).strip()

def target_meta(root, repository, branch):
    if not re.fullmatch(r"PataraKutere/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}", repository):
        raise ValueError("Target repository outside configured ownership")
    if repository.lower() == "pataraKutere/game-dev-agent".lower() or branch.startswith("-"):
        raise ValueError("Unsafe target repository or branch")
    subprocess.run(["git","check-ref-format","--branch",branch],check=True,capture_output=True)
    expected = f"https://github.com/{repository}.git"
    if git(root, "remote", "get-url", "origin") != expected:
        raise ValueError("Target origin mismatch")
    base = git(root, "rev-parse", f"refs/remotes/origin/{branch}")
    if not re.fullmatch("[0-9a-f]{40}", base):
        raise ValueError("Invalid source base commit")
    return {"repository": repository, "branch": branch, "base_sha": base}

def rebuild_input(root, engine, run, verified):
    if engine not in ("godot", "canvas", "three") or not re.fullmatch(r"[0-9]+", run):
        raise ValueError("Invalid rebuild input")
    return {"source_run":run, "source_artifact":"verified-game-build" if verified == "success" else "generated-source",
            "engine":engine, "sources":snapshot(root)}

def validate_rebuild(root, data, engine):
    if data.get("engine") != engine or data.get("sources") != snapshot(root):
        raise ValueError("No-AI rebuild changed restored source")
    if not re.fullmatch(r"[0-9]+", str(data.get("source_run",""))) or data.get("source_artifact") not in ("verified-game-build","generated-source"):
        raise ValueError("Invalid rebuild lineage")
    return {"source_run":data["source_run"],"source_artifact":data["source_artifact"],"mode":"rebuild","source_unchanged":True}

def write_receipt(root, engine, target=None, rebuild=None, ai_acceptance=None):
    if engine not in ("godot", "canvas", "three"):
        raise ValueError("Unknown engine")
    receipt = {"schema": 1, "engine": engine, "target": target, "sources": snapshot(root),
               "apk_sha256": sha(root / "game-arm64-debug.apk") if engine == "godot" else None,
               "verification_scope":"artifact_integrity", "full_mission_verified":False}
    if ai_acceptance is not None:
        from .acceptance_ai import JOB,PARENT,FILE
        a=ai_acceptance
        before,after=a["source_before"],a["source_after"]
        final=receipt["sources"]
        if (a["job_id"]!=JOB or a["source_run"]!=PARENT or a["requested_model"]!="openrouter/free"
            or a["provider"]!="openrouter" or not 2<=a["generation_calls"]<=6
            or set(before)!=set(after) or {k for k in before if before[k]!=after[k]}!={FILE}
            or a["before_sha256"]!=before[FILE] or a["after_sha256"]!=after[FILE]
            or set(after)!=set(final) or {k for k in after if after[k]!=final[k]}!={"export_presets.cfg"}):
            raise ValueError("AI continuation provenance mismatch")
        receipt["ai_acceptance"]={k:v for k,v in a.items() if k not in ("source_before","source_after")}
        receipt["ai_acceptance"]["runtime_acceptance"]="passed"
        receipt["ai_acceptance"]["objective_pass"]=True
    if rebuild is not None:
        receipt["rebuild"] = validate_rebuild(root,rebuild,engine)
    signing = root / "game-arm64-debug.apk.signing.json"
    if engine == "godot" and signing.is_file():
        meta = json.loads(signing.read_text())
        if meta.get("apk_sha256") != receipt["apk_sha256"]:
            raise ValueError("Signing metadata APK hash mismatch")
        if "identity" in meta:
            receipt["apk_identity"] = meta["identity"]
            receipt["signing_metadata_sha256"] = sha(signing)
    runtime_probe=root/"game-runtime-probe.json"
    if engine=="godot" and runtime_probe.is_file():
        from .runtime_evidence import validate
        validate(json.loads(runtime_probe.read_text()))
        receipt["runtime_probe_sha256"]=sha(runtime_probe)
        receipt["verification_scope"]="artifact_integrity_and_runtime_launch"
    gameplay=root/"game-gameplay-evidence.json"
    if engine=="godot" and gameplay.is_file():
        from .gameplay_contract import validate_evidence
        validate_evidence(json.loads(gameplay.read_text()),root)
        receipt["gameplay_observation_sha256"]=sha(gameplay)
    repair=root/"game-gameplay-repair.json"
    if engine=="godot" and repair.is_file():
        from .gameplay_repair import validate_receipt
        validate_receipt(json.loads(repair.read_text()),root)
        receipt["gameplay_repair_sha256"]=sha(repair)
    review=root/"agent-review.json"
    if review.is_file():
        from .reviewer import validate_report
        validate_report(json.loads(review.read_text()))
        receipt["advisory_review_sha256"]=sha(review)
        receipt["advisory_review_scope"]="generation_candidate_not_full_acceptance"
    (root / RECEIPT).write_text(json.dumps(receipt, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    return receipt

def verify_receipt(root, engine):
    receipt = json.loads((root / RECEIPT).read_text())
    if receipt.get("schema") != 1 or receipt.get("engine") != engine:
        raise ValueError("Artifact engine/schema mismatch")
    if receipt.get("sources") != snapshot(root):
        raise ValueError("Verified source receipt mismatch")
    if engine == "godot" and receipt.get("apk_sha256") != sha(root / "game-arm64-debug.apk"):
        raise ValueError("Verified APK receipt mismatch")
    if "signing_metadata_sha256" in receipt:
        signing = root / "game-arm64-debug.apk.signing.json"
        if receipt["signing_metadata_sha256"] != sha(signing):
            raise ValueError("Verified signing metadata mismatch")
        meta = json.loads(signing.read_text())
        if meta.get("apk_sha256") != receipt["apk_sha256"] or meta.get("identity") != receipt.get("apk_identity"):
            raise ValueError("Verified APK identity/hash mismatch")
    if (root/"game-runtime-probe.json").exists() and "runtime_probe_sha256" not in receipt:
        raise ValueError("Unbound runtime observation")
    if "runtime_probe_sha256" in receipt:
        from .runtime_evidence import validate
        runtime_probe=root/"game-runtime-probe.json"
        if not runtime_probe.is_file() or receipt["runtime_probe_sha256"]!=sha(runtime_probe):
            raise ValueError("Runtime observation hash mismatch")
        validate(json.loads(runtime_probe.read_text()))
    gameplay=root/"game-gameplay-evidence.json"
    if gameplay.exists() and "gameplay_observation_sha256" not in receipt:
        raise ValueError("Unbound gameplay evidence")
    if "gameplay_observation_sha256" in receipt:
        from .gameplay_contract import validate_evidence
        if not gameplay.is_file() or sha(gameplay)!=receipt["gameplay_observation_sha256"]:
            raise ValueError("Gameplay observation hash mismatch")
        validate_evidence(json.loads(gameplay.read_text()),root)
    repair=root/"game-gameplay-repair.json"
    if repair.exists() and "gameplay_repair_sha256" not in receipt:raise ValueError("Unbound gameplay repair")
    if "gameplay_repair_sha256" in receipt:
        from .gameplay_repair import validate_receipt
        if not repair.is_file() or sha(repair)!=receipt["gameplay_repair_sha256"]:raise ValueError("Gameplay repair receipt hash mismatch")
        validate_receipt(json.loads(repair.read_text()),root)
    review=root/"agent-review.json"
    if review.exists() and "advisory_review_sha256" not in receipt:
        raise ValueError("Unbound advisory review")
    if "advisory_review_sha256" in receipt:
        from .reviewer import validate_report
        if not review.is_file() or receipt["advisory_review_sha256"]!=sha(review):
            raise ValueError("Advisory review hash mismatch")
        validate_report(json.loads(review.read_text()))
    return receipt

def copy_scoped(source, destination):
    """Only modify model-editable src paths; never apply build infrastructure or links."""
    old, new = snapshot(destination, True), snapshot(source, True)
    for name in sorted(set(old) | set(new)):
        if old.get(name) == new.get(name):
            continue
        if not allowed(name):
            raise ValueError("Non-editable file changed: " + name)
        resolve(destination, name)
        resolve(source, name)
    for name in sorted(set(old) | set(new)):
        if old.get(name) == new.get(name):
            continue
        path = destination / name
        if name not in new:
            path.unlink()
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source / name, path)

def restore_target(source, destination, engine, repository, branch):
    receipt = verify_receipt(source, engine)
    expected = target_meta(destination, repository, branch)
    if receipt.get("target") != expected or git(destination, "rev-parse", "HEAD") != expected["base_sha"]:
        raise ValueError("Target branch moved or verified artifact belongs to another target")
    # Engine configuration and every other tracked source file must remain from the target.
    old, new = snapshot(destination), snapshot(source)
    if {k:v for k,v in old.items() if not k.startswith("src/")} != {k:v for k,v in new.items() if not k.startswith("src/")}:
        raise ValueError("Verified non-src files differ from target branch")
    copy_scoped(source, destination)
    return expected

def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("receipt", "check", "restore", "target"):
        arg = sub.add_parser(name)
        arg.add_argument("root", type=Path)
        if name != "target":
            arg.add_argument("engine")
        if name in ("target","restore"):
            arg.add_argument("repository"); arg.add_argument("branch")
        if name == "receipt":
            arg.add_argument("--target", type=Path)
            arg.add_argument("--rebuild", type=Path)
            arg.add_argument("--ai-acceptance", type=Path)
        if name == "restore":
            arg.add_argument("destination", type=Path)
    rebuild = sub.add_parser("rebuild-input")
    rebuild.add_argument("root",type=Path); rebuild.add_argument("engine")
    rebuild.add_argument("run"); rebuild.add_argument("verified")
    a = parser.parse_args()
    if a.command == "rebuild-input":
        print(json.dumps(rebuild_input(a.root,a.engine,a.run,a.verified),sort_keys=True))
        return
    if a.command == "receipt":
        data = write_receipt(a.root,a.engine,json.loads(a.target.read_text()) if a.target else None,
                             json.loads(a.rebuild.read_text()) if a.rebuild else None,
                             json.loads(a.ai_acceptance.read_text()) if a.ai_acceptance else None)
    elif a.command == "check":
        data = verify_receipt(a.root,a.engine)
    elif a.command == "restore":
        data = restore_target(a.root,a.destination,a.engine,a.repository,a.branch)
    else:
        data = target_meta(a.root,a.repository,a.branch)
    print(json.dumps(data if a.command in ("restore","target") else {"engine":data["engine"],"sources":len(data["sources"]),"apk_sha256":data["apk_sha256"]}))

if __name__ == "__main__":
    main()
