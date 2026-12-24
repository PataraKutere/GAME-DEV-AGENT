extends Node3D
# Original fictional neighborhood, inspired by slopes and apartment streets.
const SLOPE := 0.075
const ROAD_X := [-32.0, 0.0, 32.0]
const ROAD_Z := [-30.0, 0.0, 30.0]
const EXTENT := 50.0

var asphalt: Material = preload("res://src/dga_catalog_v1/asphalt.tres")
var concrete: Material = preload("res://src/dga_catalog_v1/concrete.tres")
var grass: Material = preload("res://src/dga_catalog_v1/grass.tres")
var dark: StandardMaterial3D
var cream: StandardMaterial3D
var window_blue: StandardMaterial3D
var line_white: StandardMaterial3D
var trunk: StandardMaterial3D
var leaves: StandardMaterial3D
var rng := RandomNumberGenerator.new()
var batched_meshes := 0
var batch_count := 0

func height_at(z: float) -> float:
	return z * SLOPE

func mat(c: Color, rough: float = 0.85) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = rough
	return m

func box(parent: Node3D, p: Vector3, size: Vector3, material: Material, collidable: bool = false) -> Node3D:
	var root: Node3D
	if collidable:
		root = StaticBody3D.new()
	else:
		root = Node3D.new()
	parent.add_child(root)
	root.position = p
	var mesh := MeshInstance3D.new()
	var model := BoxMesh.new()
	model.size = size
	mesh.mesh = model
	mesh.material_override = material
	root.add_child(mesh)
	if collidable:
		var shape := CollisionShape3D.new()
		var model_shape := BoxShape3D.new()
		model_shape.size = size
		shape.shape = model_shape
		root.add_child(shape)
	return root

func cylinder(parent: Node3D, p: Vector3, radius: float, h: float, material: Material) -> MeshInstance3D:
	var instance := MeshInstance3D.new()
	var mesh := CylinderMesh.new()
	mesh.top_radius = radius
	mesh.bottom_radius = radius
	mesh.height = h
	mesh.radial_segments = 10
	instance.mesh = mesh
	instance.material_override = material
	parent.add_child(instance)
	instance.position = p
	return instance

func surface(p: Vector2, size: Vector2, material: Material, lift: float = 0.035) -> void:
	var road := box(self,Vector3(p.x,height_at(p.y)+lift,p.y),Vector3(size.x,0.045,size.y*sqrt(1.0+SLOPE*SLOPE)),material)
	road.rotation.x = -atan(SLOPE)

func _ready() -> void:
	rng.seed = 2042
	dark = mat(Color("#26313a"))
	cream = mat(Color("#e2ddd0"))
	window_blue = mat(Color("#587586"),0.37)
	line_white = mat(Color("#e6dcca"))
	trunk = mat(Color("#614c37"))
	leaves = mat(Color("#546c3a"))
	var ground := box(self,Vector3(0,-0.35,0),Vector3(104,0.7,104*sqrt(1.0+SLOPE*SLOPE)),grass,true)
	ground.rotation.x = -atan(SLOPE)
	# Three north-south streets and three east-west connectors.
	for x in ROAD_X:
		surface(Vector2(x,0),Vector2(8.8,98),asphalt)
		for side in [-1.0,1.0]:
			surface(Vector2(x+side*5.15,0),Vector2(1.4,98),concrete,0.10)
		for z in range(-45,46,6):
			if absf(float(z))<5.5 or absf(absf(float(z))-30.0)<5.5:
				continue
			surface(Vector2(x,z),Vector2(0.11,2.8),line_white,0.068)
	for z in ROAD_Z:
		surface(Vector2(0,z),Vector2(98,8.8),asphalt,0.047)
		for side in [-1.0,1.0]:
			surface(Vector2(0,z+side*5.15),Vector2(98,1.4),concrete,0.11)
		for x in range(-45,46,6):
			if absf(float(x))<5.5 or absf(absf(float(x))-32.0)<5.5:
				continue
			surface(Vector2(x,z),Vector2(2.8,0.11),line_white,0.080)
	# Compact blocks, all built beside roads rather than across them.
	for x in [-43.5,-16.0,16.0,43.5]:
		for z in [-42.0,-15.0,15.0,42.0]:
			if x==16.0 and z==15.0:
				park(Vector2(x,z))
				continue
			building(Vector2(x,z),rng.randi_range(3,5),rng.randf_range(7.0,9.5),rng.randf_range(7.0,9.0))
	for z in [-48.0,48.0]:
		var barrier := box(self,Vector3(0,height_at(z)+0.75,z),Vector3(98,1.5,0.5),concrete,true)
		barrier.rotation.x = -atan(SLOPE)
	for x in [-48.0,48.0]:
		var barrier := box(self,Vector3(x,0.75,0),Vector3(0.5,1.5,98),concrete,true)
		barrier.rotation.x = -atan(SLOPE)
	for x in [-38.0,-8.0,8.0,38.0]:
		for z in [-23.0,23.0]:
			streetlight(Vector2(x,z))
	batch_repeated_details()

func building(p: Vector2, floors: int, w: float,d: float) -> void:
	var h := float(floors)*2.65
	var y := height_at(p.y)-0.6
	var palette: Array[Color] = [Color("#b5ab94"),Color("#aeb6b8"),Color("#c3a58e"),Color("#d4d2c4")]
	var walls := mat(palette[rng.randi_range(0,palette.size()-1)])
	box(self,Vector3(p.x,y+h*0.5,p.y),Vector3(w,h,d),walls,true)
	box(self,Vector3(p.x,y+h+0.12,p.y),Vector3(w+0.25,0.24,d+0.25),dark)
	for floor_index in range(floors):
		var yy := y+1.6+floor_index*2.65
		for side in [-1.0,1.0]:
			for col in [-1.0,0.0,1.0]:
				var wx: float = p.x+col*w*0.29
				box(self,Vector3(wx,yy,p.y+side*(d*0.5+0.03)),Vector3(1.32,1.35,0.09),cream)
				box(self,Vector3(wx,yy,p.y+side*(d*0.5+0.09)),Vector3(1.12,1.16,0.06),window_blue)
			for col in [-0.26,0.26]:
				box(self,Vector3(p.x+side*(w*0.5+0.035),yy,p.y+col*d),Vector3(0.09,1.25,1.15),window_blue)
		if floor_index>0:
			box(self,Vector3(p.x,y+floor_index*2.65,p.y+d*0.5+0.2),Vector3(w*0.6,0.2,0.65),concrete)
	box(self,Vector3(p.x,y+1.0,p.y+d*0.5+0.045),Vector3(1.35,2.0,0.13),dark)

func park(p: Vector2) -> void:
	surface(p,Vector2(12,12),grass,0.07)
	surface(p,Vector2(1.7,12),concrete,0.11)
	surface(p,Vector2(12,1.7),concrete,0.12)
	for offset in [Vector2(-4,-4),Vector2(4,4),Vector2(-4,4),Vector2(4,-4)]:
		var at: Vector2 = p+offset
		var y := height_at(at.y)
		cylinder(self,Vector3(at.x,y+1.2,at.y),0.19,2.4,trunk)
		var crown := MeshInstance3D.new()
		var sphere := SphereMesh.new()
		sphere.radius = 1.7
		sphere.height = 3.5
		sphere.radial_segments = 10
		sphere.rings = 5
		crown.mesh = sphere
		crown.material_override = leaves
		add_child(crown)
		crown.position = Vector3(at.x,y+3.0,at.y)
		box(self,Vector3(at.x,y+0.43,at.y),Vector3(0.32,0.86,0.32),trunk,true)
	box(self,Vector3(p.x+2.8,height_at(p.y)+0.56,p.y),Vector3(2.4,0.16,0.6),trunk,true)

func streetlight(p: Vector2) -> void:
	var y := height_at(p.y)
	cylinder(self,Vector3(p.x,y+2.2,p.y),0.06,4.4,dark)
	box(self,Vector3(p.x,y+4.42,p.y),Vector3(0.43,0.18,0.62),cream)

# Same-size same-material facade pieces share one draw submission.
# Collidable nodes remain untouched, as do unique geometry and moving bodies.
func batch_repeated_details() -> void:
	var groups:Dictionary={}
	for holder in get_children():
		if holder.get_class()!="Node3D" or holder.get_child_count()!=1:
			continue
		var piece:=holder.get_child(0) as MeshInstance3D
		if piece==null or not piece.mesh is BoxMesh or piece.material_override==null:
			continue
		var size:Vector3=piece.mesh.size
		var key:=str(size)+"|"+str(piece.material_override.get_instance_id())
		if not groups.has(key):
			groups[key]=[]
		groups[key].append(piece)
	for list in groups.values():
		if list.size()<3:
			continue
		var first:MeshInstance3D=list[0]
		var multi:=MultiMesh.new()
		multi.transform_format=MultiMesh.TRANSFORM_3D
		multi.mesh=first.mesh
		multi.instance_count=list.size()
		var instance:=MultiMeshInstance3D.new()
		instance.multimesh=multi
		instance.material_override=first.material_override
		add_child(instance)
		for i in range(list.size()):
			var piece:MeshInstance3D=list[i]
			multi.set_instance_transform(i,global_transform.affine_inverse()*piece.global_transform)
			piece.get_parent().queue_free()
		batched_meshes+=list.size()
		batch_count+=1
