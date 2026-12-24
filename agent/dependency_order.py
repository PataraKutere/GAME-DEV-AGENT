"""Reorder only already-planned, uniquely scoped Godot prerequisites.

The candidate edit is never committed when its mandatory resource is missing.
A reported or invented pathname is not authorization to create a new task.
"""
import hashlib
import json
from .context import allowed

MAX_MOVES = 4

def prerequisite_move(task, pending, issues, moves):
    """Return exact existing prerequisite indices and a stable move key, or None.

    Only newly observed mandatory dependencies from the current edit count.
    Every dependency must be covered by exactly one already-pending task whose
    entire scope consists of those missing Godot resources. Do not broaden any
    file scope, replace criteria, insert synthetic tasks or move later batches.
    """
    if not issues or len(moves) >= MAX_MOVES:
        return None
    paths=set()
    for source, target in issues:
        if source not in task["files"] or not target.startswith("res://"):
            return None
        path=target[6:]
        if not allowed(path) or not path.endswith((".gd",".tscn",".tres")) or path in task["files"]:
            return None
        paths.add(path)
    indices=set()
    for path in paths:
        matches=[i for i,(t,_) in enumerate(pending) if path in t["files"]]
        if len(matches)!=1:
            return None
        i=matches[0]
        if not set(pending[i][0]["files"]).issubset(paths):
            return None
        indices.add(i)
    ordered=sorted(indices)
    identity=[task,[pending[i][0] for i in ordered],sorted(paths)]
    key=hashlib.sha256(json.dumps(identity,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
    if key in moves:
        return None
    return ordered,key
