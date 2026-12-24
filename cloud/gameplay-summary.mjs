// Small, private, attempt-bound report. Never infer full gameplay acceptance.
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const resultNames=['passed','failed','unverified'];
function scalar(x){return x===null||typeof x==='boolean'||typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=1e9||typeof x==='string'&&x.length<=160&&!/[\x00-\x1f\x7f]/.test(x);}
export function counts(cases){return Object.fromEntries(resultNames.map(k=>[k,cases.filter(c=>c.result===k).length]));}
export function validateGameplaySummary(s){
 const keys=['schema','run_attempt','scope','candidate_sha256','evidence_sha256','cases','repair'];
 if(s&&Object.hasOwn(s,'touch'))keys.push('touch');
 if(s&&Object.hasOwn(s,'camera'))keys.push('camera');
 if(s&&Object.hasOwn(s,'motion'))keys.push('motion');
 if(!exact(s,keys)||s.schema!==1||s.scope!=='bounded_cases_only'||!Number.isSafeInteger(s.run_attempt)||s.run_attempt<1||s.run_attempt>10000||!hash(s.candidate_sha256)||!hash(s.evidence_sha256)||!Array.isArray(s.cases)||s.cases.length>3)return null;
 if(Object.hasOwn(s,'touch')){
  const t=s.touch;
  if(!exact(t,['status','action','new_moving','runtime_sha256'])||!['unsupported','no_motion','observed'].includes(t.status)||!['move_right','move_left','move_forward','move_backward','ui_right','ui_left','ui_up','ui_down'].includes(t.action)||!Number.isInteger(t.new_moving)||t.new_moving<0||t.new_moving>4096||(t.status==='observed')!==(t.new_moving>0)||!hash(t.runtime_sha256))return null;
 }
 if(Object.hasOwn(s,'camera')){
  const c=s.camera;
  if(!exact(c,['schema','before_meshes','after_meshes','controlled_mesh_bodies','near_follow_camera','rendered_pixels_verified','runtime_sha256'])||c.schema!==1||c.rendered_pixels_verified!==false||typeof c.near_follow_camera!=='boolean'||!hash(c.runtime_sha256)||['before_meshes','after_meshes','controlled_mesh_bodies'].some(k=>!Number.isInteger(c[k])||c[k]<0||c[k]>4096)||!c.before_meshes||!c.after_meshes||!(c.controlled_mesh_bodies||c.near_follow_camera))return null;
 }
 if(Object.hasOwn(s,'motion')){
  const m=s.motion;
  if(!exact(m,['responsive_moving','stable_baseline','ambient_moving','runtime_sha256'])||!hash(m.runtime_sha256)||['responsive_moving','stable_baseline','ambient_moving'].some(k=>!Number.isInteger(m[k])||m[k]<0||m[k]>4096)||m.responsive_moving<1||m.responsive_moving>m.stable_baseline||m.ambient_moving>m.stable_baseline)return null;
 }
 const runtimeHashes=['touch','camera','motion'].filter(k=>Object.hasOwn(s,k)).map(k=>s[k].runtime_sha256);
 if(new Set(runtimeHashes).size>1)return null;
 const names=new Set();
 for(const c of s.cases){
  if(!exact(c,['name','result','before','after'])||typeof c.name!=='string'||!c.name.trim()||c.name.length>80||/[\x00-\x1f\x7f]/.test(c.name)||names.has(c.name)||!resultNames.includes(c.result)||!scalar(c.before)||!scalar(c.after))return null;
  if(c.result==='unverified'?(c.before!==null||c.after!==null):(c.before===null||c.after===null))return null;
  names.add(c.name);
 }
 const r=s.repair;
 if(!exact(r,['state','baseline'])||!['not_attempted','not_needed','not_available','accepted','rejected'].includes(r.state))return null;
 const current=counts(s.cases);
 if(r.state==='not_attempted'){if(r.baseline!==null)return null;}
 else{
  if(!exact(r.baseline,resultNames)||resultNames.some(k=>!Number.isSafeInteger(r.baseline[k])||r.baseline[k]<0||r.baseline[k]>3)||resultNames.reduce((n,k)=>n+r.baseline[k],0)!==s.cases.length)return null;
  if(r.state==='accepted'){if(!r.baseline.failed||current.failed!==0||current.passed<r.baseline.passed+r.baseline.failed)return null;}
  else if(resultNames.some(k=>r.baseline[k]!==current[k]))return null;
 }
 return s;
}
export async function storeGameplaySummary(env,id,runUrl,s){
 // A later run-attempt can supersede an older one. Same-attempt replays
 // never replace immutable evidence or create a new job. Cancelled jobs stay frozen.
 const body=JSON.stringify(s);
 const result=await env.DB.prepare("UPDATE jobs SET gameplay_summary_json=?,gameplay_summary_attempt=? WHERE id=? AND engine='godot' AND diagnostic=0 AND status='verified' AND run_url=? AND cancel_requested_at IS NULL AND (gameplay_summary_attempt IS NULL OR gameplay_summary_attempt<?)").bind(body,s.run_attempt,id,runUrl,s.run_attempt).run();
 if(result.meta.changes)return 'stored';
 const row=await env.DB.prepare("SELECT gameplay_summary_json,gameplay_summary_attempt,status,run_url,cancel_requested_at FROM jobs WHERE id=?").bind(id).first();
 return row?.status==='verified'&&row.run_url===runUrl&&row.cancel_requested_at==null&&row.gameplay_summary_attempt===s.run_attempt&&row.gameplay_summary_json===body?'existing':'not_stored';
}
