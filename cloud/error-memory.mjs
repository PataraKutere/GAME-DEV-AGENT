import {profileVersion,profileOf,TEMPLATE_2D} from './template-profile.mjs';
import {streamVerifiedArtifact} from './artifact-delivery.mjs';
const REPO='PataraKutere/GAME-DEV-AGENT',BASE='https://github.com/'+REPO+'/actions/runs/';
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const id=s=>typeof s==='string'&&/^[1-9][0-9]{0,19}$/.test(s);
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
const allowedSteps=new Set(['generate','verify','syntax','smoke','android_export','export','sign','build','scope','green_gate','gameplay','runner','unknown']);
const allowedKinds=new Set(['gdscript_parse','missing_resource','build_export','signature','network','quota','timeout','scope','runtime','toolchain','unknown']);
const eligibleKinds=new Set(['gdscript_parse','missing_resource','build_export','signature','scope','runtime','toolchain']);
const scopeKey=s=>hash(s);
const templateKey=s=>hash(s);
export const ERROR_TEMPLATE_VERSION=TEMPLATE_2D; // SHA-256 of canonical locked_files() manifest
const TTL_MS=30*24*60*60*1000;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const keys=['schema','job_id','run_id','run_attempt','fingerprint','stopped_step','repeat','error_kind'];
export function validateErrorReceipt(b){
 return ((b?.schema===1&&exact(b,keys))||(b?.schema===2&&exact(b,[...keys,'template_version','scope'])&&templateKey(b.template_version)&&scopeKey(b.scope)))&&uuid(b.job_id)&&id(b.run_id)&&Number.isSafeInteger(b.run_attempt)&&b.run_attempt>=1&&b.run_attempt<=10000&&hash(b.fingerprint)&&allowedSteps.has(b.stopped_step)&&typeof b.repeat==='boolean'&&allowedKinds.has(b.error_kind)?b:null;
}
const canonical=(run,job)=>job.run_url===BASE+String(run?.id)&&run?.display_title==='GDA | '+job.id&&run?.repository?.full_name===REPO&&run?.path==='.github/workflows/develop.yml'&&run?.event==='workflow_dispatch';
const trustedFailure=(run,jobs)=>run?.status==='completed'&&run?.conclusion==='failure'&&!jobs.some(j=>j.steps?.some(s=>s.name==='Record quota deferred'&&s.conclusion==='success'))&&jobs.some(j=>j.conclusion==='failure'&&j.steps?.some(s=>s.conclusion==='success'&&((j.name==='verify'&&s.name==='Record first build error receipt')||(j.name==='generate'&&s.name==='Record first generation error receipt')||(j.name==='green-gate'&&s.name==='Record first gate error receipt'))));
const allowedEngines=new Set(['godot','canvas','three']);
const kindSql="'gdscript_parse','missing_resource','build_export','signature','scope','runtime','toolchain'";
const scoped=job=>allowedEngines.has(job?.engine)&&templateKey(job.error_template_version)&&scopeKey(job.error_scope)&&!job.diagnostic;
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('');
async function currentScope(env,job){
 // Continuations inherit a durable scope only from a same-engine, same-project parent.
 if(job.parent_job_id){
  const p=await env.DB.prepare('SELECT engine,project_id,error_scope,error_template_version,dispatch_inputs_json,diagnostic FROM jobs WHERE id=?').bind(job.parent_job_id).first();
  if(p&&!p.diagnostic&&p.engine===job.engine&&p.project_id===job.project_id&&profileVersion(p)===profileVersion(job)&&scopeKey(p.error_scope))return p.error_scope;
  // Missing historical scope: do not guess that distinct legacy game trees are related.
  return digest(JSON.stringify([profileOf(job)==='creator3d'?'gda-creator3d-lineage-v1':profileOf(job)==='3d_starter'?'gda-3d-lineage-v2':'gda-lineage-v2',job.id]));
 }
 let snapshot={};try{snapshot=JSON.parse(job.dispatch_inputs_json||'{}')||{};}catch{}
 if(job.project_id){
  const project=await env.DB.prepare('SELECT repository,branch FROM projects WHERE id=?').bind(job.project_id).first();
  // A different repository or branch is a different failure domain.
  if(project)return digest(JSON.stringify([profileOf(job)==='creator3d'?'gda-creator3d-project-v1':profileOf(job)==='3d_starter'?'gda-3d-project-v2':'gda-project-v2',job.project_id,snapshot.project_repository||snapshot.repository||project.repository,snapshot.project_branch||snapshot.branch||project.branch,snapshot.repository?'repository':'locked']));
 }
 return digest(JSON.stringify([profileOf(job)==='creator3d'?'gda-creator3d-lineage-v1':profileOf(job)==='3d_starter'?'gda-3d-lineage-v2':'gda-lineage-v2',job.id]));
}
// Scope is set by the Worker using durable job/project identity immediately before
// dispatch, never taken from model output or a runner receipt.
export async function prepareErrorContext(env,jobId){
 const job=await env.DB.prepare('SELECT id,engine,project_id,parent_job_id,diagnostic,dispatch_inputs_json,error_template_version,error_scope FROM jobs WHERE id=?').bind(jobId).first();
 if(!job||job.diagnostic||!allowedEngines.has(job.engine))return [];
 if(job.error_template_version!=null||job.error_scope!=null){if(!scoped(job))return [];}
 else {
  const scope=await currentScope(env,job),version=profileVersion(job);
  const claimed=await env.DB.prepare('UPDATE jobs SET error_template_version=?,error_scope=? WHERE id=? AND error_template_version IS NULL AND error_scope IS NULL AND cancel_requested_at IS NULL').bind(version,scope,jobId).run();
  if(!claimed.meta.changes)return [];
  job.error_template_version=version;job.error_scope=scope;
 }
 const entries=await knownErrorFingerprints(env,job);
 return {schema:2,template_version:job.error_template_version,scope:job.error_scope,entries};
}
export async function knownErrorFingerprints(env,job){
 if(!scoped(job))return [];
 const r=await env.DB.prepare(`SELECT fingerprint,first_seen_at FROM build_error_memory_v2 WHERE engine=? AND template_version=? AND scope=? AND first_job_id!=? AND first_seen_at>datetime('now','-30 days') AND error_kind IN (${kindSql}) ORDER BY first_seen_at DESC, fingerprint LIMIT 50`).bind(job.engine,job.error_template_version,job.error_scope,job.id).all();
 return (r.results||[]).map(x=>({fingerprint:x.fingerprint,expires_at:Date.parse(x.first_seen_at.replace(' ','T')+'Z')+TTL_MS})).filter(x=>hash(x.fingerprint)&&Number.isSafeInteger(x.expires_at)&&x.expires_at>Date.now());
}

// Bounded cleanup affects only the new memory cache; job history and V1
// memory are never deleted. Lookup enforces TTL even if cleanup is delayed.
export async function pruneExpiredErrorMemory(env){
 const result=await env.DB.prepare("DELETE FROM build_error_memory_v2 WHERE first_seen_at<=datetime('now','-30 days') AND rowid IN (SELECT rowid FROM build_error_memory_v2 WHERE first_seen_at<=datetime('now','-30 days') ORDER BY first_seen_at LIMIT 100)").run();
 return result.meta?.changes||0;
}
export async function lookupErrorFingerprint(env,job,run,fingerprint){
 if(!job||job.diagnostic||!hash(fingerprint)||!canonical(run,{...job,run_url:job.run_url||BASE+String(run?.id)}))return null;
 if(!scoped(job))return {recognized:false,reason:'new_error'};
 const prior=await env.DB.prepare(`SELECT fingerprint FROM build_error_memory_v2 WHERE engine=? AND template_version=? AND scope=? AND fingerprint=? AND first_job_id!=? AND first_seen_at>datetime('now','-30 days') AND error_kind IN (${kindSql})`).bind(job.engine,job.error_template_version,job.error_scope,fingerprint,job.id).first();
 return {recognized:!!prior,reason:prior?'same_error_seen':'new_error'};
}
export async function storeErrorMemory(env,job,run,jobs,value){
 const b=validateErrorReceipt(value);
 if(!b||!job||job.diagnostic||job.cancel_requested_at!=null||job.status!=='partial_blocked'||!canonical(run,job)||!trustedFailure(run,jobs)||b.job_id!==job.id||b.run_id!==String(run.id)||b.run_attempt!==Number(run.run_attempt))return false;
 // Re-read the durable context, which can never be supplied by the artifact.
 const current=await env.DB.prepare('SELECT id,engine,diagnostic,status,cancel_requested_at,run_url,error_template_version,error_scope,first_error_fingerprint,error_run_id,error_run_attempt,repeated_error FROM jobs WHERE id=?').bind(job.id).first();
 if(!current||current.diagnostic||current.status!=='partial_blocked'||current.cancel_requested_at!=null||current.run_url!==job.run_url)return false;
 if(current.first_error_fingerprint!=null){
  return current.first_error_fingerprint===b.fingerprint&&current.error_run_id===b.run_id&&Number(current.error_run_attempt)===b.run_attempt?{recognized:current.repeated_error===1}:false;
 }
 if(b.schema===2&&(!scoped(current)||b.template_version!==current.error_template_version||b.scope!==current.error_scope))return false;
 const useMemory=b.schema===2&&eligibleKinds.has(b.error_kind);
 const statements=[];
 if(useMemory){
  // The collision domain is the exact four-part key. Refresh only an expired
  // entry on a genuinely new job, never delete prior job-history records.
  statements.push(env.DB.prepare(`INSERT INTO build_error_memory_v2(engine,template_version,scope,fingerprint,first_job_id,first_run_id,first_run_attempt,stopped_step,error_kind) SELECT engine,error_template_version,error_scope,?,?,?,?,?,? FROM jobs WHERE id=? AND diagnostic=0 AND status='partial_blocked' AND run_url=? AND cancel_requested_at IS NULL AND first_error_fingerprint IS NULL AND error_template_version=? AND error_scope=? ON CONFLICT(engine,template_version,scope,fingerprint) DO UPDATE SET first_job_id=excluded.first_job_id,first_run_id=excluded.first_run_id,first_run_attempt=excluded.first_run_attempt,stopped_step=excluded.stopped_step,error_kind=excluded.error_kind,first_seen_at=datetime('now') WHERE build_error_memory_v2.first_seen_at<=datetime('now','-30 days') AND build_error_memory_v2.first_job_id!=excluded.first_job_id`).bind(b.fingerprint,b.job_id,b.run_id,b.run_attempt,b.stopped_step,b.error_kind,b.job_id,BASE+b.run_id,b.template_version,b.scope));
 }
 // V1 and transient receipts remain audit-only. Expired matches never cause
 // repeated=true; no raw diagnostic or old global key is consulted.
 const repeated=useMemory?`COALESCE((SELECT CASE WHEN first_job_id!=jobs.id AND first_seen_at>datetime('now','-30 days') THEN 1 ELSE 0 END FROM build_error_memory_v2 WHERE engine=jobs.engine AND template_version=jobs.error_template_version AND scope=jobs.error_scope AND fingerprint=?),0)`:'0';
 const bind=[b.fingerprint,b.run_id,b.run_attempt,b.stopped_step,b.error_kind,...(useMemory?[b.fingerprint]:[]),b.job_id,BASE+b.run_id];
 if(b.schema===2)bind.push(b.template_version,b.scope);
 statements.push(env.DB.prepare(`UPDATE jobs SET first_error_fingerprint=?,error_run_id=?,error_run_attempt=?,stopped_step=?,error_kind=?,repeated_error=${repeated},apk_sha256=NULL WHERE id=? AND diagnostic=0 AND status='partial_blocked' AND run_url=? AND cancel_requested_at IS NULL AND first_error_fingerprint IS NULL${b.schema===2?' AND error_template_version=? AND error_scope=?':''}`).bind(...bind));
 await env.DB.batch(statements);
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
