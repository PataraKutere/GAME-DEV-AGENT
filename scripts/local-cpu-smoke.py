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
        print("PASS real CPU planning and exact code edit; no API requests; %.2fs"%(time.monotonic()-start))
if __name__=="__main__": main()
