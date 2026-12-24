extends SceneTree
# Tool-owned black-box launch probe. No target-specific game logic or fake scores.
const FRAME_COUNT := 12
const NODE_LIMIT := 4096
const INPUT_FRAMES := 18
const INPUT_ACTIONS := ["move_right", "move_left", "move_forward", "move_backward", "ui_right", "ui_left", "ui_up", "ui_down"]

func _initialize() -> void:
    call_deferred("_inspect")

func _inspect() -> void:
    var main_path = ProjectSettings.get_setting("application/run/main_scene", "")
    if not main_path is String or main_path.is_empty():
        printerr("GDA probe: no main scene configured")
        quit(3)
        return
    var result := change_scene_to_file(main_path)
    if result != OK:
        printerr("GDA probe: unable to instantiate main scene: ", result)
        quit(3)
        return
    for frame in range(FRAME_COUNT):
        await process_frame
    var scene := current_scene
    if not is_instance_valid(scene) or not scene.is_inside_tree():
        printerr("GDA probe: main scene did not remain active")
        quit(3)
        return
    var counts: Dictionary = {}
    var stack: Array[Node] = [scene]
    var total := 0
    var meshes := 0
    var controls := 0
    var collision_nodes := 0
    while not stack.is_empty() and total < NODE_LIMIT:
        var node: Node = stack.pop_back()
        if not is_instance_valid(node):
            continue
        total += 1
        var kind := node.get_class()
        counts[kind] = int(counts.get(kind, 0)) + 1
        if node is MeshInstance3D and node.mesh != null:
            meshes += 1
        if node is Control:
            controls += 1
        if node is CollisionObject2D or node is CollisionObject3D:
            collision_nodes += 1
        for child in node.get_children():
            stack.push_back(child)
    var action_names: Array[String] = []
    for action in InputMap.get_actions():
        if action_names.size() >= 128:
            break
        action_names.push_back(str(action).left(80))
    action_names.sort()
    var viewport := scene.get_viewport()
    var report := {
        "schema": 2,
        "kind": "godot_runtime_launch",
        "engine_version": str(Engine.get_version_info().get("string", "")),
        "main_scene": str(main_path),
        "root_type": scene.get_class(),
        "frames_observed": FRAME_COUNT,
        "node_count": total,
        "node_count_capped": not stack.is_empty(),
        "node_types": counts,
        "mesh_instances": meshes,
        "controls": controls,
        "collision_objects": collision_nodes,
        "camera_3d_active": is_instance_valid(viewport.get_camera_3d()),
        "camera_2d_active": is_instance_valid(viewport.get_camera_2d()),
        "input_actions": action_names,
        "full_gameplay_verified": false,
        "physical_device_verified": false
    }
    report["input_observation"] = await _observe_input(scene)
    print("GDA_RUNTIME_PROBE ", JSON.stringify(report))
    quit(0)

# Measure idle movement separately from input-phase movement. This is a
# bounded black-box observation, never an assertion about game mechanics.
func _positions(scene: Node) -> Dictionary:
    var positions: Dictionary = {}
    if not is_instance_valid(scene) or scene != current_scene:
        return positions
    var stack: Array[Node] = [scene]
    var visited := 0
    while not stack.is_empty() and visited < NODE_LIMIT:
        var node: Node = stack.pop_back()
        if not is_instance_valid(node):
            continue
        visited += 1
        if node is Node3D:
            positions[node.get_instance_id()] = node.position
        elif node is Node2D:
            positions[node.get_instance_id()] = node.position
        for child in node.get_children():
            stack.push_back(child)
    return positions

func _changed(before: Dictionary, after: Dictionary) -> Dictionary:
    var moved: Dictionary = {}
    for key in before:
        if after.has(key):
            var a = before[key]
            var b = after[key]
            if typeof(a) == typeof(b) and a.distance_to(b) > 0.025:
                moved[key] = true
    return moved

# Independent baseline comparison. Handles either Vector2 or Vector3 and
# excludes unstable idle displacement rather than attributing it to input.
func _response_counts(start: Dictionary, pre: Dictionary, idle: Dictionary, finish: Dictionary) -> Dictionary:
    var count := 0
    var stable := 0
    for key in start:
        if not pre.has(key) or not idle.has(key) or not finish.has(key):
            continue
        var d0 = pre[key] - start[key]
        var d1 = idle[key] - pre[key]
        var d2 = finish[key] - idle[key]
        var variation: float = d0.distance_to(d1)
        if variation > 0.045 + 0.15 * maxf(d0.length(),d1.length()):
            continue
        stable += 1
        if d2.length() > 0.035 and d2.distance_to(d1) > maxf(0.05,variation*3.0+0.015):
            count += 1
    return {"count":count,"stable":stable}

func _observe_input(scene: Node) -> Dictionary:
    var first: Dictionary = {}
    for candidate in INPUT_ACTIONS:
        if not InputMap.has_action(candidate):
            continue
        var observation := await _observe_action(scene,candidate)
        if first.is_empty():
            first = observation
        if observation.get("responsive_moving",0) > 0:
            return observation
        if observation.status == "scene_changed_or_no_position_nodes":
            return observation
    if first.is_empty():
        return {"status":"no_supported_action","action":"","frames_per_phase":0,"idle_moving":0,"input_moving":0,"new_moving":0}
    return first

func _observe_action(scene: Node, action: String) -> Dictionary:
    var start := _positions(scene)
    for frame in range(INPUT_FRAMES):
        await physics_frame
    var pre := _positions(scene)
    for frame in range(INPUT_FRAMES):
        await physics_frame
    var idle := _positions(scene)
    if idle.is_empty():
        return {"status":"scene_changed_or_no_position_nodes","action":action,"frames_per_phase":0,"idle_moving":0,"input_moving":0,"new_moving":0}
    var event := InputEventAction.new()
    event.action = action
    event.pressed = true
    event.strength = 1.0
    Input.parse_input_event(event)
    Input.action_press(action)
    for frame in range(INPUT_FRAMES):
        await physics_frame
    event = InputEventAction.new()
    event.action = action
    event.pressed = false
    event.strength = 0.0
    Input.parse_input_event(event)
    Input.action_release(action)
    var finish := _positions(scene)
    if finish.is_empty():
        return {"status":"scene_changed_or_no_position_nodes","action":action,"frames_per_phase":0,"idle_moving":0,"input_moving":0,"new_moving":0}
    var idle_motion := _changed(pre,idle)
    var input_motion := _changed(idle,finish)
    var new_motion := 0
    for key in input_motion:
        if start.has(key) and not idle_motion.has(key):
            new_motion += 1
    var response := _response_counts(start,pre,idle,finish)
    return {"status":"observed","action":action,"frames_per_phase":INPUT_FRAMES,"idle_moving":idle_motion.size(),"input_moving":input_motion.size(),"new_moving":new_motion,"responsive_moving":response.count,"stable_baseline":response.stable}
