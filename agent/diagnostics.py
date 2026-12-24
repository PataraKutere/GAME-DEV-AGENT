import re
from pathlib import Path

def build_feedback(path):
    with Path(path).open("rb") as stream:
        stream.seek(0,2)
        stream.seek(max(0,stream.tell()-65536))
        raw=stream.read().decode("utf-8",errors="replace")
    raw=re.sub(r"\x1b\[[0-9;]*[A-Za-z]","",raw)
    lines=[line[:500] for line in raw.splitlines() if re.search(r"script error|parse error|error:|failed|^\s*at:|res://[^\s]+:\d+",line,re.I)]
    return "\n".join(lines[-20:])[:6000]

def first_build_error(path):
    """Only the earliest concrete diagnostic and its location, never trailing logs."""
    with Path(path).open("r",errors="replace") as stream:
        first=None
        for line in stream:
            line=re.sub(r"\x1b\[[0-9;]*[A-Za-z]","",line).strip()
            if first is not None:
                return first+"\n"+line[:500] if line.startswith("at:") else first
            if re.search(r"script error|parse error|^error:|^curl:|^timeout:",line,re.I):
                first=line[:500]
        return first or "Build failed without a concrete compiler diagnostic."
