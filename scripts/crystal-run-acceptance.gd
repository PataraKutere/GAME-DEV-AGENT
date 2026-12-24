extends SceneTree
# Trusted runtime acceptance, external to model-editable source.
func _initialize() -> void:
    call_deferred("_run")
func require(ok: bool, message: String) -> bool:
    if not ok:
        push_error("Crystal acceptance: " + message)
        quit(1)
    return ok
func game() -> Node:
    var scene := load("res://main.tscn") as PackedScene
    var instance := scene.instantiate()
    root.add_child(instance)
    return instance
func _run() -> void:
    var g := game()
    g.set_process(false)
    var label := g.get_node("ScoreLabel") as Label
    if not require(label.text == "Crystals: 0/8 | Time: 60", "initial HUD"): return
    if not require(g.crystals.size() == 8 and g.timer.wait_time == 60.0, "existing mechanics"): return
    g.player.position = g.crystals[0].position
    g._process(0.0)
    if not require(g.score == 1 and label.text.begins_with("Crystals: 1/8 | Time: "), "actual collection HUD"): return
    for i in range(7):
        g.player.position = g.crystals[0].position
        g._process(0.0)
    if not require(g.score == 8 and g.timer.is_stopped() and label.text == "YOU WIN | Score: 8/8", "victory outcome"): return
    g.queue_free()
    await process_frame
    var t := game()
    t.set_process(false)
    t.player.position = t.crystals[0].position
    t._process(0.0)
    t.timer.stop()
    t.timer.timeout.emit()
    if not require(t.get_node("ScoreLabel").text == "TIME UP | Score: 1/8", "timeout with one crystal"): return
    print("PASS Crystal Run: initial HUD, actual collection, eight-crystal victory, timeout")
    quit(0)
