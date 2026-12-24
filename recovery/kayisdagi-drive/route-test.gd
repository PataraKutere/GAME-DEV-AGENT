extends SceneTree
var game:Node
var actions:=["move_forward","move_backward","move_left","move_right","drive_brake","interact","restart"]
func _initialize()->void:call_deferred("run_test")
func hold(name:String,pressed:bool)->void:
	if pressed:
		if not Input.is_action_pressed(name):Input.action_press(name)
	elif Input.is_action_pressed(name):Input.action_release(name)
func clear()->void:
	for a in actions:hold(a,false)
func wait_frames(n:int)->void:
	for i in range(n):await physics_frame
func tap(name:String)->void:
	hold(name,true)
	await wait_frames(1)
	hold(name,false)
	await wait_frames(4)
func walk_to(ride:Node3D)->bool:
	for i in range(240):
		var d:Vector3=ride.global_position-game.player.global_position
		if Vector2(d.x,d.z).length()<2.4:
			clear()
			await wait_frames(2)
			return true
		hold("move_left",d.x< -0.2);hold("move_right",d.x>0.2)
		hold("move_forward",d.z< -0.2);hold("move_backward",d.z>0.2)
		await physics_frame
	clear()
	return false
func drive_route()->bool:
	for i in range(7800):
		if game.completed[game.vehicle.kind]:
			clear()
			hold("drive_brake",true)
			await wait_frames(60)
			clear()
			return true
		var goal:Vector3=game.current_goal()
		var d:Vector3=goal-game.vehicle.global_position
		var angle:=atan2(-d.x,-d.z)
		var diff:=wrapf(angle-game.vehicle.rotation.y,-PI,PI)
		var distance:=Vector2(d.x,d.z).length()
		hold("move_right",diff< -0.09)
		hold("move_left",diff>0.09)
		var braking:=absf(diff)>0.73 or (distance<8.0 and absf(game.vehicle.speed_mps)>4.0)
		hold("drive_brake",braking)
		hold("move_forward",not braking)
		await physics_frame
		if i%1000==0:print("tour ",game.vehicle.kind," checkpoint ",game.route_display()," at ",game.vehicle.position)
	clear()
	return false
func car_or_bike(kind:String)->bool:
	clear()
	await tap("restart")
	await wait_frames(25)
	var ride:Node3D=game.car if kind=="car" else game.bike
	if not await walk_to(ride):printerr("walk toward ",kind," failed");return false
	await tap("interact")
	if not is_instance_valid(game.vehicle) or game.vehicle.kind!=kind:
		printerr("entry failed ",kind)
		return false
	if not await drive_route():
		printerr("tour failed ",kind," at ",game.route_display())
		return false
	var traveled:float=ride.traveled
	await tap("interact")
	if is_instance_valid(game.vehicle) or not game.player.visible:
		printerr("exit failed ",kind)
		return false
	print("PASS actual ",kind," tour via ordinary inputs; distance ",traveled," m; entered and exited")
	return true
func run_test()->void:
	if change_scene_to_file("res://main.tscn")!=OK:
		quit(1);return
	await wait_frames(30)
	game=current_scene
	if not await car_or_bike("car"):quit(2);return
	if not await car_or_bike("bike"):quit(3);return
	await tap("restart")
	await wait_frames(25)
	if not await walk_to(game.car):quit(4);return
	await tap("interact")
	if game.vehicle!=game.car:quit(5);return
	var before:int=game.car.collision_hits
	hold("move_forward",true)
	await wait_frames(430)
	clear()
	if game.car.collision_hits<=before or game.car.global_position.z< -49.0:
		printerr("boundary collision not observed ",game.car.position," hits=",game.car.collision_hits)
		quit(6);return
	print("PASS slope and boundary collision via actual driving; collisions ",game.car.collision_hits-before)
	print("PASS KAYISDAGI recovery gameplay; procedural batch ",game.world.batched_meshes," parts; ",game.world.batch_count," submissions")
	quit(0)
