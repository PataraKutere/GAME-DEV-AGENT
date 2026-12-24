extends CharacterBody3D
var active := true
var speed := 5.0
var visual: Node3D
var left_leg: Node3D
var right_leg: Node3D
var walk_time := 0.0

func material(c: Color) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	return m

func limb(parent: Node3D, offset: Vector3, radius: float, height: float, c: Color) -> Node3D:
	var joint := Node3D.new()
	parent.add_child(joint)
	joint.position = offset
	var mesh := MeshInstance3D.new()
	var body := CapsuleMesh.new()
	body.radius = radius
	body.height = height
	body.radial_segments = 12
	mesh.mesh = body
	mesh.material_override = material(c)
	joint.add_child(mesh)
	return joint

func _ready() -> void:
	floor_snap_length = 0.7
	var hit := CollisionShape3D.new()
	var capsule := CapsuleShape3D.new()
	capsule.radius = 0.34
	capsule.height = 1.65
	hit.shape = capsule
	hit.position.y = 0.87
	add_child(hit)
	visual = Node3D.new()
	add_child(visual)
	limb(visual,Vector3(0,1.12,0),0.25,0.67,Color("#334f70"))
	limb(visual,Vector3(0,1.63,0),0.18,0.36,Color("#c8a88e"))
	left_leg = limb(visual,Vector3(-0.14,0.44,0),0.095,0.71,Color("#29323b"))
	right_leg = limb(visual,Vector3(0.14,0.44,0),0.095,0.71,Color("#29323b"))
	limb(visual,Vector3(-0.31,1.1,0),0.085,0.53,Color("#48688d"))
	limb(visual,Vector3(0.31,1.1,0),0.085,0.53,Color("#48688d"))

func _physics_process(delta: float) -> void:
	if not active:
		return
	var dir := Vector2(Input.get_action_strength("move_right")-Input.get_action_strength("move_left"),Input.get_action_strength("move_backward")-Input.get_action_strength("move_forward"))
	if dir.length()>1.0:
		dir=dir.normalized()
	velocity.x=dir.x*speed
	velocity.z=dir.y*speed
	velocity.y-=9.81*delta
	if dir.length()>0.05:
		rotation.y=lerp_angle(rotation.y,atan2(-dir.x,-dir.y),minf(1.0,delta*15.0))
		walk_time+=delta*11.0
	left_leg.rotation.x=sin(walk_time)*dir.length()*0.45
	right_leg.rotation.x=-left_leg.rotation.x
	move_and_slide()
