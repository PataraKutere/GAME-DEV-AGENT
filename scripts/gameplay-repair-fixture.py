"""Existing trusted gameplay fixture; deterministic stand-in for model reply.
Actual Godot runs validate the repair/evaluation integration. No new user game,
no AI key, no generated demo or APK release.
"""
import argparse,importlib.util,json,shutil,subprocess,sys
from pathlib import Path
from unittest.mock import Mock
from agent.gameplay_contract import fingerprint,from_log,NAME
from agent.gameplay_repair import propose,evaluate_report,finalize,validate_receipt
from agent.orchestrator import git

HERE=Path(__file__).resolve().parent
MOVE="player.position += Vector3(axis.x, 0, axis.y) * 5.0 * delta"
BROKEN="player.position += Vector3.ZERO"
spec=importlib.util.spec_from_file_location("gameplay_fixture",HERE/"gameplay-fixture.py")
fixture=importlib.util.module_from_spec(spec);spec.loader.exec_module(fixture)

def run_probe(godot,source,contract,copy,logfile):
    shutil.copytree(source,copy,ignore=shutil.ignore_patterns(".git",NAME))
    subprocess.run([godot,"--headless","--path",str(copy),"--editor","--import","--quit"],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.STDOUT,timeout=60)
    cfile=copy.parent/(copy.name+"-contract.json");cfile.write_text(json.dumps(contract))
    r=subprocess.run([godot,"--headless","--fixed-fps","60","--path",str(copy),"--script",str(HERE/"gameplay-probe.gd"),"--",str(cfile)],check=True,capture_output=True,text=True,timeout=45)
    logfile.write_text(r.stdout+r.stderr)
    print(r.stdout.strip())
    result=from_log(contract,r.stdout+r.stderr);return result

def main():
    p=argparse.ArgumentParser();p.add_argument("godot");p.add_argument("temp",type=Path);a=p.parse_args();temp=a.temp.resolve()
    fixture.prepare(temp)
    game=temp/"project";source=game/"src/main.gd";source.write_text(source.read_text().replace(MOVE,BROKEN))
    contract=json.loads((temp/"contract.json").read_text());contract["candidate_sha256"]=fingerprint(game)
    for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","Known broken motion fixture")):git(game,*args)
    base=git(game,"rev-parse","HEAD").strip();baseline=temp/"baseline-source"
    shutil.copytree(game,baseline,ignore=shutil.ignore_patterns(".git"))
    d=run_probe(a.godot,baseline,contract,temp/"baseline-run",temp/"baseline.log")
    (baseline/NAME).write_text(json.dumps(d));assert [r["result"] for r in d["results"]]==["failed","failed","passed"]
    for label,edits,expected in (
        ("correct",[{"path":"src/main.gd","old":BROKEN,"new":MOVE}],True),
        ("regression",[{"path":"src/main.gd","old":BROKEN,"new":MOVE},{"path":"src/main.gd","old":"timer.start(2.0)","new":"timer.start(200.0)"}],False)):
        git(game,"reset","--hard",base)
        provider=Mock();provider.ask.return_value=json.dumps(edits)
        rebind=temp/(label+"-contract.json");report=temp/(label+"-repair.json")
        r=propose(provider,game,baseline,"Collect crystal, win, or lose when timer expires",rebind,report)
        assert r["state"]=="candidate_ready" and provider.ask.call_count==1
        c=json.loads(rebind.read_text());assert c["cases"]==contract["cases"]
        cand=temp/(label+"-source");shutil.copytree(game,cand,ignore=shutil.ignore_patterns(".git"))
        result=run_probe(a.godot,cand,c,temp/(label+"-run"),temp/(label+".log"))
        (cand/NAME).write_text(json.dumps(result));accepted=evaluate_report(report,baseline,cand)
        assert accepted==expected
        selected=cand if accepted else baseline
        if not accepted:
            git(game,"reset","--hard",base);assert fingerprint(game)==fingerprint(baseline)
        validate_receipt(finalize(report,baseline,selected),selected)
        print("PASS trusted actual regression decision",label,accepted,[x["result"] for x in result["results"]])
if __name__=="__main__":main()
