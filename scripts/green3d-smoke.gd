extends SceneTree
var failures: int = 0
func check(ok: bool, label: String) -> void:
	if ok: print("PASS GREEN3D ", label)
	else:
		failures += 1
		print("FAIL GREEN3D ", label)
func _initialize() -> void:
	call_deferred("run_checks")
func run_checks() -> void:
	var game = load("res://main.tscn").instantiate()
	root.add_child(game)
	await process_frame
	check(game is Node3D and game.player is CharacterBody3D, "real 3D scene and body")
	check(game.camera is Camera3D and game.camera.current, "active Camera3D")
	check(game.get_node("Sun") is DirectionalLight3D and game.get_node("Fill") is OmniLight3D, "real lighting")
	check(game.hud is Control and game.play_button.visible, "HUD and play control")
	game.play_button.pressed.emit()
	await physics_frame
	var initial: Vector3 = game.player.position
	var previous_cam: Vector3 = game.camera.position
	Input.action_press("ui_right")
	for i in range(26): await physics_frame
	Input.action_release("ui_right")
	check(game.player.position.x > initial.x + 1.4 and game.player.position.x < 2.4, "real input movement")
	check(game.camera.position.x > previous_cam.x + 1.4, "camera follow")
	game.interact_button.pressed.emit()
	check(game.collected == 1 and not game.cores[0].visible and "ENERJİ 1" in game.hud.get_node("Status").text, "proximity interaction and HUD")
	game.restart_button.pressed.emit()
	await physics_frame
	check(game.collected == 0 and game.cores[0].visible and game.player.position.distance_to(initial) < 0.2, "restart")
	game.queue_free()
	await process_frame
	if failures == 0: print("PASS GREEN3D scene camera movement interaction HUD and no crash")
	quit(1 if failures else 0)
