extends Camera3D
var target:Node3D
var vehicle_mode:=false
func _ready()->void:
	current=true
	fov=68.0
	near=0.12
	far=155.0
func _process(delta:float)->void:
	if not is_instance_valid(target):
		return
	var behind:=target.global_transform.basis.z.normalized() if vehicle_mode else Vector3(0,0,1)
	var desired:=target.global_position+behind*(6.7 if vehicle_mode else 5.2)+Vector3(0,3.25 if vehicle_mode else 3.0,0)
	global_position=global_position.lerp(desired,minf(1.0,delta*8.0))
	look_at(target.global_position+Vector3(0,1.04,0),Vector3.UP)
