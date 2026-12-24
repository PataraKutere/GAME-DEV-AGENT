"""Real local code generation acceptance; not an automatic game/demo build."""
import json
import os
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from agent.local_cpu import LocalCpuProvider
from agent.patch import apply_blocks
from agent.planner import decode

def main():
    p=LocalCpuProvider(os.environ["GDA_LOCAL_MODEL_PATH"])
    start=time.monotonic()
    with TemporaryDirectory() as tmp:
        root=Path(tmp)
        (root/"src").mkdir()
        target=root/"src/score.gd"
        original="extends Node\nvar score: int = 0\nfunc add_point():\n\tscore += 1\n"
        target.write_text(original)
        # A narrow real planning and exact patch test with independent expected result.
        plan=decode(p.ask("plan",'Return only a JSON array containing one object with keys title, acceptance, files.',
            'Plan one tiny edit in src/score.gd: double the points awarded by add_point. Only this file.'))
        assert isinstance(plan,list) and len(plan)==1 and plan[0]["files"]==["src/score.gd"], "invalid local plan"
        result=p.ask("code",'Return ONLY a JSON array with one object with keys path, old, new. Replace the exact old line with the new line. Preserve indentation. No Markdown.',
            json.dumps({"path":"src/score.gd","source":original,"instruction":"Change add_point so it adds 2 rather than 1."}))
        edits=decode(result)
        apply_blocks(root,edits,["src/score.gd"])
        assert target.read_text()==original.replace("score += 1","score += 2"), "local patch failed independent assertion"
        # The single-file coder may omit the path entirely; trusted code
        # binds it to the planner's authorized exact file, not another source.
        from agent.orchestrator import normalize_task_edits
        other=root/"src/other.gd";other.write_text("extends Node\n")
        current=target.read_text()
        result=p.ask("code",'Return ONLY JSON array with one object with keys old,new. No path. Replace the exact old line. No Markdown.',json.dumps({"source":current,"instruction":"Change score += 2 to score += 3; preserve everything else."}))
        edits=normalize_task_edits(decode(result),{"files":["src/score.gd"]})
        apply_blocks(root,edits,["src/score.gd"])
        assert target.read_text()==current.replace("score += 2","score += 3")
        assert other.read_text()=="extends Node\n"
        print("PASS real CPU single-file path-free edit; trusted binding; neighbouring source preserved")
        from agent import compact_edits
        task={"title":"Score change","acceptance":"Change add_point so score += 3 becomes score += 4","files":["src/score.gd"]}
        current=target.read_text()
        prepared=compact_edits.prepare(root,task,task["acceptance"],"")
        answer=p.ask("code",compact_edits.SYSTEM,compact_edits.prompt(prepared,task,task["acceptance"],"",[],[]),schema=compact_edits.SCHEMA)
        apply_blocks(root,compact_edits.resolve_ranges(decode(answer),prepared),task["files"])
        assert target.read_text()==current.replace("score += 3","score += 4"), "compact CPU patch failed independent assertion"
        assert other.read_text()=="extends Node\n"
        print("PASS real CPU compact numbered range edit; no duplicated old code; neighbouring source unchanged")
        print("PASS real CPU planning and exact code edit; no API requests; %.2fs"%(time.monotonic()-start))
if __name__=="__main__": main()
