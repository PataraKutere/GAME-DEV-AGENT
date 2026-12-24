import json
from .context import allowed, tree
from .providers import QuotaDeferred

def decode(text):
    value=text.strip()
    if value.startswith("```"):
        value=value.split("\n",1)[1].rsplit("```",1)[0].strip()
    return json.loads(value)

def _plan_once(provider, root, idea, engine, error, scope=None):
    if engine == "godot":
        idea += "\nNative Godot 4 3D only: preserve Node3D root, existing ScoreLabel and Timer; construct meshes or preload real PackedScene resources. Do not use Node2D drawing APIs."
    tasks=decode(provider.ask("plan","You are a game architect. Return a top-level JSON array only, not an object. Example: [{\"title\":\"Movement\",\"acceptance\":\"Touch moves player\",\"files\":[\"src/main.gd\"]}]. Return 1-3 tiny sequential tasks. Each title must be short (no more than 100 characters). Keep each acceptance concise (no more than 320 characters); use one short acceptance per task and prefer one file per task. Do not explain or reason in the response. Each task: title, acceptance, files (prefer one path under src/). Preserve engine entrypoint and separate input, state, physics, rendering. Never edit build or test infrastructure.",
        json.dumps({"idea":idea,"engine":engine,"tree":scope if scope is not None else tree(root),"previous_error":error},ensure_ascii=False)))
    if isinstance(tasks,dict) and set(tasks)=={"tasks"}: tasks=tasks["tasks"]
    if not isinstance(tasks,list) or not 1<=len(tasks)<=3: raise ValueError("Invalid plan")
    for t in tasks:
        if not isinstance(t, dict): raise ValueError("Invalid task object")
        if not all(isinstance(t.get(k),str) and t[k].strip() for k in ("title","acceptance")): raise ValueError("Invalid task")
        if not isinstance(t.get("files"),list) or not 1<=len(t["files"])<=5 or not all(isinstance(p,str) and allowed(p) for p in t["files"]): raise ValueError("Invalid task scope")
        if scope is not None and any(path not in scope for path in t["files"]): raise ValueError("Plan exceeds specified file scope")
        if len(set(t["files"])) != len(t["files"]): raise ValueError("Duplicate task paths")
        if len(t["title"]) > 100: raise ValueError("Task title exceeds 100 characters; use a short title")
        if len(t["acceptance"]) > 320: raise ValueError("Task acceptance exceeds 320 characters; divide into smaller tasks")
    return tasks


def plan(provider, root, idea, engine, scope=None):
    error=""
    for attempt in range(3):
        try:
            return _plan_once(provider,root,idea,engine,error,scope)
        except QuotaDeferred:
            raise
        except (ValueError,TypeError,KeyError,RuntimeError) as exc:
            error=str(exc)[:500]
    raise ValueError("Planner failed after 3 attempts: "+error)
