import json,re
from .context import allowed, tree, source_symbols
from .providers import QuotaDeferred
from .godot_resources import inventory, missing_dependencies, describe, scene_layout
from .pipeline_tasks import build_only

def decode(text):
    value=text.strip()
    if value.startswith("```"):
        value=value.split("\n",1)[1].rsplit("```",1)[0].strip()
    return json.loads(value)

def requested_task_limit(idea):
    # Keep small requests cheap. More complex explicit requirements receive a
    # larger bounded plan; the execution checkpoint can pause between tasks.
    bullet_count=sum(1 for line in idea.splitlines() if re.match(r"^\s*(?:[-*•]|\d+[.)])\s+",line))
    return 6 if bullet_count>=4 or len(idea)>900 else 3

def _plan_once(provider, root, idea, engine, error, scope=None):
    max_tasks=requested_task_limit(idea)
    if engine == "godot":
        idea += "\nNative Godot 4: preserve the existing project entry point, scene and gameplay. Use the project actual dimensionality. Create new .gd, .tscn or .tres under src/ only. Every literal preload and scene external resource must already exist or be created in the same task. Never invent paths; build procedural nodes if resources are not available. For repairs focus on the actual compiler diagnostics, not an unrelated example game."
    tasks=decode(provider.ask("plan","You are a game architect. Return a top-level JSON array only, not an object. Example: [{\"title\":\"Movement\",\"acceptance\":\"Touch moves player\",\"files\":[\"src/main.gd\"]}]. Return 1-"+str(max_tasks)+" small ordered implementation tasks. Cover the explicit requested features, not just one subsystem; put prerequisites before dependent work. Each task must produce working source, not a checklist or a placeholder. Each title must be short (no more than 100 characters). Keep each acceptance concise (no more than 320 characters); use one short acceptance per task and prefer one file per task except when a dependency needs multiple files atomically. Do not explain or reason in the response. Each task: title, acceptance, files (prefer one path under src/). Preserve engine entrypoint and separate input, state, physics, rendering. The trusted pipeline runs actual tests, APK export and publication after coding; do NOT create a code task whose only criterion is building, exporting, signing or delivering an APK. Do not promise physical device FPS; plan concrete measurable optimizations instead. Never edit build or test infrastructure.",
        json.dumps({"idea":idea,"engine":engine,"tree":scope if scope is not None else tree(root),"existing_resources":inventory(root) if engine=="godot" else [],"missing_dependencies":describe(missing_dependencies(root)) if engine=="godot" else "","scene_layout_read_only":scene_layout(root) if engine=="godot" else [],"source_symbols_read_only":source_symbols(root,idea),"previous_error":error},ensure_ascii=False)))
    if isinstance(tasks,dict) and set(tasks)=={"tasks"}: tasks=tasks["tasks"]
    if not isinstance(tasks,list) or not 1<=len(tasks)<=max_tasks: raise ValueError("Invalid plan")
    for t in tasks:
        if not isinstance(t, dict): raise ValueError("Invalid task object")
        if not all(isinstance(t.get(k),str) and t[k].strip() for k in ("title","acceptance")): raise ValueError("Invalid task")
        if not isinstance(t.get("files"),list) or not 1<=len(t["files"])<=5 or not all(isinstance(p,str) and allowed(p) for p in t["files"]): raise ValueError("Invalid task scope")
        if scope is not None and any(path not in scope for path in t["files"]): raise ValueError("Plan exceeds specified file scope")
        if len(set(t["files"])) != len(t["files"]): raise ValueError("Duplicate task paths")
        if len(t["title"]) > 100: raise ValueError("Task title exceeds 100 characters; use a short title")
        if len(t["acceptance"]) > 320: raise ValueError("Task acceptance exceeds 320 characters; divide into smaller tasks")
    if len({(t["title"].strip().casefold(),t["acceptance"].strip().casefold()) for t in tasks})!=len(tasks): raise ValueError("Duplicate tasks")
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
