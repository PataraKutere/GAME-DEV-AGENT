export const state={x:100,y:100};
export function update(s,keys,dt){
  s.x=Math.max(0,Math.min(616,s.x+((keys.has('ArrowRight')?1:0)-(keys.has('ArrowLeft')?1:0))*180*dt));
  s.y=Math.max(0,Math.min(336,s.y+((keys.has('ArrowDown')?1:0)-(keys.has('ArrowUp')?1:0))*180*dt));
}
