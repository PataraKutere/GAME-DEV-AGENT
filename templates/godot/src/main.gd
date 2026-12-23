extends Node3D
var player: MeshInstance3D
var score := 0
var target := Vector3.ZERO
var touching := false
var crystals: Array[MeshInstance3D] = []
@onready var score_label: Label = $ScoreLabel
@onready var timer: Timer = $Timer
func _ready() -> void:
    var camera := Camera3D.new()
    add_child(camera)
    camera.position = Vector3(0, 12, 10)
    camera.look_at(Vector3.ZERO)
    camera.current = true
    var light := DirectionalLight3D.new()
    add_child(light)
    light.rotation_degrees = Vector3(-60, -30, 0)
    var floor_mesh := BoxMesh.new()
    floor_mesh.size = Vector3(18, 0.2, 18)
    var floor_node := MeshInstance3D.new()
    floor_node.mesh = floor_mesh
    add_child(floor_node)
    player = MeshInstance3D.new()
    player.mesh = CapsuleMesh.new()
    add_child(player)
    player.position.y = 1.0
    for i in range(8):
        var crystal := MeshInstance3D.new()
        crystal.mesh = PrismMesh.new()
        add_child(crystal)
        crystal.position = Vector3(cos(i * TAU / 8) * 5, 0.7, sin(i * TAU / 8) * 5)
        crystals.append(crystal)
    timer.timeout.connect(_finish)
    timer.start(60.0)
    score_label.text = "Score: 0"
func _input(event: InputEvent) -> void:
    if event is InputEventScreenTouch or event is InputEventScreenDrag:
        touching = event.pressed if event is InputEventScreenTouch else true
        var camera := get_viewport().get_camera_3d()
        if camera:
            var origin := camera.project_ray_origin(event.position)
            var direction := camera.project_ray_normal(event.position)
            if abs(direction.y) > 0.001:
                target = origin + direction * ((1.0 - origin.y) / direction.y)
func _process(delta: float) -> void:
    if timer.is_stopped():
        return
    var axis := Input.get_vector("ui_left", "ui_right", "ui_up", "ui_down")
    player.position += Vector3(axis.x, 0, axis.y) * 5.0 * delta
    if touching:
        player.position = player.position.move_toward(target, 5.0 * delta)
    player.position.x = clampf(player.position.x, -8, 8)
    player.position.z = clampf(player.position.z, -8, 8)
    for crystal in crystals.duplicate():
        if player.position.distance_to(crystal.position) < 1.0:
            crystals.erase(crystal)
            crystal.queue_free()
            score += 1
    score_label.text = "Score: %d | Time: %d" % [score, ceili(timer.time_left)]
    if crystals.is_empty():
        timer.stop()
        _finish()
func _finish() -> void:
    score_label.text = "Finished! Score: %d" % score
