extends Node3D
## Standalone locked 3D starter. Model may change only the bounded level JSON.
@onready var player: CharacterBody3D = $Player
@onready var camera: Camera3D = $Camera3D
@onready var hud: Control = $UI/HUD
@onready var play_button: Button = $UI/HUD/Menu/Content/Play
@onready var restart_button: Button = $UI/HUD/Restart
@onready var interact_button: Button = $UI/HUD/Interact
var config: Dictionary
var state: String = "menu"
var collected: int = 0
var current_wave: int = 1
var health: int = 3
var remaining: float = 60.0
var touch_direction: Vector2 = Vector2.ZERO
var touch_held: Dictionary = {}
var cores: Array[MeshInstance3D] = []
var floor_mesh: MeshInstance3D
var wall_meshes: Array[MeshInstance3D] = []
const HIT_FLASH_SECONDS: float = 0.16
var hazard_cooldown: float = 0.0
const CORE_POSITIONS: Array[Vector3] = [Vector3(2, 0.65, 0), Vector3(4, 0.65, -2), Vector3(-3, 0.65, -3), Vector3(-4, 0.65, 1), Vector3(0, 0.65, -5), Vector3(5, 0.65, 3), Vector3(-5, 0.65, 4), Vector3(2, 0.65, 5)]

func _ready() -> void:
	config = JSON.parse_string(FileAccess.get_file_as_string("res://src/level.json"))
	var capsule := CapsuleMesh.new()
	capsule.radius = 0.34
	capsule.height = 1.45
	var avatar := MeshInstance3D.new()
	avatar.mesh = capsule
	avatar.material_override = material(Color("6de3d4"))
	player.add_child(avatar)
	floor_mesh = make_box(Vector3(0, -0.25, 0), Vector3(14, 0.5, 14), Color("203345"), true)
	for x in [-6.8, 6.8]:
		wall_meshes.append(make_box(Vector3(x, 0.9, 0), Vector3(0.3, 1.8, 14), Color("385c76"), true))
	for z in [-6.8, 6.8]:
		wall_meshes.append(make_box(Vector3(0, 0.9, z), Vector3(14, 1.8, 0.3), Color("385c76"), true))
	wall_meshes.append(make_box(Vector3(0, 0.75, -3.1), Vector3(2.2, 1.5, 0.65), Color("486a86"), true))
	apply_arena_theme()
	make_box(Vector3(3, 0.03, 3), Vector3(2.0, 0.06, 1.1), Color("b45362"), false)
	for i in range(int(config.goal)):
		var mesh := MeshInstance3D.new()
		var sphere := SphereMesh.new()
		sphere.radius = 0.34
		sphere.height = 0.68
		mesh.mesh = sphere
		var mat := material(accent())
		mat.emission_enabled = true
		mat.emission = accent()
		mesh.material_override = mat
		mesh.position = CORE_POSITIONS[i]
		add_child(mesh)
		cores.append(mesh)
	play_button.pressed.connect(start_game)
	restart_button.pressed.connect(start_game)
	interact_button.pressed.connect(interact)
	bind_direction($UI/HUD/Up, Vector2(0, -1))
	bind_direction($UI/HUD/Down, Vector2(0, 1))
	bind_direction($UI/HUD/Left, Vector2(-1, 0))
	bind_direction($UI/HUD/Right, Vector2(1, 0))
	$UI/HUD/Menu/Content/Title.text = str(config.title)
	reset_values()
	set_camera()

func material(color: Color) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.roughness = 0.72
	return mat

func accent() -> Color:
	match str(config.accent):
		"violet": return Color("a995ff")
		"amber": return Color("ffbc67")
		_: return Color("68ede0")

func make_box(at: Vector3, size: Vector3, color: Color, solid: bool) -> MeshInstance3D:
	var mesh := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	mesh.mesh = box
	mesh.material_override = material(color)
	if solid:
		var body := StaticBody3D.new()
		var collision := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = size
		collision.shape = shape
		body.add_child(mesh)
		body.add_child(collision)
		body.position = at
		add_child(body)
	else:
		mesh.position = at
		add_child(mesh)
	return mesh

func bind_direction(button: Button, value: Vector2) -> void:
	button.button_down.connect(func(): touch_held[button.name] = value; recalc_touch())
	button.button_up.connect(func(): touch_held.erase(button.name); recalc_touch())

func recalc_touch() -> void:
	touch_direction = Vector2.ZERO
	for value: Vector2 in touch_held.values():
		touch_direction += value

func combat_mode() -> String:
	# The same existing objects and interaction control serve both modes.
	return "arena" if str(config.get("combat_mode", "collect")) == "arena" else "collect"

func wave_count() -> int:
	var value: Variant = config.get("wave_count", 1)
	if (value is int or value is float) and value in [1, 2, 3]:
		return int(value)
	return 1

func arena_theme() -> String:
	return "neon" if config.get("arena_theme", "default") == "neon" else "default"

func apply_arena_theme() -> void:
	var neon: bool = arena_theme() == "neon"
	var floor_mat: StandardMaterial3D = floor_mesh.material_override
	floor_mat.albedo_color = Color("10172b") if neon else Color("203345")
	for i in range(wall_meshes.size()):
		var mat: StandardMaterial3D = wall_meshes[i].material_override
		mat.albedo_color = Color("527dbe") if neon else (Color("486a86") if i == 4 else Color("385c76"))
		mat.emission_enabled = neon
		mat.emission = Color("3858dc") if neon else Color.BLACK
		mat.emission_energy_multiplier = 0.19 if neon else 1.0

func update_hit_flashes(delta: float) -> void:
	for core in cores:
		var left: float = float(core.get_meta("hit_flash", 0.0))
		if left <= 0.0: continue
		left = maxf(0.0, left - delta)
		core.set_meta("hit_flash", left)
		if left == 0.0:
			var mat: StandardMaterial3D = core.material_override
			mat.emission = Color("ff8a65") if bool(core.get_meta("arena_hit", false)) else accent()
			mat.emission_energy_multiplier = 1.0

func reset_targets() -> void:
	collected = 0
	for core in cores:
		core.show()
		core.set_meta("arena_hit", false)
		core.set_meta("hit_flash", 0.0)
		var mat: StandardMaterial3D = core.material_override
		mat.emission = accent()
		mat.emission_energy_multiplier = 1.0

func reset_values() -> void:
	current_wave = 1
	reset_targets()
	health = int(config.health)
	remaining = float(config.time_limit)
	hazard_cooldown = 0.0
	player.position = Vector3(0, 0.8, 0)
	player.velocity = Vector3.ZERO
	touch_held.clear()
	touch_direction = Vector2.ZERO
	var arena: bool = combat_mode() == "arena"
	interact_button.text = "VUR" if arena else "ETKİLEŞİM"
	$UI/HUD/Hint.text = "Hedefe yaklaş ve iki kez VUR." if arena else "Enerjiye yaklaş ve ETKİLEŞİM'e bas."
	$UI/HUD/Menu/Content/Description.text = "Süre bitmeden hedefleri iki vuruşla etkisizleştir." if arena else "3D alanı keşfet, enerjileri topla."
	update_hud()

func start_game() -> void:
	reset_values()
	state = "playing"
	play_button.text = "OYNA"
	$UI/HUD/Menu.hide()
	set_camera()

func _unhandled_key_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo and event.physical_keycode == KEY_E:
		interact()

func _physics_process(delta: float) -> void:
	if state != "playing":
		return
	var axis := Input.get_vector("ui_left", "ui_right", "ui_up", "ui_down") + touch_direction
	axis += Vector2(float(Input.is_physical_key_pressed(KEY_D)) - float(Input.is_physical_key_pressed(KEY_A)), float(Input.is_physical_key_pressed(KEY_S)) - float(Input.is_physical_key_pressed(KEY_W)))
	axis = axis.limit_length(1.0)
	player.velocity.x = axis.x * 4.3
	player.velocity.z = axis.y * 4.3
	if not player.is_on_floor():
		player.velocity.y -= 18.0 * delta
	else:
		player.velocity.y = -0.1
	player.move_and_slide()
	set_camera()
	remaining -= delta
	update_hit_flashes(delta)
	hazard_cooldown = maxf(0.0, hazard_cooldown - delta)
	if absf(player.position.x - 3.0) < 1.0 and absf(player.position.z - 3.0) < 0.55 and hazard_cooldown <= 0.0:
		health -= 1
		hazard_cooldown = 0.65 if str(config.difficulty) == "hard" else (1.6 if str(config.difficulty) == "easy" else 1.0)
	if remaining <= 0.0 or health <= 0:
		finish(false)
	update_hud()

func set_camera() -> void:
	# Only the camera pose is configurable. Missing or unknown values use topdown.
	var offset := Vector3(0, 12.0, 2.5)
	if config.get("camera_mode", "topdown") == "follow":
		offset = Vector3(0, 7.5, 8.0)
	camera.global_position = player.global_position + offset
	camera.look_at(player.global_position + Vector3(0, 0.3, -0.8), Vector3.UP)

func interact() -> void:
	if state != "playing": return
	for core in cores:
		if core.visible and core.global_position.distance_to(player.global_position) < 1.35:
			# Arena uses the same close-range interaction, but the first hit
			# only marks damage. The second hit defeats the existing target.
			if combat_mode() == "arena" and not bool(core.get_meta("arena_hit", false)):
				core.set_meta("arena_hit", true)
				var mat: StandardMaterial3D = core.material_override
				mat.emission = Color.WHITE
				mat.emission_energy_multiplier = 1.65
				core.set_meta("hit_flash", HIT_FLASH_SECONDS)
			else:
				core.hide()
				collected += 1
			break
	if collected >= int(config.goal):
		if current_wave < wave_count():
			current_wave += 1
			reset_targets()
		else:
			finish(true)
	update_hud()

func update_hud() -> void:
	var objective: String = "HEDEF" if combat_mode() == "arena" else "ENERJİ"
	$UI/HUD/Status.text = "%s %d / %d     CAN %d     SÜRE %d" % [objective, collected, int(config.goal), health, maxi(0, ceili(remaining))]

	if wave_count() > 1:
		$UI/HUD/Status.text += "     DALGA %d / %d" % [current_wave, wave_count()]

func finish(won: bool) -> void:
	state = "won" if won else "lost"
	$UI/HUD/Menu/Content/Title.text = "TAMAMLANDI" if won else "TEKRAR DENE"
	play_button.text = "YENİDEN BAŞLAT"
	$UI/HUD/Menu.show()
