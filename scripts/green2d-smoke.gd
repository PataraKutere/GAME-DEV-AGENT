extends SceneTree
## Trusted mechanical smoke of the locked template; no model-authored executable tests.
var root_game: Node
var failures: int = 0

func assert_true(ok: bool, label: String) -> void:
	if ok:
		print("PASS GREEN2D ", label)
	else:
		failures += 1
		print("FAIL GREEN2D ", label)

func _initialize() -> void:
	call_deferred("run_checks")

func run_checks() -> void:
	root_game = load("res://main.tscn").instantiate()
	root.add_child(root_game)
	await process_frame
	assert_true(root_game.state == "menu", "play menu")
	assert_true(root_game.play_button.visible, "visible play")
	root_game.play_button.pressed.emit()
	await physics_frame
	assert_true(root_game.state == "playing" and not root_game.menu.visible, "start")
	var initial: Vector2 = root_game.player_position
	var hp: int = root_game.health
	Input.action_press("ui_right")
	for _i in range(76):
		await physics_frame
	Input.action_release("ui_right")
	assert_true(root_game.player_position.x > initial.x + 100.0, "keyboard movement")
	assert_true(root_game.score >= 1, "actual collection and score")
	assert_true(root_game.health < hp, "actual hazard damage")
	root_game.restart_button.pressed.emit()
	await physics_frame
	assert_true(root_game.health == hp and root_game.score == 0 and root_game.player_position.distance_to(initial) < 2.0, "restart resets state")
	root_game.queue_free()
	await process_frame
	if failures == 0:
		print("PASS GREEN2D mechanics and no crash")
	quit(1 if failures else 0)
