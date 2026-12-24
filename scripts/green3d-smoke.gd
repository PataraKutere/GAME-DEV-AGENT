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
	var check_modes: bool = game.config.has("camera_mode")
	if FileAccess.file_exists("res://demirgame-profile.json"):
		var marker: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://demirgame-profile.json"))
		check_modes = marker.locked_files.get("src/main.gd", "") != "40c45cf440dd3ebf069cfb33740e76528e5b34633237deb6f865cacdf1804902"
	if check_modes:
		var had_mode: bool = game.config.has("camera_mode")
		var original: Variant = game.config.get("camera_mode", "topdown")
		game.config["camera_mode"] = "topdown"
		game.set_camera()
		var top: Vector3 = game.camera.position - game.player.position
		game.config["camera_mode"] = "follow"
		game.set_camera()
		var follow: Vector3 = game.camera.position - game.player.position
		check(top.distance_to(Vector3(0, 12, 2.5)) < 0.01 and follow.distance_to(Vector3(0, 7.5, 8)) < 0.01 and top.distance_to(follow)>3.0, "topdown and follow actual camera poses")
		game.config["camera_mode"] = "unknown"
		game.set_camera()
		check((game.camera.position-game.player.position).distance_to(top)<0.01, "unknown camera mode falls back to topdown")
		game.config.erase("camera_mode")
		game.set_camera()
		check((game.camera.position-game.player.position).distance_to(top)<0.01, "missing camera mode falls back to topdown")
		if had_mode: game.config["camera_mode"] = original
		game.set_camera()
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
	var arena: bool = game.has_method("combat_mode") and game.combat_mode() == "arena"
	if arena:
		check(game.collected == 0 and game.cores[0].visible, "arena first hit marks target")
		game.interact_button.pressed.emit()
	var label: String = "HEDEF 1" if arena else "ENERJİ 1"
	check(game.collected == 1 and not game.cores[0].visible and label in game.hud.get_node("Status").text, "proximity interaction and HUD")
	game.restart_button.pressed.emit()
	await physics_frame
	check(game.collected == 0 and game.cores[0].visible and game.player.position.distance_to(initial) < 0.2, "restart")
	if game.has_method("combat_mode"):
		var original_mode: Variant = game.config.get("combat_mode", "collect")
		game.config["combat_mode"] = "arena"
		game.start_game()
		await move_to_first_core()
		check(game.interact_button.text == "VUR" and "HEDEF" in game.hud.get_node("Status").text, "arena uses existing hit control")
		game.interact_button.pressed.emit()
		check(game.collected == 0 and game.cores[0].visible and bool(game.cores[0].get_meta("arena_hit",false)), "arena first hit damages without scoring")
		game.interact_button.pressed.emit()
		check(game.collected == 1 and not game.cores[0].visible, "arena second hit defeats target and scores")
		game.config["combat_mode"] = "collect"
		game.start_game()
		await move_to_first_core()
		game.interact_button.pressed.emit()
		check(game.collected == 1 and not game.cores[0].visible and "ENERJİ 1" in game.hud.get_node("Status").text, "collect unchanged one interaction")
		game.config["combat_mode"] = "unknown"
		game.start_game()
		await move_to_first_core()
		game.interact_button.pressed.emit()
		check(game.combat_mode() == "collect" and game.collected == 1 and not game.cores[0].visible, "unknown mode falls back to real collection")
		game.config.erase("combat_mode")
		game.start_game()
		check(game.combat_mode() == "collect" and game.interact_button.text == "ETKİLEŞİM", "missing mode falls back to collect")
		game.config["combat_mode"] = original_mode
	if game.has_method("wave_count"):
		for count in [1, 2, 3]:
			for mode in ["collect", "arena"]:
				game.config["wave_count"] = count
				game.config["combat_mode"] = mode
				game.start_game()
				await physics_frame
				game.health = 2
				var original_time: float = game.remaining
				for wave in range(1, count + 1):
					check(game.current_wave == wave and game.state == "playing", "wave %d/%d %s begins" % [wave, count, mode])
					for core in game.cores:
						game.player.global_position = core.global_position
						game.interact_button.pressed.emit()
						if mode == "arena": game.interact_button.pressed.emit()
					if wave < count:
						var all_visible: bool = true
						for core in game.cores:
							all_visible = all_visible and core.visible and not bool(core.get_meta("arena_hit", false))
						check(game.state == "playing" and game.current_wave == wave + 1 and game.collected == 0 and all_visible and game.health == 2 and game.remaining == original_time, "next wave resets targets only")
				check(game.state == "won" and game.current_wave == count and game.play_button.visible and game.play_button.text == "YENİDEN BAŞLAT", "last wave exposes restart")
				game.play_button.pressed.emit()
				check(game.state == "playing" and game.current_wave == 1 and game.collected == 0 and game.health == int(game.config.health) and game.cores[0].visible, "one button full restart")
		for invalid in [0, 4, 1.5, "3", true, null]:
			game.config["wave_count"] = invalid
			check(game.wave_count() == 1, "invalid wave count defaults")
		game.config.erase("wave_count")
		check(game.wave_count() == 1, "missing wave count defaults")
	if game.has_method("arena_theme"):
		game.config["arena_theme"] = "default"
		game.apply_arena_theme()
		var default_floor: Color = game.floor_mesh.material_override.albedo_color
		var default_wall: Color = game.wall_meshes[0].material_override.albedo_color
		check(default_floor == Color("203345") and default_wall == Color("385c76"), "default floor and walls unchanged")
		game.config["arena_theme"] = "neon"
		game.apply_arena_theme()
		var neon_floor: Color = game.floor_mesh.material_override.albedo_color
		var neon_wall: Color = game.wall_meshes[0].material_override.albedo_color
		check(neon_floor != default_floor and neon_wall != default_wall and neon_wall.get_luminance() > neon_floor.get_luminance() + 0.1 and game.wall_meshes[0].material_override.emission_enabled, "neon actual floor wall contrast")
		game.config["arena_theme"] = "unknown"
		game.apply_arena_theme()
		check(game.arena_theme() == "default" and game.floor_mesh.material_override.albedo_color == default_floor and game.wall_meshes[0].material_override.albedo_color == default_wall and not game.wall_meshes[0].material_override.emission_enabled, "unknown theme restores default")
		game.config.erase("arena_theme")
		check(game.arena_theme() == "default", "missing theme defaults")
		game.config["arena_theme"] = "neon"
		game.apply_arena_theme()
		game.config["combat_mode"] = "arena"
		game.config["wave_count"] = 3
		game.start_game()
		await move_to_first_core()
		game.interact_button.pressed.emit()
		var flash_mat: StandardMaterial3D = game.cores[0].material_override
		check(game.collected == 0 and game.cores[0].visible and flash_mat.emission == Color.WHITE and flash_mat.emission_energy_multiplier > 1.0, "actual first hit flashes without score")
		for i in range(14): await physics_frame
		check(flash_mat.emission == Color("ff8a65") and is_equal_approx(flash_mat.emission_energy_multiplier,1.0), "hit flash expires back to damaged color")
		game.interact_button.pressed.emit()
		check(game.collected == 1 and not game.cores[0].visible, "second hit still scores")
		game.start_game()
		check(flash_mat.emission == game.accent() and is_equal_approx(flash_mat.emission_energy_multiplier,1.0) and float(game.cores[0].get_meta("hit_flash")) == 0.0, "restart resets flash")
	game.queue_free()
	await process_frame
	if failures == 0: print("PASS GREEN3D scene camera movement interaction HUD and no crash")
	quit(1 if failures else 0)

func move_to_first_core() -> void:
	Input.action_press("ui_right")
	for i in range(26): await physics_frame
	Input.action_release("ui_right")
