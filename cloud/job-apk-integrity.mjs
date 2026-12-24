import {proofMatchesJob} from './template-profile.mjs';
import {validateGreenProof} from './green-gate.mjs';
const BASE='https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/';
const id=v=>typeof v==='string'&&/^[1-9][0-9]{0,19}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function jobGateProof(row, gate, attempt=null){
 if(!row||row.diagnostic||row.engine!=='godot'||row.status!=='verified'||!row.green_gate_required||row.cancel_requested_at!=null||!gate||gate.job_id!==row.id)return null;
 const rid=typeof row.run_url==='string'&&row.run_url.startsWith(BASE)?row.run_url.slice(BASE.length):null;
 const n=Number(gate.run_attempt),bytes=Number(gate.apk_bytes);
 if(!id(rid)||String(gate.run_id)!==rid||!id(gate.artifact_id)||row.artifact_url!==BASE+rid+'/artifacts/'+gate.artifact_id||!hash(gate.apk_sha256)||!Number.isSafeInteger(n)||n<1||(attempt!==null&&n!==Number(attempt)))return null;
 let proof;try{proof=JSON.parse(gate.proof_json);}catch{return null;}
 if(!validateGreenProof({run_id:rid,run_attempt:n,job_id:row.id,workflow:'develop.yml',proof})||!proofMatchesJob(proof,row)||proof.apk_sha256!==gate.apk_sha256||proof.apk_bytes!==bytes)return null;
 return {gate_verified:true,gate_apk_sha256:gate.apk_sha256,gate_apk_bytes:bytes,gate_run_attempt:n};
}
export async function decorateGateJobs(env,rows){
 if(!Array.isArray(rows))return [];
 const ids=rows.filter(r=>r.engine==='godot'&&r.status==='verified'&&r.green_gate_required&&!r.diagnostic).map(r=>r.id);
 const byJob=new Map();
 if(ids.length){
  try{
   // Bounded by list limit; only most recent D1 attempt may offer a ready result.
   const q=await env.DB.prepare('SELECT * FROM green_apk_gates WHERE job_id IN ('+ids.map(()=>'?').join(',')+') ORDER BY run_attempt DESC').bind(...ids).all();
   for(const gate of q.results||[])if(!byJob.has(gate.job_id))byJob.set(gate.job_id,gate);
  }catch{} // Missing migration or read failure must never advertise an APK.
 }
 return rows.map(row=>{
  if(row.engine!=='godot')return row;
  const verifiedGate=byJob.get(row.id),p=jobGateProof(row,verifiedGate);
  const verifiedAt=p&&typeof verifiedGate.verified_at==='string'&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(verifiedGate.verified_at)?verifiedGate.verified_at.replace(' ','T')+'Z':null;
  // Retain immutable D1 history; suppress unsafe links in API projections only.
  return {...row,apk_url:null,artifact_url:p?row.artifact_url:null,gate_verified:!!p,gate_verified_at:verifiedAt,apk_sha256:p?p.gate_apk_sha256:null,...(p||{})};
 });
}
