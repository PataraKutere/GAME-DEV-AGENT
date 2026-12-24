extends SceneTree
# Tool-owned black-box launch probe. No target-specific game logic or fake scores.
const FRAME_COUNT := 12
const NODE_LIMIT := 4096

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
        "schema": 1,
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
    print("GDA_RUNTIME_PROBE ", JSON.stringify(report))
    quit(0)
