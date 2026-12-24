extends SceneTree
# Tool-owned 3D gate. Compare idle motion against actual movement action in
# the active 3D scene; only enabled collision-bearing world objects count.
const FRAMES := 18
const LIMIT := 4096
const ACTIONS := ["move_right", "move_left", "move_forward", "move_backward", "ui_right", "ui_left"]

func _initialize() -> void:
    call_deferred("_inspect")

func _nodes(scene: Node) -> Array[Node]:
    var result: Array[Node] = []
    var pending: Array[Node] = [scene]
    while not pending.is_empty() and result.size() < LIMIT:
        var node: Node = pending.pop_back()
        if not is_instance_valid(node):
            continue
        result.append(node)
        for child in node.get_children():
            pending.append(child)
    return result

func _positions(scene: Node) -> Dictionary:
    var result: Dictionary = {}
    if not is_instance_valid(scene) or scene != current_scene:
        return result
    for node in _nodes(scene):
        if node is CollisionShape3D and node.shape != null and not node.disabled and node.get_parent() is CollisionObject3D:
            var body: CollisionObject3D = node.get_parent()
            result[body.get_instance_id()] = body.global_position
    return result

func _changed(a: Dictionary, b: Dictionary) -> Dictionary:
    var moved: Dictionary = {}
    for key in a:
        if b.has(key) and a[key].distance_to(b[key]) > 0.035:
            moved[key] = true
    return moved

# Real screen-touch input to an actual Godot touchscreen movement button.
# Unsupported custom gesture systems remain unverified, never guessed.
func _observe_touch(scene: Node, action: String) -> Dictionary:
    var viewport := scene.get_viewport()
    var point := Vector2.ZERO
    var found := false
    for node in _nodes(scene):
        if node is TouchScreenButton and node.is_visible_in_tree() and str(node.action) == action:
            var center := Vector2.ZERO
            if node.shape != null:
                if node.shape_centered and node.texture_normal != null:
                    center = node.texture_normal.get_size() * 0.5
                elif not node.shape_centered and node.shape is RectangleShape2D:
                    center = node.shape.size * 0.5
            elif node.texture_normal != null:
                center = node.texture_normal.get_size() * 0.5
            else:
                continue
            point = node.get_global_transform_with_canvas() * center
            if viewport.get_visible_rect().has_point(point):
                found = true
                break
    if not found:
        return {"status":"unsupported","action":action,"frames":0,"idle_moving":0,"touch_moving":0,"new_moving":0}
    for frame in range(FRAMES):
        await physics_frame
    var before := _positions(scene)
    for frame in range(FRAMES):
        await physics_frame
    var idle := _positions(scene)
    var event := InputEventScreenTouch.new()
    event.index = 0
    event.position = point
    event.pressed = true
    viewport.push_input(event, true)
    for frame in range(FRAMES):
        await physics_frame
    var finish := _positions(scene)
    var released := InputEventScreenTouch.new()
    released.index = 0
    released.position = point
    released.pressed = false
    viewport.push_input(released, true)
    var idle_motion := _changed(before,idle)
    var touch_motion := _changed(idle,finish)
    var newly_moving := 0
    for key in touch_motion:
        if before.has(key) and not idle_motion.has(key):
            newly_moving += 1
    return {"status":"observed" if newly_moving > 0 else "no_motion","action":action,"frames":FRAMES,"idle_moving":idle_motion.size(),"touch_moving":touch_motion.size(),"new_moving":newly_moving}

func _inspect() -> void:
    if change_scene_to_file(str(ProjectSettings.get_setting("application/run/main_scene", ""))) != OK:
        printerr("Creator3D probe cannot launch scene")
        quit(3)
        return
    for frame in range(12):
        await process_frame
    var scene := current_scene
    if not is_instance_valid(scene) or not scene is Node3D:
        printerr("Creator3D active root is not Node3D")
        quit(3)
        return
    var active := scene.get_viewport().get_camera_3d()
    var meshes := 0
    var collisions := 0
    for node in _nodes(scene):
        if node is MeshInstance3D and node.mesh != null and node.is_visible_in_tree():
            meshes += 1
        if node is CollisionShape3D and node.shape != null and not node.disabled and node.get_parent() is CollisionObject3D:
            collisions += 1
    if not is_instance_valid(active) or not scene.is_ancestor_of(active) or meshes < 1 or collisions < 1:
        printerr("Creator3D active camera, visible mesh or enabled 3D collision shape absent")
        quit(3)
        return
    var action := ""
    for candidate in ACTIONS:
        if InputMap.has_action(candidate):
            action = candidate
            break
    if action.is_empty():
        printerr("Creator3D has no supported movement action")
        quit(3)
        return
    var start := _positions(scene)
    for frame in range(FRAMES):
        await physics_frame
    var idle := _positions(scene)
    var event := InputEventAction.new()
    event.action = action
    event.pressed = true
    event.strength = 1.0
    Input.parse_input_event(event)
    Input.action_press(action)
    for frame in range(FRAMES):
        await physics_frame
    event = InputEventAction.new()
    event.action = action
    event.pressed = false
    Input.parse_input_event(event)
    Input.action_release(action)
    var finish := _positions(scene)
    var idle_motion := _changed(start,idle)
    var input_motion := _changed(idle,finish)
    var newly_moving := 0
    for key in input_motion:
        if start.has(key) and not idle_motion.has(key):
            newly_moving += 1
    if newly_moving < 1 or not is_instance_valid(scene) or scene != current_scene:
        printerr("Creator3D input caused no new collision-bearing world movement")
        quit(3)
        return
    print("GDA_CREATOR3D_PROBE ", JSON.stringify({"schema":1,"action":action,"frames_per_phase":FRAMES,"active_camera":true,"visible_meshes":meshes,"collision_shapes":collisions,"idle_moving":idle_motion.size(),"input_moving":input_motion.size(),"new_moving":newly_moving}))
    var touch := await _observe_touch(scene,action)
    print("GDA_CREATOR3D_TOUCH ", JSON.stringify(touch))
    quit(0)
