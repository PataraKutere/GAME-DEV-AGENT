extends Node2D
var player := Vector2(160, 160)
func _process(delta: float) -> void:
    player += Input.get_vector("ui_left", "ui_right", "ui_up", "ui_down") * 180.0 * delta
    queue_redraw()
func _draw() -> void:
    draw_circle(player, 20.0, Color.AQUAMARINE)
