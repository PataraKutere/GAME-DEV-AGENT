extends CanvasLayer
var game:Node
var mode_label:Label
var speed_label:Label
var route_label:Label
var hint:Label
var map_view:Control
var buttons:Dictionary={}
var labels:Dictionary={}
var surface:Texture2D
var layout_size:=Vector2.ZERO

class MapView extends Control:
	var game:Node
	func _draw()->void:
		draw_rect(Rect2(Vector2.ZERO,size),Color("#17242bee"))
		var center:=size*0.5
		var scale_value:=minf(size.x,size.y)/104.0
		for x in [-32.0,0.0,32.0]:
			draw_line(center+Vector2(x,-48)*scale_value,center+Vector2(x,48)*scale_value,Color("#7e929e"),6)
		for z in [-30.0,0.0,30.0]:
			draw_line(center+Vector2(-48,z)*scale_value,center+Vector2(48,z)*scale_value,Color("#7e929e"),6)
		if is_instance_valid(game):
			var goal:Vector3=game.current_goal()
			draw_circle(center+Vector2(goal.x,goal.z)*scale_value,5,Color("#e8b96c"))
			var p:Vector3=game.controlled().global_position
			draw_circle(center+Vector2(p.x,p.z)*scale_value,4,Color("#91e4cf"))
		draw_rect(Rect2(Vector2.ZERO,size),Color("#8ba4b6"),false,1.5)

func make_label(text:String,size_px:int)->Label:
	var r:=Label.new()
	r.text=text
	r.add_theme_font_size_override("font_size",size_px)
	r.add_theme_color_override("font_color",Color("#edf2f5"))
	r.add_theme_color_override("font_shadow_color",Color("#18252e"))
	r.add_theme_constant_override("shadow_offset_x",2)
	r.add_theme_constant_override("shadow_offset_y",2)
	r.mouse_filter=Control.MOUSE_FILTER_IGNORE
	add_child(r)
	return r

func _ready()->void:
	var gradient:=Gradient.new()
	gradient.set_color(0,Color("#224550ee"))
	gradient.set_color(1,Color("#335963ee"))
	var texture:=GradientTexture2D.new()
	texture.gradient=gradient
	texture.width=72
	texture.height=60
	surface=texture
	mode_label=make_label("KAYIŞDAĞI DRIVE",21)
	speed_label=make_label("YAYA",25)
	route_label=make_label("Mahalle turu",17)
	hint=make_label("",19)
	var map:=MapView.new()
	map.game=game
	map.mouse_filter=Control.MOUSE_FILTER_IGNORE
	map_view=map
	add_child(map_view)
	button("move_forward","↑")
	button("move_backward","↓")
	button("move_left","←")
	button("move_right","→")
	button("drive_brake","FREN")
	button("interact","BİN / İN")
	button("restart","YENİDEN")
	layout()

func button(action:String,caption:String)->void:
	var b:=TouchScreenButton.new()
	var hit:=RectangleShape2D.new()
	hit.size=Vector2(72,60)
	b.shape=hit
	b.shape_centered=true
	b.texture_normal=surface
	b.action=action
	add_child(b)
	buttons[action]=b
	var l:=make_label(caption,17)
	l.horizontal_alignment=HORIZONTAL_ALIGNMENT_CENTER
	l.vertical_alignment=VERTICAL_ALIGNMENT_CENTER
	l.size=Vector2(72,60)
	labels[action]=l

func locate(action:String,p:Vector2)->void:
	buttons[action].position=p
	labels[action].position=p

func layout()->void:
	layout_size=get_viewport().get_visible_rect().size
	var w:=layout_size.x
	var h:=layout_size.y
	mode_label.position=Vector2(18,12)
	speed_label.position=Vector2(18,44)
	route_label.position=Vector2(18,81)
	map_view.position=Vector2(w-152,14)
	map_view.size=Vector2(138,138)
	hint.position=Vector2(18,h-152)
	locate("move_forward",Vector2(100,h-138))
	locate("move_backward",Vector2(100,h-70))
	locate("move_left",Vector2(20,h-70))
	locate("move_right",Vector2(180,h-70))
	locate("drive_brake",Vector2(w-172,h-70))
	locate("interact",Vector2(w-92,h-138))
	locate("restart",Vector2(w-92,h-70))

func _process(_delta:float)->void:
	if not is_instance_valid(game):
		return
	if layout_size!=get_viewport().get_visible_rect().size:
		layout()
	var riding:bool=game.vehicle!=null
	speed_label.text="YAYA" if not riding else "%s   %02d km/sa"%["OTOMOBİL" if game.vehicle.kind=="car" else "MOTOSİKLET",int(absf(game.vehicle.speed_mps)*3.6)]
	route_label.text="Mahalle turu  %d / %d  •  %d m"%[game.route_display(),game.route.size(),int(game.controlled().global_position.distance_to(game.current_goal()))]
	var brake_button:TouchScreenButton=buttons["drive_brake"]
	brake_button.visible=riding
	labels["drive_brake"].visible=riding
	labels["move_forward"].text="GAZ" if riding else "↑"
	labels["move_backward"].text="GERİ" if riding else "↓"
	labels["interact"].text="İN" if riding else "BİN"
	hint.text=game.hint_text()
	map_view.queue_redraw()
