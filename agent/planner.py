import json,re
from .context import allowed, tree, source_symbols
from .providers import QuotaDeferred
from .godot_resources import inventory, missing_dependencies, describe, scene_layout
from .asset_catalog import descriptions as material_descriptions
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
    from .creator3d import is_creator,permitted_source,TEMPLATE
    creator=engine=="godot" and is_creator(root)
    # The fixed creator safety brief is not user-requested complexity.
    request=idea.split("\nCreator3D: the trusted entrypoint",1)[0] if creator else idea
    max_tasks=requested_task_limit(request)
    if creator and len(request)<350 and max_tasks==3:max_tasks=2
    if engine == "godot":
        idea += "\nNative Godot 4: preserve the existing project entry point, scene and gameplay. Use the project actual dimensionality. Create new .gd, .tscn or .tres under src/ only. Every literal preload and scene external resource must already exist or be created in the same task. Never invent paths; build procedural nodes if resources are not available. For repairs focus on the actual compiler diagnostics, not an unrelated example game."
    system="You are a game architect. Return a top-level JSON array only, not an object. Example: [{\"title\":\"Movement\",\"acceptance\":\"Touch moves player\",\"files\":[\"src/main.gd\"]}]. Return 1-"+str(max_tasks)+" small ordered implementation tasks. Cover the explicit requested features, not just one subsystem; put prerequisites before dependent work. Each task must produce working source, not a checklist or a placeholder. Each title must be short (no more than 100 characters). Keep each acceptance concise (no more than 320 characters); use one short acceptance per task and prefer one file per task except when a dependency needs multiple files atomically. Do not explain or reason in the response. Each task: title, acceptance, files (prefer one path under src/). Preserve engine entrypoint and separate input, state, physics, rendering. The trusted pipeline runs actual tests, APK export and publication after coding; do NOT create a code task whose only criterion is building, exporting, signing or delivering an APK. Do not promise physical device FPS; plan concrete measurable optimizations instead. Never edit build or test infrastructure."
    writable_tree=scope if scope is not None else tree(root)
    if creator:writable_tree=[path for path in writable_tree if permitted_source(path)]
    prompt=json.dumps({"idea":idea,"engine":engine,"tree":writable_tree,"existing_resources":inventory(root) if engine=="godot" else [],"available_materials":material_descriptions(root) if creator else [],"missing_dependencies":describe(missing_dependencies(root)) if engine=="godot" else "","scene_layout_read_only":scene_layout(root) if engine=="godot" else [],"source_symbols_read_only":source_symbols(root,idea),"previous_error":error},ensure_ascii=False)
    if creator:
        empty_entry=(root/"src/main.gd").read_bytes()==(TEMPLATE/"src/main.gd").read_bytes()
        system=system.replace("Return a top-level JSON array only, not an object.","Return exactly one JSON object with a tasks array.").replace("Example: [","Example: {\"tasks\":[").replace("]}]. Return","]}]}." + " Return",1)
        system += " For the empty Creator3D entrypoint, make the first scoped task an immediately movable collision-bearing 3D actor, active camera, visible world and usable input, anchored in src/main.gd. Prefer one playable vertical slice for small missions; subsequent tasks must preserve that first playable core. No placeholder or non-code task."
        properties={"title":{"type":"string","minLength":1,"maxLength":100},"acceptance":{"type":"string","minLength":1,"maxLength":320}}
        if empty_entry:
            # Initial 3D bootstrap has exactly one writable game entrypoint.
            # Bind this trusted route before asking the model. Model still
            # defines the gameplay plan and produces all implementation code.
            if scope is not None and "src/main.gd" not in scope:raise ValueError("Creator bootstrap outside explicit scope")
            system='Return only JSON {"tasks":[{"title":"short title","acceptance":"specific playable gameplay"}]}. Plan up to two ordered implementation steps for the requested playable 3D core. Both steps will edit src/main.gd, the only authorized entrypoint. Do not select filenames. First task must make a visible collision-bearing player, an active Camera3D, and responsive movement in _physics_process. The second, if needed, adds the request-specific mechanic or UI while preserving the first. Return actual implementation goals, not build/test tasks. If available_materials includes relevant native materials, use their exact paths without editing them.'
            max_tasks=min(max_tasks,2)
        else:
            properties["files"]={"type":"array","minItems":1,"maxItems":5,"items":{"type":"string"}}
        schema={"type":"object","additionalProperties":False,"required":["tasks"],"properties":{"tasks":{"type":"array","minItems":1,"maxItems":max_tasks,"items":{"type":"object","additionalProperties":False,"required":list(properties),"properties":properties}}}}
        tasks=decode(provider.ask("plan",system,prompt,schema=schema))
    else:tasks=decode(provider.ask("plan",system,prompt))
    if isinstance(tasks,dict) and set(tasks)=={"tasks"}: tasks=tasks["tasks"]
    if not isinstance(tasks,list) or not 1<=len(tasks)<=max_tasks: raise ValueError("Invalid plan")
    for t in tasks:
        if not isinstance(t, dict): raise ValueError("Invalid task object")
        if creator and empty_entry:
            if "files" in t and t["files"]!=["src/main.gd"]:raise ValueError("Creator bootstrap may not select another path")
            t["files"]=["src/main.gd"]
        if not all(isinstance(t.get(k),str) and t[k].strip() for k in ("title","acceptance")): raise ValueError("Invalid task")
        if not isinstance(t.get("files"),list) or not 1<=len(t["files"])<=5 or not all(isinstance(p,str) and allowed(p) for p in t["files"]): raise ValueError("Invalid task scope")
        if creator and any(not permitted_source(path) for path in t["files"]):raise ValueError("Creator3D plan may only choose .gd/.tscn/.tres/.json under src/")
        if scope is not None and any(path not in scope for path in t["files"]): raise ValueError("Plan exceeds specified file scope")
        if len(set(t["files"])) != len(t["files"]): raise ValueError("Duplicate task paths")
        if len(t["title"]) > 100: raise ValueError("Task title exceeds 100 characters; use a short title")
        if len(t["acceptance"]) > 320: raise ValueError("Task acceptance exceeds 320 characters; divide into smaller tasks")
    if creator and empty_entry and "src/main.gd" not in tasks[0]["files"]:raise ValueError("Initial Creator3D task must implement src/main.gd entrypoint")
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
