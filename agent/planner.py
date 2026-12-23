import json
from .context import allowed, tree

def decode(text):
    value=text.strip()
    if value.startswith("```"):
        value=value.split("\n",1)[1].rsplit("```",1)[0].strip()
    return json.loads(value)

def plan(provider, root, idea, engine):
    tasks=decode(provider.ask("plan","You are a game architect. Return JSON only. Split into 1-5 sequential tasks. Each task: title, acceptance, files (1-5 paths under src/). Preserve engine entrypoint and separate input, state, physics, rendering. Never edit build or test infrastructure.",
        json.dumps({"idea":idea,"engine":engine,"tree":tree(root)},ensure_ascii=False)))
    if not isinstance(tasks,list) or not 1<=len(tasks)<=5: raise ValueError("Invalid plan")
    for t in tasks:
        if not isinstance(t, dict): raise ValueError("Invalid task object")
        if not all(isinstance(t.get(k),str) and t[k].strip() for k in ("title","acceptance")): raise ValueError("Invalid task")
        if not isinstance(t.get("files"),list) or not 1<=len(t["files"])<=5 or not all(isinstance(p,str) and allowed(p) for p in t["files"]): raise ValueError("Invalid task scope")
        if len(set(t["files"])) != len(t["files"]): raise ValueError("Duplicate task paths")
        if len(t["title"]) > 100 or len(t["acceptance"]) > 2000: raise ValueError("Task text too long")
    return tasks
