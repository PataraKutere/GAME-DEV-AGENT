"""Compact, range-addressed edits for existing single-file Godot tasks.

Only numbered lines that the model actually saw may be replaced. The model
does not echo the old code, choose filenames, or control the patch mechanism.
"""
import json
from copy import deepcopy
from .context import collect, excerpt_context, resolve
import re

SCHEMA={
    "type":"object","additionalProperties":False,"required":["edits"],
    "properties":{"edits":{"type":"array","minItems":1,"maxItems":4,"items":{
        "type":"object","additionalProperties":False,"required":["start","end","new"],
        "properties":{"start":{"type":"integer","minimum":1},"end":{"type":"integer","minimum":1},"new":{"type":"string"}}
    }}}
}
SYSTEM=(
    'Return only compact JSON: {"edits":[{"start":4,"end":4,"new":"replacement code"}]}. '
    'Numbers are inclusive original visible line numbers, not code. Replace at most 4 small ranges '
    '(24 lines per range); include only replacement code with original indentation. '
    'To insert, replace a visible anchor line with that line plus the insertion. '
    'Single-line replacements stay at the original indentation; use a multi-line range for structural changes. Keep unchanged code outside your ranges. Implement only the current task, not the entire mission. '
    'Use existing resource paths and APIs; no commands, no new files, no explanation.'
)

def available(root,task,engine):
    files=task.get("files",[])
    return engine=="godot" and len(files)==1 and files[0].endswith(".gd") and resolve(root,files[0]).is_file()

def prepare(root,task,idea,error,*,limit=6500):
    path=task["files"][0]
    try: context=collect(root,[path],limit)
    except ValueError as exc:
        if "Context limit" not in str(exc):raise
        context=excerpt_context(root,[path],task["title"]+" "+task["acceptance"]+" "+error,limit)
    if path in context.get("files",{}):
        raw=context["files"][path]
        windows=[{"start_line":1,"text":raw}]
    else:windows=context.get("excerpts",{}).get(path,[])
    lines={}
    numbered=[]
    for window in windows:
        rows=[]
        for n,line in enumerate(window["text"].splitlines(keepends=True),window["start_line"]):
            lines[n]=line
            rows.append(f"{n}|{line.rstrip(chr(10)).rstrip(chr(13))}")
        numbered.append("\n".join(rows))
    if not lines:raise ValueError("No visible lines for compact repair")
    return {"path":path,"context":context,"lines":lines,"windows":numbered,
            "bounds":[(w["start_line"],w["start_line"]+len(w["text"].splitlines())-1) for w in windows]}

def range_schema(prepared):
    """Grammar-constrain local models to line numbers actually supplied."""
    schema=deepcopy(SCHEMA)
    allowed=sorted(prepared["lines"])
    fields=schema["properties"]["edits"]["items"]["properties"]
    for name in ("start","end"):
        fields[name]={"type":"integer","enum":allowed}
    return schema

def anchor_options(prepared):
    """Retry using exact source anchors instead of invented line numbers.

    Only unique, contiguous visible blocks are offered. Each ID refers to
    original text; the existing scope, overlap and compiler guards still apply.
    """
    lines=prepared["lines"]
    options={}
    visible=["".join(lines[i] for i in range(a,b+1)) for a,b in prepared["bounds"]]
    # Include nonblank unique anchor lines and whole short functions (useful
    # when adding UI code to _ready or changing one complete callback).
    for a,b in prepared["bounds"]:
        for n in range(a,b+1):
            if not lines[n].strip():continue
            candidates=[(n,n)]
            if re.match(r"^(?:static )?func\s+",lines[n]):
                end=n
                while end<b and end-n<23 and (not lines[end+1].strip() or lines[end+1].startswith((" ","\t"))):
                    end+=1
                if end>n:candidates.append((n,end))
            for start,end in candidates:
                old="".join(lines[i] for i in range(start,end+1))
                if sum(window.count(old) for window in visible)!=1:
                    continue
                options[f"L{start}" if start==end else f"F{start}"]=(start,end)
    if not options:raise ValueError("No unique visible source anchor")
    return options

def anchor_schema(options):
    schema=deepcopy(SCHEMA)
    item=schema["properties"]["edits"]["items"]
    item["required"]=["anchor","new"]
    item["properties"]={"anchor":{"type":"string","enum":list(options)},"new":{"type":"string"}}
    return schema

ANCHOR_SYSTEM=(
    'Return ONLY {"edits":[{"anchor":"L7","new":"replacement code"}]}. '
    'Select exact IDs from allowed_anchors; never invent a line number or ID. '
    'L means a single original line, F means a short function block. '
    'Show the full replacement for that anchor; include the original line plus new code to insert. '
    'Select at most four nonoverlapping anchors, preserve indentation and unrelated functionality. '
    'Do not echo line numbers or IDs in the code. No filenames or commands.'
)

def anchor_prompt(prepared,options,task,idea,error,resources,symbols):
    data=json.loads(prompt(prepared,task,idea,error,resources,symbols))
    data["allowed_anchors"]=[{"id":key,"start":a,"end":b} for key,(a,b) in options.items()]
    return json.dumps(data,ensure_ascii=False,separators=(",",":"))

def resolve_anchors(value,prepared,options):
    if not isinstance(value,dict) or set(value)!={"edits"} or not isinstance(value["edits"],list):
        raise ValueError("Expected anchored edits object")
    items=[]
    for item in value["edits"]:
        if not isinstance(item,dict) or set(item)!={"anchor","new"} or not isinstance(item["anchor"],str) or item["anchor"] not in options:
            raise ValueError("Unknown visible anchor ID")
        start,end=options[item["anchor"]]
        items.append({"start":start,"end":end,"new":item["new"]})
    return resolve_ranges({"edits":items},prepared)

def prompt(prepared,task,idea,error,resources,symbols):
    return json.dumps({"task":task,"mission_context":idea,"allowed_edit_paths":[prepared["path"]],
        "numbered_source":prepared["windows"],"visible_ranges":prepared["bounds"],"existing_resources":resources,
        "read_only_symbols":symbols,"previous_error":error[:300]},
        ensure_ascii=False,separators=(",",":"))

def resolve_ranges(value,prepared):
    if not isinstance(value,dict) or set(value)!={"edits"}:raise ValueError("Expected compact edits object")
    items=value["edits"]
    if not isinstance(items,list) or not 1<=len(items)<=4:raise ValueError("Invalid compact edit count")
    chosen=[];used=set();size=0
    for item in items:
        if not isinstance(item,dict) or set(item)!={"start","end","new"}:raise ValueError("Invalid compact edit schema")
        start,end,new=item["start"],item["end"],item["new"]
        if type(start)!=int or type(end)!=int or not 1<=start<=end or end-start>=24:
            raise ValueError("Invalid compact line range")
        if not any(a<=start<=end<=b for a,b in prepared["bounds"]):
            raise ValueError(f"Compact range is not entirely visible: requested {start}-{end}; visible ranges {prepared['bounds']}. Select only a range inside one visible window.")
        ids=set(range(start,end+1))
        if ids&used:raise ValueError("Overlapping compact ranges")
        used|=ids
        if not isinstance(new,str) or not new.strip() or len(new)>2000:
            raise ValueError("Compact replacement too large or empty")
        size+=len(new)
        if size>3500:raise ValueError("Compact response exceeds edit budget")
        old="".join(prepared["lines"][n] for n in range(start,end+1))
        # A one-line substitution is contractually at the same nesting level.
        # Weak models sometimes omit the leading tab entirely. The trusted old
        # line supplies it, never a guessed indent. Structural changes require
        # a multi-line range and their supplied indentation remains untouched.
        if start==end and len(new.splitlines())==1 and old.strip():
            indent=re.match(r"^[ \t]*",old).group()
            supplied=re.match(r"^[ \t]*",new).group()
            if indent and not supplied:new=indent+new
            elif supplied!=indent:raise ValueError("Compact single-line replacement changes indentation; use a structural range")
        if old.endswith("\n") and not new.endswith("\n"):new+="\n"
        if old==new:raise ValueError("Compact range makes no change")
        chosen.append((start,{"path":prepared["path"],"old":old,"new":new}))
    return [e for _,e in sorted(chosen,key=lambda x:x[0],reverse=True)]
