import {update, state} from './state.js';
const canvas=document.querySelector('#game'),ctx=canvas.getContext('2d');
const keys=new Set();
addEventListener('keydown',e=>keys.add(e.key));addEventListener('keyup',e=>keys.delete(e.key));
addEventListener('blur',()=>keys.clear());
canvas.style.touchAction='none';
let pointer=null;
function touch(e){const r=canvas.getBoundingClientRect();const x=(e.clientX-r.left)/r.width*640,y=(e.clientY-r.top)/r.height*360;keys.clear();if(x<state.x-12)keys.add('ArrowLeft');if(x>state.x+36)keys.add('ArrowRight');if(y<state.y-12)keys.add('ArrowUp');if(y>state.y+36)keys.add('ArrowDown');}
canvas.addEventListener('pointerdown',e=>{if(pointer!==null)return;pointer=e.pointerId;canvas.setPointerCapture(pointer);touch(e);});
canvas.addEventListener('pointermove',e=>{if(e.pointerId===pointer)touch(e);});
for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,e=>{if(e.pointerId===pointer){pointer=null;keys.clear();}});
let last=performance.now();
function frame(now){update(state,keys,Math.min((now-last)/1000,0.05));last=now;ctx.clearRect(0,0,640,360);ctx.fillStyle='#54d6c7';ctx.fillRect(state.x,state.y,24,24);requestAnimationFrame(frame);}
requestAnimationFrame(frame);
