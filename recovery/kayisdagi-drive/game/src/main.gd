extends Node3D
const World=preload("res://src/neighborhood.gd")
const Walker=preload("res://src/player.gd")
const Ride=preload("res://src/car.gd")
const Follow=preload("res://src/camera.gd")
const Hud=preload("res://src/ui.gd")
var world:Node3D
var player:CharacterBody3D
var car:CharacterBody3D
var bike:CharacterBody3D
var vehicle:CharacterBody3D
var camera:Camera3D
var checkpoint:Node3D
var route:Array[Vector2]=[Vector2(0,-30),Vector2(32,-30),Vector2(32,30),Vector2(0,30),Vector2(0,0)]
var progress_by_vehicle:Dictionary={"car":0,"bike":0}
var completed:Dictionary={"car":false,"bike":false}

func action(name:String,code:Key)->void:
	if not InputMap.has_action(name):
		InputMap.add_action(name)
	var ev:=InputEventKey.new()
	ev.physical_keycode=code
	InputMap.action_add_event(name,ev)

func _ready()->void:
	action("move_right",KEY_D)
	action("move_left",KEY_A)
	action("move_forward",KEY_W)
	action("move_backward",KEY_S)
	action("move_right",KEY_RIGHT)
	action("move_left",KEY_LEFT)
	action("move_forward",KEY_UP)
	action("move_backward",KEY_DOWN)
	action("drive_brake",KEY_SPACE)
	action("interact",KEY_E)
	action("restart",KEY_R)
	var env:=WorldEnvironment.new()
	var environment:=Environment.new()
	environment.background_mode=Environment.BG_COLOR
	environment.background_color=Color("#a1c1d6")
	environment.ambient_light_source=Environment.AMBIENT_SOURCE_COLOR
	environment.ambient_light_color=Color("#b6c7d3")
	environment.ambient_light_energy=0.70
	environment.fog_enabled=true
	environment.fog_light_color=Color("#b6c9d7")
	environment.fog_density=0.006
	env.environment=environment
	add_child(env)
	var sun:=DirectionalLight3D.new()
	sun.light_color=Color("#fff0d2")
	sun.light_energy=1.08
	sun.shadow_enabled=true
	add_child(sun)
	sun.rotation_degrees=Vector3(-52,-25,0)
	world=World.new()
	add_child(world)
	player=Walker.new()
	add_child(player)
	car=Ride.new()
	car.kind="car"
	add_child(car)
	bike=Ride.new()
	bike.kind="bike"
	add_child(bike)
	camera=Follow.new()
	add_child(camera)
	var marker_mesh:=MeshInstance3D.new()
	var ring:=TorusMesh.new()
	ring.inner_radius=1.65
	ring.outer_radius=1.82
	ring.rings=24
	ring.ring_segments=10
	marker_mesh.mesh=ring
	var glow:=StandardMaterial3D.new()
	glow.shading_mode=BaseMaterial3D.SHADING_MODE_UNSHADED
	glow.albedo_color=Color("#ffbf62")
	marker_mesh.material_override=glow
	add_child(marker_mesh)
	checkpoint=marker_mesh
	reset_positions()
	var hud:=Hud.new()
	hud.game=self
	add_child(hud)

func terrain_position(x:float,z:float)->Vector3:
	return Vector3(x,world.height_at(z)+0.2,z)

func reset_positions()->void:
	vehicle=null
	player.active=true
	player.visible=true
	player.set_collision_layer_value(1,true)
	player.set_collision_mask_value(1,true)
	player.position=terrain_position(2.5,4.2)
	player.velocity=Vector3.ZERO
	player.rotation=Vector3.ZERO
	car.position=terrain_position(1.3,0.0)
	car.rotation=Vector3.ZERO
	car.velocity=Vector3.ZERO
	car.speed_mps=0.0
	car.active=false
	bike.position=terrain_position(-2.1,1.5)
	bike.rotation=Vector3.ZERO
	bike.velocity=Vector3.ZERO
	bike.speed_mps=0.0
	bike.active=false
	progress_by_vehicle={"car":0,"bike":0}
	completed={"car":false,"bike":false}
	camera.target=player
	camera.vehicle_mode=false
	camera.position=player.position+Vector3(0,3,5.2)

func controlled()->Node3D:
	return vehicle if is_instance_valid(vehicle) else player

func near_vehicle()->CharacterBody3D:
	var nearest:CharacterBody3D
	var distance:=3.1
	for ride in [car,bike]:
		var d:float=ride.global_position.distance_to(player.global_position)
		if d<distance:
			distance=d
			nearest=ride
	return nearest

func toggle_vehicle()->void:
	if is_instance_valid(vehicle):
		if absf(vehicle.speed_mps)>2.2:
			return
		var exit_pos:=vehicle.global_position+vehicle.global_transform.basis.x*1.6
		vehicle.active=false
		vehicle=null
		player.position=Vector3(exit_pos.x,world.height_at(exit_pos.z)+0.2,exit_pos.z)
		player.velocity=Vector3.ZERO
		player.active=true
		player.visible=true
		player.set_collision_layer_value(1,true)
		player.set_collision_mask_value(1,true)
		camera.target=player
		camera.vehicle_mode=false
	else:
		var ride:=near_vehicle()
		if not is_instance_valid(ride):
			return
		vehicle=ride
		vehicle.active=true
		player.active=false
		player.visible=false
		player.set_collision_layer_value(1,false)
		player.set_collision_mask_value(1,false)
		camera.target=vehicle
		camera.vehicle_mode=true

func route_display()->int:
	if not is_instance_valid(vehicle):
		return 0
	return int(progress_by_vehicle[vehicle.kind])

func current_goal()->Vector3:
	var target:Vector2=route[mini(route_display(),route.size()-1)]
	return terrain_position(target.x,target.y)

func hint_text()->String:
	if not is_instance_valid(vehicle):
		return "Araç yakında — BİN / E" if is_instance_valid(near_vehicle()) else "Bir araca yaklaş. E ile bin."
	if completed[vehicle.kind]:
		return "Tur tamamlandı! Diğer aracı dene." if not (completed.car and completed.bike) else "İki araçla da mahalle turu tamamlandı!"
	return "Altın hedefe sür • E ile güvenli duruşta in."

func _physics_process(_delta:float)->void:
	if Input.is_action_just_pressed("interact"):
		toggle_vehicle()
	if Input.is_action_just_pressed("restart"):
		reset_positions()
	if is_instance_valid(vehicle) and not completed[vehicle.kind]:
		var goal:=current_goal()
		if Vector2(vehicle.position.x-goal.x,vehicle.position.z-goal.z).length()<3.4:
			progress_by_vehicle[vehicle.kind]+=1
			if progress_by_vehicle[vehicle.kind]>=route.size():
				completed[vehicle.kind]=true
	checkpoint.position=current_goal()+Vector3(0,0.5,0)
	checkpoint.visible=not is_instance_valid(vehicle) or not completed[vehicle.kind]
