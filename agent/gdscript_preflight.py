"""Cheap nonexecuting checks for known Godot 4 source-generation failures.

Only checks changed Creator3D scripts before commit. Not a compiler; the
independent isolated Godot parser and runtime remain mandatory.
"""
import re

# Read-only Godot 4 class/API guidance from concrete compiler regression.
GODOT4_GUIDE = (
    "Godot 4 ONLY: use CharacterBody3D with velocity and move_and_slide(), "
    "CollisionShape3D child of a physics body; assign size to BoxShape3D or BoxMesh, NEVER CharacterBody3D. Declare player: CharacterBody3D and camera: Camera3D so invalid properties fail compilation. Camera3D (current=true), keep mesh attached to the moving body in third person. Position the camera after add_child then look_at the actor; for first person parent the camera to the body and frame visible world geometry. "
    "DirectionalLight3D, StandardMaterial3D, BoxMesh, BoxShape3D.size (not extents). "
    "InputMap is a singleton: InputMap.add_action(), InputEventKey.new(), "
     "physical_keycode=KEY_D, InputMap.action_add_event(). Call InputMap.add_action before reading a custom action; OR use an existing ui_right action. Assign velocity once from combined inputs, not two overwriting if/else blocks. "
    "Never use Godot 3 SpatialMaterial, CubeMesh, Quat, InputMap.new or unfinished expressions. "
    "A requested movement touch button must be a visible TouchScreenButton with a RectangleShape2D or texture_normal, action set to the same registered movement action, and positioned inside viewport. Use rotation=Vector3(...), player.velocity = Vector3(...), then player.move_and_slide() with zero arguments. On Node3D use get_viewport().get_visible_rect() and type-check event is InputEventScreenTouch before event.position. Use BoxShape3D.size, not extents. Finish every function, bracket and string."
)

def code_mask(source):
    """Replace comments and string contents with spaces, retaining line numbers."""
    out=[]; i=0; quote=None
    while i<len(source):
        c=source[i]
        if quote is not None:
            if c=="\\" and i+1<len(source):
                out.extend("\n" if x=="\n" else " " for x in source[i:i+2]);i+=2;continue
            if source.startswith(quote,i):
                out.extend(" "*len(quote));i+=len(quote);quote=None;continue
            if c=="\n" and len(quote)==1:raise ValueError("Unclosed GDScript string at line "+str(source.count("\n",0,i)+1))
            out.append("\n" if c=="\n" else " ");i+=1;continue
        if c=="#":
            end=source.find("\n",i)
            if end<0:end=len(source)
            out.extend(" "*(end-i));i=end;continue
        if c in "'\"":
            quote=c*3 if source.startswith(c*3,i) else c
            out.extend(" "*len(quote));i+=len(quote);continue
        out.append(c);i+=1
    if quote is not None:raise ValueError("Unclosed GDScript string at end of file")
    return "".join(out)

def check_source(source, path="src/main.gd", *, bootstrap=False):
    masked=code_mask(source)
    stack=[]; line=1; pairs={")":"(","]":"[","}":"{"}
    for char in masked:
        if char=="\n":line+=1
        elif char in "([{":stack.append((char,line))
        elif char in pairs:
            if not stack or stack.pop()[0]!=pairs[char]:raise ValueError(f"{path}:{line}: mismatched delimiter; complete the expression")
    if stack:raise ValueError(f"{path}:{stack[-1][1]}: unclosed {stack[-1][0]}; complete the expression")
    old={"DirectionalLight":"DirectionalLight3D","SpatialMaterial":"StandardMaterial3D","CubeMesh":"BoxMesh","Quat":"Quaternion","KinematicBody":"CharacterBody3D","Spatial":"Node3D"}
    for name,replacement in old.items():
        m=re.search(r"\b"+name+r"\s*(?:\.new\s*\(|\()",masked)
        if m:raise ValueError(f"{path}:{masked.count(chr(10),0,m.start())+1}: Godot 3 API {name}; use Godot 4 {replacement}")
    m=re.search(r"\bInputMap\s*\.\s*(?:new|bind_action|load_defaultBindings)\s*\(",masked)
    if m:raise ValueError(f"{path}:{masked.count(chr(10),0,m.start())+1}: InputMap is a Godot 4 singleton; use add_action/action_add_event")
    m=re.search(r"\.move_and_slide\s*\(\s*[^)\s]",masked)
    if m:raise ValueError(f"{path}:{masked.count(chr(10),0,m.start())+1}: Godot 4 body.move_and_slide() takes zero arguments; assign body.velocity before calling")
    m=re.search(r"\.shape\.extents\s*=",masked)
    if m:raise ValueError(f"{path}:{masked.count(chr(10),0,m.start())+1}: Godot 4 BoxShape3D uses size, not extents")
    if bootstrap and not re.search(r"(?m)^\s*func\s+_physics_process\s*\(",masked):
        raise ValueError(f"{path}: initial playable source lacks _physics_process; implement real movement")
    return True
