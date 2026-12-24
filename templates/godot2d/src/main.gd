extends Node2D

const ARENA := Rect2(32.0, 74.0, 896.0, 408.0)
const START := Vector2(140.0, 270.0)
const PLAYER_RADIUS := 15.0
const SPEED := 235.0
const CORE_POSITIONS := [Vector2(220, 270), Vector2(330, 145), Vector2(490, 400), Vector2(620, 155), Vector2(795, 305), Vector2(445, 175), Vector2(700, 411), Vector2(855, 145)]
const HAZARDS := [Vector2(390, 270), Vector2(570, 280), Vector2(735, 245)]
var config: Dictionary = {"title":"NEON ÇEKİRDEK","goal":5,"time_limit":45,"health":3,"difficulty":"normal","accent":"cyan"}
var state: String = "menu"
var player_position := START
var touch_target := START
var touching := false
var facing := Vector2.RIGHT
var score: int = 0
var health: int = 3
var time_left: float = 45.0
var hit_cooldown: float = 0.0
var age: float = 0.0
var cores: Array[Vector2] = []
var hazards: Array[Vector2] = []
@onready var health_label: Label = $UI/HUD/Health
@onready var score_label: Label = $UI/HUD/Score
@onready var time_label: Label = $UI/HUD/Time
@onready var menu: PanelContainer = $UI/HUD/Menu
@onready var menu_title: Label = $UI/HUD/Menu/Margin/Content/Title
@onready var menu_details: Label = $UI/HUD/Menu/Margin/Content/Details
@onready var play_button: Button = $UI/HUD/Menu/Margin/Content/Play
@onready var restart_button: Button = $UI/HUD/Restart

func _ready() -> void:
	var data := FileAccess.get_file_as_string("res://src/level.json")
	var loaded: Variant = JSON.parse_string(data)
	if loaded is Dictionary:
		for key in config:
			if loaded.has(key):
				config[key] = loaded[key]
	config["goal"] = clampi(int(config["goal"]), 3, 8)
	config["health"] = clampi(int(config["health"]), 3, 5)
	config["time_limit"] = clampi(int(config["time_limit"]), 30, 90)
	play_button.pressed.connect(start_game)
	restart_button.pressed.connect(start_game)
	reset_values()
	show_menu(String(config["title"]), "Enerjileri topla, kırmızı tehlikelerden kaç. Hedef: %d enerji." % int(config["goal"]), "OYNAT")

func reset_values() -> void:
	player_position = START
	facing = Vector2.RIGHT
	touch_target = START
	touching = false
	score = 0
	health = int(config["health"])
	time_left = float(config["time_limit"])
	hit_cooldown = 0.0
	age = 0.0
	cores.clear()
	for i in range(int(config["goal"])):
		cores.append(CORE_POSITIONS[i])
	hazards.clear()
	for hazard in HAZARDS:
		hazards.append(hazard)
	update_hud()
	queue_redraw()

func show_menu(title: String, detail: String, button_text: String) -> void:
	menu_title.text = title
	menu_details.text = detail
	play_button.text = button_text
	menu.show()

func start_game() -> void:
	reset_values()
	state = "playing"
	menu.hide()

func _unhandled_input(event: InputEvent) -> void:
	if state != "playing":
		return
	if event is InputEventScreenTouch:
		touching = event.pressed
		touch_target = event.position
	elif event is InputEventScreenDrag:
		touching = true
		touch_target = event.position

func _physics_process(delta: float) -> void:
	age += delta
	if state != "playing":
		queue_redraw()
		return
	time_left = maxf(0.0, time_left - delta)
	hit_cooldown = maxf(0.0, hit_cooldown - delta)
	var direction := Input.get_vector("ui_left", "ui_right", "ui_up", "ui_down")
	if direction.length() > 0.05:
		facing = direction.normalized()
		player_position += direction * SPEED * delta
	elif touching:
		if player_position.distance_to(touch_target) > 5.0:
			facing = (touch_target - player_position).normalized()
		player_position = player_position.move_toward(touch_target, SPEED * delta)
	player_position = Vector2(clampf(player_position.x, ARENA.position.x + PLAYER_RADIUS, ARENA.end.x - PLAYER_RADIUS), clampf(player_position.y, ARENA.position.y + PLAYER_RADIUS, ARENA.end.y - PLAYER_RADIUS))
	var scale_factor := 1.0
	if config["difficulty"] == "easy":
		scale_factor = 0.65
	elif config["difficulty"] == "hard":
		scale_factor = 1.35
	for i in range(hazards.size()):
		var base: Vector2 = HAZARDS[i]
		hazards[i] = base + Vector2(0, sin(age * (0.85 + i * 0.14) * scale_factor + i) * (35.0 + i * 7.0))
		if hit_cooldown <= 0.0 and player_position.distance_to(hazards[i]) < PLAYER_RADIUS + 22.0:
			health -= 1
			hit_cooldown = 1.0
	for i in range(cores.size() - 1, -1, -1):
		if player_position.distance_to(cores[i]) < PLAYER_RADIUS + 14.0:
			cores.remove_at(i)
			score += 1
	if health <= 0:
		finish_game(false, "Enerjin tükendi.")
	elif score >= int(config["goal"]):
		finish_game(true, "Tüm enerji çekirdeklerini topladın!")
	elif time_left <= 0:
		finish_game(false, "Süre doldu.")
	update_hud()
	queue_redraw()

func update_hud() -> void:
	health_label.text = "CAN  %d" % maxi(0, health)
	score_label.text = "SKOR  %d / %d" % [score, int(config["goal"])]
	time_label.text = "%02d sn" % ceili(time_left)

func finish_game(won: bool, reason: String) -> void:
	state = "won" if won else "lost"
	touching = false
	show_menu("GÖREV TAMAM" if won else "TEKRAR DENE", reason + "\nSkor: %d / %d" % [score, int(config["goal"])], "YENİDEN OYNA")

func accent() -> Color:
	match config["accent"]:
		"violet": return Color("#b7a0ff")
		"amber": return Color("#ffd077")
		_: return Color("#68ebe0")

func _draw() -> void:
	var tint := accent()
	draw_rect(Rect2(0, 0, 960, 540), Color("#091020"))
	# Soft layered background, thin grid and restrained edge light.
	for i in range(12):
		draw_rect(Rect2(32, 74 + i * 34, 896, 34), Color("#101b30").lerp(Color("#182d40"), float(i) / 18.0))
	for x in range(64, 928, 48):
		draw_line(Vector2(x, 74), Vector2(x, 482), Color(0.38, 0.68, 0.8, 0.065), 1.0)
	for y in range(98, 482, 48):
		draw_line(Vector2(32, y), Vector2(928, y), Color(0.38, 0.68, 0.8, 0.065), 1.0)
	draw_rect(ARENA, Color(0.38, 0.72, 0.75, 0.35), false, 2.0)
	for corner in [ARENA.position, Vector2(ARENA.end.x, ARENA.position.y), ARENA.end, Vector2(ARENA.position.x, ARENA.end.y)]:
		draw_circle(corner, 4.0, tint)
	for core in cores:
		var pulse := 1.5 * sin(age * 4.0 + core.x * 0.02)
		draw_circle(core, 24.0 + pulse, Color(tint.r, tint.g, tint.b, 0.09))
		draw_arc(core, 20.0 + pulse, 0, TAU, 32, Color(tint.r, tint.g, tint.b, 0.5), 1.5, true)
		var points := PackedVector2Array()
		for i in range(6):
			points.append(core + Vector2.from_angle(i * TAU / 6 + age * 0.45) * 13.0)
		draw_colored_polygon(points, tint)
		draw_circle(core, 4.0, Color("#eaffff"))
	for hazard in hazards:
		var danger := Color("#f35e7d")
		draw_circle(hazard, 30.0, Color(1.0, 0.2, 0.35, 0.11))
		draw_arc(hazard, 25.0, 0, TAU, 32, danger, 2.0, true)
		var h := PackedVector2Array()
		for i in range(6):
			h.append(hazard + Vector2.from_angle(i * TAU / 6 + age * 0.6) * (19.0 if i % 2 == 0 else 13.0))
		draw_colored_polygon(h, Color("#9f354d"))
		draw_arc(hazard, 10.0, age * 2.0, age * 2.0 + PI, 24, Color("#ffd3dc"), 2.5, true)
	if hit_cooldown < 0.01 or int(age * 12.0) % 2 == 0:
		var side := facing.orthogonal()
		var ship := PackedVector2Array([player_position + facing * 21.0, player_position - facing * 13.0 + side * 12.0, player_position - facing * 7.0, player_position - facing * 13.0 - side * 12.0])
		draw_circle(player_position, 26.0, Color(tint.r, tint.g, tint.b, 0.13))
		draw_line(player_position - facing * 12.0, player_position - facing * 27.0, Color(tint.r, tint.g, tint.b, 0.6), 5.0, true)
		draw_colored_polygon(ship, Color("#e8f8ff"))
		draw_circle(player_position + facing * 3.0, 5.0, tint)
