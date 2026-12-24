import {streamVerifiedArtifact} from './artifact-delivery.mjs';
const REPO='PataraKutere/GAME-DEV-AGENT',BASE='https://github.com/'+REPO+'/actions/runs/';
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const id=s=>typeof s==='string'&&/^[1-9][0-9]{0,19}$/.test(s);
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
const allowedSteps=new Set(['generate','verify','syntax','smoke','android_export','export','sign','build','scope','green_gate','gameplay','runner','unknown']);
const allowedKinds=new Set(['gdscript_parse','missing_resource','build_export','signature','network','scope','runtime','toolchain','unknown']);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function validateErrorReceipt(b){
 return exact(b,['schema','job_id','run_id','run_attempt','fingerprint','stopped_step','repeat','error_kind'])&&b.schema===1&&uuid(b.job_id)&&id(b.run_id)&&Number.isSafeInteger(b.run_attempt)&&b.run_attempt>=1&&b.run_attempt<=10000&&hash(b.fingerprint)&&allowedSteps.has(b.stopped_step)&&typeof b.repeat==='boolean'&&allowedKinds.has(b.error_kind)?b:null;
}
const canonical=(run,job)=>job.run_url===BASE+String(run?.id)&&run?.display_title==='GDA | '+job.id&&run?.repository?.full_name===REPO&&run?.path==='.github/workflows/develop.yml'&&run?.event==='workflow_dispatch';
const trustedFailure=(run,jobs)=>run?.status==='completed'&&run?.conclusion==='failure'&&!jobs.some(j=>j.steps?.some(s=>s.name==='Record quota deferred'&&s.conclusion==='success'))&&jobs.some(j=>j.conclusion==='failure'&&j.steps?.some(s=>s.conclusion==='success'&&((j.name==='verify'&&s.name==='Record first build error receipt')||(j.name==='generate'&&s.name==='Record first generation error receipt')||(j.name==='green-gate'&&s.name==='Record first gate error receipt'))));
export async function knownErrorFingerprints(env,engine){
 if(!['godot','canvas','three'].includes(engine))return [];
 const r=await env.DB.prepare('SELECT fingerprint FROM build_error_memory WHERE engine=? ORDER BY first_seen_at DESC, fingerprint LIMIT 50').bind(engine).all();
 return (r.results||[]).map(x=>x.fingerprint).filter(hash);
}
export async function lookupErrorFingerprint(env,job,run,fingerprint){
 if(!job||job.diagnostic||!hash(fingerprint)||!canonical(run,{...job,run_url:job.run_url||BASE+String(run?.id)}))return null;
 const prior=await env.DB.prepare('SELECT fingerprint FROM build_error_memory WHERE engine=? AND fingerprint=?').bind(job.engine,fingerprint).first();
 return {recognized:!!prior,reason:prior?'same_error_seen':'new_error'};
}
export async function storeErrorMemory(env,job,run,jobs,value){
 const b=validateErrorReceipt(value);
 if(!b||!job||job.diagnostic||job.cancel_requested_at!=null||job.status!=='partial_blocked'||!canonical(run,job)||!trustedFailure(run,jobs)||b.job_id!==job.id||b.run_id!==String(run.id)||b.run_attempt!==Number(run.run_attempt))return false;
 // Both statements are conditioned on the same durable job/run/status. A replay
 // cannot replace the first receipt or mark itself as a repeated error.
 await env.DB.batch([
  env.DB.prepare("INSERT OR IGNORE INTO build_error_memory(engine,fingerprint,first_job_id,first_run_id,first_run_attempt,stopped_step,error_kind) SELECT engine,?,?,?,?,?,? FROM jobs WHERE id=? AND diagnostic=0 AND status='partial_blocked' AND run_url=? AND cancel_requested_at IS NULL AND (first_error_fingerprint IS NULL OR first_error_fingerprint=?)").bind(b.fingerprint,b.job_id,b.run_id,b.run_attempt,b.stopped_step,b.error_kind,b.job_id,BASE+b.run_id,b.fingerprint),
  env.DB.prepare("UPDATE jobs SET first_error_fingerprint=?,error_run_id=?,error_run_attempt=?,stopped_step=?,error_kind=?,repeated_error=(SELECT CASE WHEN first_job_id=? AND first_run_id=? AND first_run_attempt=? THEN 0 ELSE 1 END FROM build_error_memory WHERE engine=jobs.engine AND fingerprint=?),apk_sha256=NULL WHERE id=? AND diagnostic=0 AND status='partial_blocked' AND run_url=? AND cancel_requested_at IS NULL AND (first_error_fingerprint IS NULL OR first_error_fingerprint=?) AND (error_run_attempt IS NULL OR error_run_attempt<=?)").bind(b.fingerprint,b.run_id,b.run_attempt,b.stopped_step,b.error_kind,b.job_id,b.run_id,b.run_attempt,b.fingerprint,b.job_id,BASE+b.run_id,b.fingerprint,b.run_attempt)
 ]);
 const row=await env.DB.prepare('SELECT first_error_fingerprint,error_run_id,error_run_attempt,repeated_error FROM jobs WHERE id=?').bind(job.id).first();
 return row?.first_error_fingerprint===b.fingerprint&&row.error_run_id===b.run_id&&row.error_run_attempt===b.run_attempt?{recognized:row.repeated_error===1}:false;
}
const utf8=new TextDecoder('utf-8',{fatal:true});
export async function parseErrorReceiptZip(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length<70||bytes.length>8192)throw Error('receipt size');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true),name='error-memory-receipt.json';
 let e=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-128);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){e=i;break;}
 if(e<0||u16(e+4)||u16(e+6)||u16(e+8)!==1||u16(e+10)!==1)throw Error('receipt ZIP layout');
 const c=u32(e+16),cs=u32(e+12);if(c+cs!==e||cs<46||c+46>e||u32(c)!==0x02014b50)throw Error('receipt ZIP directory');
 const flags=u16(c+8),method=u16(c+10),packed=u32(c+20),size=u32(c+24),nl=u16(c+28),el=u16(c+30),cl=u16(c+32),off=u32(c+42);
 if(flags&1||![0,8].includes(method)||size<2||size>3000||packed>4096||c+46+nl+el+cl!==e||off!==0||utf8.decode(bytes.subarray(c+46,c+46+nl))!==name||u32(0)!==0x04034b50||u16(6)!==flags||u16(8)!==method)throw Error('receipt ZIP fields');
 const localName=u16(26),localExtra=u16(28),start=30+localName+localExtra;
 if(start+packed>c||utf8.decode(bytes.subarray(30,30+localName))!==name)throw Error('receipt ZIP local header');
 let raw=bytes.subarray(start,start+packed);
 if(method===8){const reader=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();let chunks=[],n=0;try{while(true){const item=await reader.read();if(item.done)break;n+=item.value.length;if(n>size)throw Error('receipt inflated size');chunks.push(item.value)}}finally{await reader.cancel().catch(()=>{})}raw=new Uint8Array(n);let p=0;for(const chunk of chunks){raw.set(chunk,p);p+=chunk.length;}}
 if(raw.length!==size)throw Error('receipt length');
 return validateErrorReceipt(JSON.parse(utf8.decode(raw)));
}
export async function reconcileErrorMemory(env,gh,run,jobs,job,stream=streamVerifiedArtifact){
 if(!job||job.diagnostic||job.cancel_requested_at!=null||job.status!=='partial_blocked'||!canonical(run,job)||!trustedFailure(run,jobs))return false;
 if(job.error_run_id===String(run.id)&&job.error_run_attempt===Number(run.run_attempt)&&job.first_error_fingerprint)return {recognized:job.repeated_error===1};
 // Read only the immutable, bounded receipt emitted by the trusted build step.
 const r=await gh(env,'/actions/runs/'+run.id+'/artifacts?per_page=100');if(!r.ok)return false;
 const list=((await r.json()).artifacts||[]).filter(a=>a.name==='error-memory-receipt'&&a.expired===false&&id(String(a.id))&&Number.isSafeInteger(a.size_in_bytes)&&a.size_in_bytes>=70&&a.size_in_bytes<=8192&&/^sha256:[a-f0-9]{64}$/.test(a.digest||'')&&(!a.workflow_run||String(a.workflow_run.id)===String(run.id)));
 if(list.length!==1)return false;
 const candidate=list[0],metadata=await gh(env,'/actions/artifacts/'+candidate.id);if(!metadata.ok)return false;
 const a=await metadata.json();
 if(String(a.id)!==String(candidate.id)||a.name!==candidate.name||a.expired!==false||a.size_in_bytes!==candidate.size_in_bytes||a.digest!==candidate.digest||String(a.workflow_run?.id)!==String(run.id)||a.workflow_run?.head_sha!==run.head_sha||!a.expires_at||!(Date.parse(a.expires_at)>Date.now()))return false;
 const response=await stream(env,String(a.id),a.size_in_bytes);if(!response.ok)return false;
 const data=new Uint8Array(await response.arrayBuffer());
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('');
 if('sha256:'+digest!==a.digest)return false;
 let receipt;try{receipt=await parseErrorReceiptZip(data);}catch{return false;}
 return storeErrorMemory(env,job,run,jobs,receipt);
}
