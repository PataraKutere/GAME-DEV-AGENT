"""Prepare only a disposable copy of the existing trusted engine template."""
import json,sys,shutil
from pathlib import Path
from agent.gameplay_contract import fingerprint

def prepare(dest):
    root=Path(__file__).resolve().parents[1]
    dest.mkdir()
    game=dest/"project"
    shutil.copytree(root/"templates/godot",game)
    source=game/"src/main.gd"
    original=source.read_text()
    # The fixture has a deliberately short timer and a single crystal.
    # This is test-only; no user game or real game release is changed.
    code=original.replace("for i in range(8):","for i in range(1):").replace("timer.start(60.0)","timer.start(2.0)").replace('score_label.text = "Finished! Score: %d" % score','score_label.text = "Victory" if crystals.is_empty() else "Time up"')
    assert code!=original and "range(1)" in code and "timer.start(2.0)" in code and '"Victory" if crystals.is_empty() else "Time up"' in code
    source.write_text(code)
    cases=[
        {"name":"Collect crystal and earn score","node":".","property":"score","steps":[{"action":"ui_right","frames":120}],"expect":"increase","value":None},
        {"name":"Win after collecting final crystal","node":"ScoreLabel","property":"text","steps":[{"action":"ui_right","frames":120}],"expect":"changed_contains","value":"Victory"},
        {"name":"Lose when the timer expires","node":"ScoreLabel","property":"text","steps":[{"action":"wait","frames":180}],"expect":"changed_contains","value":"Time up"}]
    def save(name):
        (dest/name).write_text(json.dumps({"schema":1,"candidate_sha256":fingerprint(game),"state":"proposed","model_responses":[],"cases":cases}))
    save("contract.json")

if __name__=="__main__":prepare(Path(sys.argv[1]))
