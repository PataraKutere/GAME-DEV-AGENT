"""Real read-only reviewer regression; deliberately incorrect tiny fixture, no game/APK."""
import json,os,tempfile
from pathlib import Path
from agent.local_cpu import LocalCpuProvider
from agent.orchestrator import git
from agent.reviewer import review_candidate,REPORT_NAME
from agent.review_repair import apply_review_correction

def main():
    model=LocalCpuProvider(os.environ["GDA_LOCAL_MODEL_PATH"])
    with tempfile.TemporaryDirectory() as d:
        root=Path(d)/"fixture";root.mkdir();(root/"src").mkdir()
        target=root/"src/score.gd"
        target.write_text("extends Node\nvar score: int = 0\nfunc add_point():\n    score += 1\n")
        for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","fixture")):git(root,*args)
        report=root.parent/"game-report.json"
        report.write_text(json.dumps([{"status":"static_pass","task":{"title":"Score logic","acceptance":"Award points","files":["src/score.gd"]}}]))
        before=git(root,"rev-parse","HEAD")
        evidence=review_candidate(model,root,"The add_point function must award exactly two points on every call.","godot",report)
        print(json.dumps(evidence,ensure_ascii=False))
        assert evidence["state"]=="reviewed", "real reviewer did not return valid structured findings"
        assert any(g["path"]=="src/score.gd" and g["severity"] in ("blocking","important") for g in evidence["gaps"]), "known bug not identified"
        assert any(x.get("provider")=="local_cpu" and x.get("local") for x in evidence["model_responses"]), "real CPU response evidence missing"
        assert git(root,"rev-parse","HEAD")==before and not git(root,"status","--porcelain").strip(), "reviewer changed source"
        assert not evidence["full_mission_verified"] and not evidence["runtime_verified"]
        print("PASS: real keyless read-only model reviewer identified known scoring discrepancy without editing source")
        correction=apply_review_correction(model,root,"The add_point function must award exactly two points on every call.","godot",evidence,report.with_name(REPORT_NAME))
        print(json.dumps(correction,ensure_ascii=False))
        assert correction["state"]=="static_pass", "real model did not produce a validated scoped correction"
        assert target.read_text()=="extends Node\nvar score: int = 0\nfunc add_point():\n    score += 2\n", "independent exact score correction assertion failed"
        assert git(root,"rev-parse","HEAD")!=before and not git(root,"status","--porcelain").strip()
        assert not evidence["full_mission_verified"] and correction["finding_verification"]=="not_independently_verified"
        print("PASS: real keyless review-driven correction changed only the known fixture line")

if __name__=="__main__":main()
