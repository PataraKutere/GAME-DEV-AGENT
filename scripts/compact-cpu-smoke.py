"""Real local inference on a bounded source fixture, no user game dispatch."""
import json,os,time
from pathlib import Path
from tempfile import TemporaryDirectory
from agent import compact_edits
from agent.local_cpu import LocalCpuProvider
from agent.patch import apply_blocks
from agent.planner import decode

def main():
    with TemporaryDirectory() as tmp:
        root=Path(tmp);(root/"src").mkdir()
        target=root/"src/progress.gd";other=root/"src/zones.gd"
        original="extends Node\nvar progress: int = 0\nfunc advance():\n\tprogress += 1\nfunc reset_progress():\n\tprogress = 0\n"
        target.write_text(original);other.write_text("extends Node\n")
        task={"title":"Advance progress","acceptance":"In advance(), replace progress += 1 with progress += 2. Keep reset_progress unchanged.","files":["src/progress.gd"]}
        prepared=compact_edits.prepare(root,task,task["acceptance"],"")
        provider=LocalCpuProvider(os.environ["GDA_LOCAL_MODEL_PATH"])
        start=time.monotonic()
        reply=provider.ask("code",compact_edits.SYSTEM,compact_edits.prompt(prepared,task,task["acceptance"],"",["src/zones.gd"],[]),schema=compact_edits.SCHEMA)
        apply_blocks(root,compact_edits.resolve_ranges(decode(reply),prepared),task["files"])
        assert target.read_text()==original.replace("progress += 1","progress += 2"), repr(target.read_text())
        assert other.read_text()=="extends Node\n"
        print("PASS real %s compact scoped code edit, reset and neighbouring file preserved; %.2fs" % (provider.model_id,time.monotonic()-start))
if __name__=="__main__":main()
