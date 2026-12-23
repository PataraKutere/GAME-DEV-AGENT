extends Node2D
var player := Vector2(160, 160)
var touch_id := -1
var target := Vector2.ZERO
func _input(event: InputEvent) -> void:
    if event is InputEventScreenTouch:
        if event.pressed and touch_id == -1:
            touch_id = event.index
            target = event.position
        elif not event.pressed and event.index == touch_id:
            touch_id = -1
    elif event is InputEventScreenDrag and event.index == touch_id:
        target = event.position
func _process(delta: float) -> void:
    player += Input.get_vector("ui_left", "ui_right", "ui_up", "ui_down") * 180.0 * delta
    if touch_id != -1:
        player = player.move_toward(target, 180.0 * delta)
    var bounds := get_viewport_rect().size
    player = player.clamp(Vector2.ZERO, bounds)
    queue_redraw()
func _draw() -> void:
    draw_circle(player, 20.0, Color.AQUAMARINE)
