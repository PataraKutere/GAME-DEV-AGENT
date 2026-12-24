extends SceneTree
# Tool-owned data-only Godot scenario runner. No model-written test scripts.
func _initialize() -> void:
    call_deferred("_run")

func _read(scene: Node, test: Dictionary) -> Variant:
    if not is_instance_valid(scene) or scene != current_scene:
        return null
    var node := scene.get_node_or_null(NodePath(test["node"]))
    if not is_instance_valid(node):
        return null
    var property: String = test["property"]
    var found := false
    for item in node.get_property_list():
        if item["name"] == property:
            found = true
            break
    if not found:
        return null
    var value = node.get(property)
    if typeof(value) in [TYPE_BOOL, TYPE_INT, TYPE_FLOAT]:
        return value
    if typeof(value) == TYPE_STRING and value.length() <= 160:
        return value
    return null

func _action(action: String, pressed: bool) -> void:
    var event := InputEventAction.new()
    event.action = action
    event.pressed = pressed
    event.strength = 1.0 if pressed else 0.0
    Input.parse_input_event(event)
    if pressed:
        Input.action_press(action)
    else:
        Input.action_release(action)

func _emit(index: int, state: String, before: Variant = null, after: Variant = null) -> void:
    print("GDA_GAMEPLAY_CASE ", JSON.stringify({"index":index,"state":state,"before":before,"after":after}))

func _run() -> void:
    var args := OS.get_cmdline_user_args()
    if args.size() != 1:
        quit(2)
        return
    var contract = JSON.parse_string(FileAccess.get_file_as_string(args[0]))
    if not contract is Dictionary:
        quit(2)
        return
    var tests: Array = contract["cases"]
    var main_path: String = ProjectSettings.get_setting("application/run/main_scene","")
    for i in range(tests.size()):
        var test: Dictionary = tests[i]
        if change_scene_to_file(main_path) != OK:
            quit(3)
            return
        for f in range(12):
            await physics_frame
        var scene := current_scene
        var before = _read(scene,test)
        if before == null:
            _emit(i,"missing_node_or_property")
            continue
        var unsupported := false
        for step in test["steps"]:
            if step["action"] != "wait" and not InputMap.has_action(step["action"]):
                unsupported = true
        if unsupported:
            _emit(i,"unsupported_action")
            continue
        for step in test["steps"]:
            var action: String = step["action"]
            if action != "wait":
                _action(action,true)
            for f in range(int(step["frames"])):
                await physics_frame
            if action != "wait":
                _action(action,false)
            await physics_frame
        if not is_instance_valid(scene) or scene != current_scene:
            _emit(i,"scene_changed")
            continue
        var after = _read(scene,test)
        if after == null:
            _emit(i,"missing_node_or_property")
            continue
        _emit(i,"observed",before,after)
    quit(0)
