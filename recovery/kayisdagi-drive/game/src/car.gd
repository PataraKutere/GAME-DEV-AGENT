extends CharacterBody3D
var kind := "car"
var active := false
var speed_mps := 0.0
var max_speed := 16.0
var wheel_nodes:Array[Node3D]=[]
var body_color:=Color("#c14c39")
var traveled:=0.0
var collision_hits:=0

func material(c:Color,rough:float=0.62)->StandardMaterial3D:
	var m:=StandardMaterial3D.new()
	m.albedo_color=c
	m.roughness=rough
	return m

func part(pos:Vector3,size:Vector3,c:Color)->MeshInstance3D:
	var m:=MeshInstance3D.new()
	var box:=BoxMesh.new()
	box.size=size
	m.mesh=box
	m.material_override=material(c)
	add_child(m)
	m.position=pos
	return m

func wheel(pos:Vector3,radius:float,width:float)->void:
	var pivot:=Node3D.new()
	add_child(pivot)
	pivot.position=pos
	var tire:=MeshInstance3D.new()
	var mesh:=CylinderMesh.new()
	mesh.top_radius=radius
	mesh.bottom_radius=radius
	mesh.height=width
	mesh.radial_segments=16
	tire.mesh=mesh
	tire.material_override=material(Color("#25282c"),0.96)
	pivot.add_child(tire)
	tire.rotation.z=PI*0.5
	var rim:=MeshInstance3D.new()
	var disk:=CylinderMesh.new()
	disk.top_radius=radius*0.58
	disk.bottom_radius=radius*0.58
	disk.height=width+0.018
	disk.radial_segments=12
	rim.mesh=disk
	rim.material_override=material(Color("#b7c0c6"),0.32)
	tire.add_child(rim)
	wheel_nodes.append(pivot)

func _ready()->void:
	floor_snap_length=0.65
	var hit:=CollisionShape3D.new()
	var shape:=BoxShape3D.new()
	if kind=="bike":
		shape.size=Vector3(0.72,1.45,2.2)
		max_speed=12.5
		body_color=Color("#438d9f")
		part(Vector3(0,0.73,0),Vector3(0.48,0.53,1.35),body_color)
		part(Vector3(0,1.03,0.24),Vector3(0.42,0.17,0.74),Color("#252b31"))
		part(Vector3(0,0.92,-0.46),Vector3(0.57,0.36,0.5),body_color)
		part(Vector3(0,1.28,-0.65),Vector3(0.77,0.1,0.13),Color("#22272b"))
		part(Vector3(0,1.08,-0.94),Vector3(0.32,0.25,0.1),Color("#f0ddb0"))
		wheel(Vector3(0,0.36,-0.79),0.36,0.18)
		wheel(Vector3(0,0.36,0.79),0.36,0.19)
	else:
		shape.size=Vector3(1.75,1.45,3.7)
		part(Vector3(0,0.57,0),Vector3(1.75,0.64,3.6),body_color)
		part(Vector3(0,0.94,0.24),Vector3(1.52,0.72,1.78),Color("#344b57"))
		part(Vector3(0,1.3,0.21),Vector3(1.55,0.09,1.68),body_color)
		part(Vector3(0,0.42,-1.79),Vector3(1.7,0.16,0.18),Color("#272b31"))
		part(Vector3(0,0.42,1.79),Vector3(1.7,0.16,0.18),Color("#272b31"))
		for x in [-0.6,0.6]:
			part(Vector3(x,0.67,-1.81),Vector3(0.48,0.23,0.10),Color("#ece3c9"))
			part(Vector3(x,0.67,1.81),Vector3(0.48,0.19,0.1),Color("#b91d31"))
		for x in [-0.86,0.86]:
			for z in [-1.15,1.15]:
				wheel(Vector3(x,0.35,z),0.35,0.22)
	hit.shape=shape
	hit.position.y=shape.size.y*0.5+0.025
	add_child(hit)

func _physics_process(delta:float)->void:
	var throttle:=0.0
	var steering:=0.0
	if active:
		throttle=Input.get_action_strength("move_forward")-Input.get_action_strength("move_backward")
		steering=Input.get_action_strength("move_right")-Input.get_action_strength("move_left")
	var target:=throttle*max_speed if throttle>=0.0 else throttle*4.5
	var brake:=active and Input.is_action_pressed("drive_brake")
	var acceleration:=8.5 if not brake else 21.0
	speed_mps=move_toward(speed_mps,0.0 if brake else target,acceleration*delta)
	if absf(speed_mps)>0.15:
		rotation.y-=steering*clampf(absf(speed_mps)/3.0,0.2,1.0)*signf(speed_mps)*1.5*delta
	elif active and absf(steering)>0.01:
		# Low-speed parking steer turns the heading before throttle.
		rotation.y-=steering*0.8*delta
	var forward:Vector3=-global_transform.basis.z.normalized()
	velocity.x=forward.x*speed_mps
	velocity.z=forward.z*speed_mps
	velocity.y-=9.81*delta
	var before:=global_position
	move_and_slide()
	traveled+=Vector2(global_position.x-before.x,global_position.z-before.z).length()
	for i in range(get_slide_collision_count()):
		if absf(get_slide_collision(i).get_normal().y)<0.55:
			speed_mps*=0.18
			collision_hits+=1
	for w in wheel_nodes:
		w.rotate_x(speed_mps*delta/0.35)
