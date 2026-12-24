import {streamVerifiedArtifact} from './artifact-delivery.mjs';

const REPO='PataraKutere/GAME-DEV-AGENT',BASE='https://github.com/'+REPO+'/actions/runs/';
const id=s=>typeof s==='string'&&/^[1-9][0-9]{0,19}$/.test(s);
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
const excludedJobs=new Set(['51541173-2920-4000-8000-000000000006','51523132-2930-4000-8000-000000000005']);
const keys=['schema','job_id','run_id','run_attempt','build_attempts','repairs','early_stop'];
const count=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const eligible=j=>j&&j.diagnostic===0&&j.engine==='godot'&&j.green_gate_required===1&&j.cancel_requested_at==null&&j.resume_mode!=='rebuild'&&!excludedJobs.has(j.id)&&['verified','partial_blocked'].includes(j.status);
export function validateQualityReceipt(b){
 if(!b||Object.keys(b).length!==keys.length||!keys.every(k=>Object.hasOwn(b,k))||b.schema!==1||!uuid(b.job_id)||!id(b.run_id)||!count(b.run_attempt,1,9999)||!count(b.build_attempts,0,4)||!count(b.repairs,Math.max(0,b.build_attempts-1),b.build_attempts)||typeof b.early_stop!=='boolean')return null;
 if(b.early_stop&&(b.build_attempts!==1||b.repairs!==0))return null;
 return b;
}
function trusted(env,run,jobs,j,b){
 if(!eligible(j)||!b||b.job_id!==j.id||j.run_url!==BASE+b.run_id||String(run?.id)!==b.run_id||run.run_attempt!==b.run_attempt||run.display_title!=='GDA | '+j.id||run.repository?.full_name!==REPO||run.path!=='.github/workflows/develop.yml'||run.event!=='workflow_dispatch'||run.status!=='completed'||!['success','failure'].includes(run.conclusion))return null;
 const generate=jobs.find(x=>x.name==='generate'),verify=jobs.find(x=>x.name==='verify'),report=jobs.find(x=>x.name==='report'),gate=jobs.find(x=>x.name==='green-gate');
 if(!generate||!report||report.status!=='completed'||!report.steps?.some(x=>x.name==='Record quality metrics receipt'&&x.conclusion==='success')||!report.steps?.some(x=>x.name==='Upload quality metrics receipt'&&x.conclusion==='success'))return null;
 if(!jobs.every(x=>x.run_attempt==null||Number(x.run_attempt)===b.run_attempt))return null;
 if(jobs.some(x=>x.steps?.some(s=>s.name==='Record quota deferred'&&s.conclusion==='success')))return null;
 if(b.build_attempts===0){
  if(j.status!=='partial_blocked'||generate.conclusion!=='failure'||verify?.conclusion!=='skipped'||gate?.conclusion!=='skipped'||!generate.steps?.some(x=>['Generate scoped patches','Verify cumulative model patch scope'].includes(x.name)&&x.conclusion==='failure'))return null;
 }else{
  if(generate.conclusion!=='success'||!verify||!['success','failure'].includes(verify.conclusion)||!verify.steps?.some(x=>x.name==='Verify syntax and build'&&['success','failure'].includes(x.conclusion)))return null;
 }
 if(b.early_stop&&(verify.conclusion!=='failure'||!verify.steps?.some(x=>x.name==='Record first build error receipt'&&x.conclusion==='success')))return null;
 if(j.status==='verified'&&(!hash(j.apk_sha256)||verify.conclusion!=='success'||gate?.conclusion!=='success'||!gate.steps?.some(s=>s.name==='Independently hash actual APK'&&s.conclusion==='success')))return null;
 const t=Date.parse(report.completed_at);
 if(!Number.isFinite(t)||t>Date.now()+60_000)return null;
 return {completed_at:new Date(t).toISOString(),first_pass:j.status==='verified'&&b.run_attempt===1&&b.build_attempts===1&&b.repairs===0?1:0,early_stop:b.early_stop?1:0};
}
const utf8=new TextDecoder('utf-8',{fatal:true});
export async function parseQualityReceiptZip(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length<70||bytes.length>8192)throw Error('receipt size');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true),name='quality-metrics-receipt.json';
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
 return validateQualityReceipt(JSON.parse(utf8.decode(raw)));
}

export async function reconcileQualityMetrics(env,gh,run,jobs,job,stream=streamVerifiedArtifact){
 if(!eligible(job)||run?.status!=='completed'||!id(String(run?.id))||job.run_url!==BASE+String(run.id)||!count(run.run_attempt,1,9999))return false;
 // A retry can change a pending green gate decision; never accept an older run attempt.
 const existing=await env.DB.prepare('SELECT run_id,run_attempt,first_pass,repairs,early_stop FROM job_quality_metrics WHERE job_id=?').bind(job.id).first();
 if(existing&&(existing.run_id!==String(run.id)||existing.run_attempt>run.run_attempt))return false;
 if(existing&&existing.run_attempt===run.run_attempt){
  const desired=job.status==='verified'&&run.run_attempt===1&&existing.repairs===0&&existing.early_stop===0?1:0;
  if(existing.first_pass===desired)return true;
 }
 const report=jobs.find(x=>x.name==='report');if(!report?.steps?.some(x=>x.name==='Upload quality metrics receipt'&&x.conclusion==='success'))return false;
 const name='quality-metrics-receipt-'+run.run_attempt;
 const listing=await gh(env,'/actions/runs/'+run.id+'/artifacts?per_page=100');if(!listing.ok)return false;
 const candidates=((await listing.json()).artifacts||[]).filter(a=>a.name===name&&a.expired===false&&id(String(a.id))&&count(a.size_in_bytes,70,8192)&&/^sha256:[a-f0-9]{64}$/.test(a.digest||'')&&(!a.workflow_run||String(a.workflow_run.id)===String(run.id)));
 if(candidates.length!==1)return false;
 const a=candidates[0],metadata=await gh(env,'/actions/artifacts/'+a.id);if(!metadata.ok)return false;
 const m=await metadata.json();
 if(String(m.id)!==String(a.id)||m.name!==a.name||m.expired!==false||m.size_in_bytes!==a.size_in_bytes||m.digest!==a.digest||String(m.workflow_run?.id)!==String(run.id)||m.workflow_run?.head_sha!==run.head_sha||!(Date.parse(m.expires_at)>Date.now()))return false;
 const response=await stream(env,String(a.id),a.size_in_bytes);if(!response.ok)return false;
 const bytes=new Uint8Array(await response.arrayBuffer());
 if(bytes.length!==a.size_in_bytes)return false;
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 if('sha256:'+digest!==a.digest)return false;
 let b;try{b=await parseQualityReceiptZip(bytes);}catch{return false;}
 const result=trusted(env,run,jobs,job,b);if(!result)return false;
 const saved=await env.DB.prepare(`INSERT INTO job_quality_metrics(job_id,run_id,run_attempt,completed_at,first_pass,early_stop,repairs)
 SELECT id,?,?,?,?,?,? FROM jobs WHERE id=? AND diagnostic=0 AND engine='godot' AND green_gate_required=1 AND status=? AND run_url=? AND cancel_requested_at IS NULL AND COALESCE(resume_mode,'')!='rebuild'
 ON CONFLICT(job_id) DO UPDATE SET run_id=excluded.run_id,run_attempt=excluded.run_attempt,completed_at=excluded.completed_at,first_pass=excluded.first_pass,early_stop=excluded.early_stop,repairs=excluded.repairs
 WHERE job_quality_metrics.run_id=excluded.run_id AND job_quality_metrics.run_attempt<=excluded.run_attempt`)
 .bind(b.run_id,b.run_attempt,result.completed_at,result.first_pass,result.early_stop,b.repairs,job.id,job.status,BASE+b.run_id).run();
 return saved.meta.changes>0;
}
export async function getQualityMetrics(env){
 // Only currently terminal real jobs in the last 30 days with a proven receipt.
 const row=await env.DB.prepare(`SELECT COUNT(*) AS n,AVG(m.first_pass)*100 AS pass_rate,SUM(m.early_stop) AS stops,AVG(m.repairs) AS repairs
 FROM job_quality_metrics m JOIN jobs j ON j.id=m.job_id
 WHERE j.diagnostic=0 AND j.engine='godot' AND j.green_gate_required=1 AND j.status IN ('verified','partial_blocked') AND j.cancel_requested_at IS NULL AND COALESCE(j.resume_mode,'')!='rebuild'
 AND j.run_url='https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/'||m.run_id
 AND j.id NOT IN ('51541173-2920-4000-8000-000000000006','51523132-2930-4000-8000-000000000005')
 AND julianday(m.completed_at)>=julianday('now','-30 days') AND julianday(m.completed_at)<=julianday('now')`).first();
 const n=Number(row?.n||0),round=v=>Math.round(Number(v)*100)/100;
 return {first_pass_rate:n?round(row.pass_rate):null,early_stops:n?Number(row.stops):null,avg_repairs:n?round(row.repairs):null,sample_size:n,window_days:30};
}
