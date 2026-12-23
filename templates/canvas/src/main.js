import {update, state} from './state.js';
const canvas=document.querySelector('#game'),ctx=canvas.getContext('2d');
const keys=new Set();
addEventListener('keydown',e=>keys.add(e.key));addEventListener('keyup',e=>keys.delete(e.key));
let last=performance.now();
function frame(now){update(state,keys,Math.min((now-last)/1000,0.05));last=now;ctx.clearRect(0,0,640,360);ctx.fillStyle='#54d6c7';ctx.fillRect(state.x,state.y,24,24);requestAnimationFrame(frame);}
requestAnimationFrame(frame);
