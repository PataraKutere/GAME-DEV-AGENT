extends SceneTree
# Tool-owned 3D gate. Compare idle motion against actual movement action in
# the active 3D scene; only enabled collision-bearing world objects count.
const FRAMES := 18
const LIMIT := 4096
const ACTIONS := ["move_right", "move_left", "move_forward", "move_backward", "ui_right", "ui_left", "ui_up", "ui_down"]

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

# Compare equal idle windows before input. An already-moving vehicle or
# runner may still respond to control; ambient acceleration alone is not
# evidence. Stable baseline and changed input displacement are both required.
func _responses(start: Dictionary, pre: Dictionary, idle: Dictionary, finish: Dictionary) -> Dictionary:
    var responsive: Dictionary = {}
    var stable := 0
    var ambient := 0
    for key in start:
        if not pre.has(key) or not idle.has(key) or not finish.has(key):
            continue
        var d0: Vector3 = pre[key] - start[key]
        var d1: Vector3 = idle[key] - pre[key]
        var d2: Vector3 = finish[key] - idle[key]
        var variation := d0.distance_to(d1)
        if variation > 0.045 + 0.15 * maxf(d0.length(),d1.length()):
            continue
        stable += 1
        if d1.length() > 0.035:
            ambient += 1
        if d2.length() > 0.035 and d2.distance_to(d1) > maxf(0.05,variation*3.0+0.015):
            responsive[key] = true
    return {"ids":responsive,"stable":stable,"ambient":ambient}

# Geometric camera-frustum observation, not rendered-pixel proof. The test
# samples mesh bounds and center-screen ray to handle large ground planes.
func _mesh_in_camera(camera: Camera3D, mesh: MeshInstance3D) -> bool:
    if mesh.mesh == null or not mesh.is_visible_in_tree() or (camera.cull_mask & mesh.layers) == 0:
        return false
    var bounds := mesh.get_aabb()
    if bounds.size.length_squared() < 0.000001:
        return false
    var center := bounds.get_center()
    if camera.is_position_in_frustum(mesh.to_global(center)):
        return true
    for i in range(8):
        if camera.is_position_in_frustum(mesh.to_global(bounds.get_endpoint(i))):
            return true
    var screen_center := camera.get_viewport().get_visible_rect().get_center()
    var origin := camera.project_ray_origin(screen_center)
    var direction := camera.project_ray_normal(screen_center)
    # A ray hit inside the camera's actual near/far interval counts. This
    # tests the mesh's bounds, not occlusion, shadows or artistic quality.
    var hit = bounds.intersects_segment(mesh.to_local(origin + direction * camera.near), mesh.to_local(origin + direction * camera.far))
    return hit != null

func _camera_frame(scene: Node, camera: Camera3D) -> Dictionary:
    var seen: Dictionary = {}
    var count := 0
    if not is_instance_valid(scene) or scene != current_scene or not is_instance_valid(camera) or not scene.is_ancestor_of(camera):
        return {"count":0,"bodies":seen}
    for node in _nodes(scene):
        if node is MeshInstance3D and _mesh_in_camera(camera,node):
            count += 1
            var parent := node.get_parent()
            while parent != null and parent != scene:
                if parent is CollisionObject3D:
                    seen[parent.get_instance_id()] = true
                    break
                parent = parent.get_parent()
    return {"count":count,"bodies":seen}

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
        return {"status":"unsupported","action":action,"frames":0,"idle_moving":0,"touch_moving":0,"new_moving":0,"responsive_moving":0,"stable_baseline":0}
    for frame in range(FRAMES):
        await physics_frame
    var before := _positions(scene)
    for frame in range(FRAMES):
        await physics_frame
    var pre := _positions(scene)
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
    var idle_motion := _changed(pre,idle)
    var touch_motion := _changed(idle,finish)
    var newly_moving := 0
    for key in touch_motion:
        if before.has(key) and not idle_motion.has(key):
            newly_moving += 1
    var response := _responses(before,pre,idle,finish)
    return {"status":"observed" if response.ids.size() > 0 else "no_motion","action":action,"frames":FRAMES,"idle_moving":idle_motion.size(),"touch_moving":touch_motion.size(),"new_moving":newly_moving,"responsive_moving":response.ids.size(),"stable_baseline":response.stable}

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
    var candidates: Array[String] = []
    # Prefer an actual registered touchscreen movement button when present;
    # arbitrary custom gestures are still not inferred to be supported.
    for node in _nodes(scene):
        if node is TouchScreenButton and node.is_visible_in_tree() and (node.shape != null or node.texture_normal != null):
            var key := str(node.action)
            if key in ACTIONS and InputMap.has_action(key) and key not in candidates:
                candidates.append(key)
    for candidate in ACTIONS:
        if InputMap.has_action(candidate) and candidate not in candidates:
            candidates.append(candidate)
    if candidates.is_empty():
        printerr("Creator3D has no supported movement action")
        quit(3)
        return
    var result: Dictionary = {}
    var action := ""
    for candidate in candidates:
        result = await _motion_action(scene,candidate)
        if not is_instance_valid(scene) or scene != current_scene:
            printerr("Creator3D active scene changed during input")
            quit(3)
            return
        if not result.response.ids.is_empty():
            action = candidate
            break
    if action.is_empty():
        printerr("Creator3D input caused no new collision-bearing world movement")
        quit(3)
        return
    var before_frame: Dictionary = result.before_frame
    var idle_camera: Camera3D = result.idle_camera
    var camera_start: Vector3 = result.camera_start
    var idle: Dictionary = result.idle
    var finish: Dictionary = result.finish
    var idle_motion: Dictionary = result.idle_motion
    var input_motion: Dictionary = result.input_motion
    var newly_moving: int = result.newly_moving
    var response: Dictionary = result.response
    var end_camera := scene.get_viewport().get_camera_3d()
    var after_frame := _camera_frame(scene,end_camera)
    var controlled_visible := 0
    var follows_near_actor := false
    for key in response.ids:
        if before_frame.bodies.has(key) or after_frame.bodies.has(key):
            controlled_visible += 1
        if is_instance_valid(end_camera) and end_camera == idle_camera:
            var camera_delta := end_camera.global_position - camera_start
            var body_delta: Vector3 = finish[key] - idle[key]
            if camera_delta.length() > 0.035 and camera_delta.dot(body_delta) > 0.0 and end_camera.global_position.distance_to(finish[key]) <= 3.0:
                follows_near_actor = true
    if before_frame.count < 1 or after_frame.count < 1:
        printerr("Creator3D active camera sees no sampled visible world geometry before or after movement")
        quit(3)
        return
    # First-person rigs may not render the player body; accept a near camera
    # that actually follows the moving body with visible world geometry.
    if controlled_visible < 1 and not follows_near_actor:
        printerr("Creator3D moving body has no visible mesh in camera and no observed near-follow camera")
        quit(3)
        return
    print("GDA_CREATOR3D_CAMERA ", JSON.stringify({"schema":1,"before_meshes":before_frame.count,"after_meshes":after_frame.count,"controlled_mesh_bodies":controlled_visible,"near_follow_camera":follows_near_actor,"rendered_pixels_verified":false}))
    print("GDA_CREATOR3D_PROBE ", JSON.stringify({"schema":2,"action":action,"frames_per_phase":FRAMES,"active_camera":true,"visible_meshes":meshes,"collision_shapes":collisions,"idle_moving":idle_motion.size(),"input_moving":input_motion.size(),"new_moving":newly_moving,"responsive_moving":response.ids.size(),"stable_baseline":response.stable,"ambient_moving":response.ambient}))
    var touch := await _observe_touch(scene,action)
    print("GDA_CREATOR3D_TOUCH ", JSON.stringify(touch))
    quit(0)

func _motion_action(scene: Node, action: String) -> Dictionary:
    var start := _positions(scene)
    for frame in range(FRAMES):
        await physics_frame
    var pre := _positions(scene)
    for frame in range(FRAMES):
        await physics_frame
    var idle := _positions(scene)
    if not is_instance_valid(scene) or scene != current_scene:
        return {"response":{"ids":{}}}
    var idle_camera := scene.get_viewport().get_camera_3d()
    var before_frame := _camera_frame(scene,idle_camera)
    var camera_start := idle_camera.global_position if is_instance_valid(idle_camera) else Vector3.ZERO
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
    var idle_motion := _changed(pre,idle)
    var input_motion := _changed(idle,finish)
    var newly_moving := 0
    for key in input_motion:
        if start.has(key) and not idle_motion.has(key):
            newly_moving += 1
    var response := _responses(start,pre,idle,finish)
    return {"before_frame":before_frame,"idle_camera":idle_camera,"camera_start":camera_start,"idle":idle,"finish":finish,"idle_motion":idle_motion,"input_motion":input_motion,"newly_moving":newly_moving,"response":response}
