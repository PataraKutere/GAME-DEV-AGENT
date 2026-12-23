import * as THREE from 'three';
const scene=new THREE.Scene();scene.background=new THREE.Color(0x182938);
const camera=new THREE.PerspectiveCamera(60,innerWidth/innerHeight,.1,100);
camera.position.set(3,3,5);camera.lookAt(0,0,0);
const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setSize(innerWidth,innerHeight);document.body.append(renderer.domElement);
const player=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshNormalMaterial());scene.add(player);
const keys=new Set();addEventListener('keydown',e=>keys.add(e.key));addEventListener('keyup',e=>keys.delete(e.key));
addEventListener('blur',()=>keys.clear());
renderer.domElement.style.touchAction='none';
let pointer=null;
function touch(e){keys.clear();keys.add(e.clientX<innerWidth/2?'ArrowLeft':'ArrowRight');}
renderer.domElement.addEventListener('pointerdown',e=>{if(pointer!==null)return;pointer=e.pointerId;renderer.domElement.setPointerCapture(pointer);touch(e);});
renderer.domElement.addEventListener('pointermove',e=>{if(e.pointerId===pointer)touch(e);});
for(const event of ['pointerup','pointercancel','lostpointercapture'])renderer.domElement.addEventListener(event,e=>{if(e.pointerId===pointer){pointer=null;keys.clear();}});
let last=performance.now();renderer.setAnimationLoop(now=>{const dt=Math.min(.05,(now-last)/1000);last=now;player.position.x+=((keys.has('ArrowRight')?1:0)-(keys.has('ArrowLeft')?1:0))*dt*2;renderer.render(scene,camera);});
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
