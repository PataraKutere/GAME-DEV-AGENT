"""Real read-only reviewer regression; deliberately incorrect tiny fixture, no game/APK."""
import json,os,tempfile
from pathlib import Path
from agent.local_cpu import LocalCpuProvider
from agent.orchestrator import git
from agent.reviewer import review_candidate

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
if __name__=="__main__":main()
