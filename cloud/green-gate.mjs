import {is3dVersion,validCreator3d,proofMatchesJob,proofMatchesWorkflow} from './template-profile.mjs';
import {verifyGreenGateOidc} from './github-auth.mjs';
const repo='PataraKutere/GAME-DEV-AGENT',base='https://github.com/'+repo+'/actions/runs/';
const id=s=>typeof s==='string'&&/^[1-9][0-9]{0,19}$/.test(s);
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const uuid=s=>typeof s==='string'&&/^[a-f0-9-]{36}$/i.test(s);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const workflows=['develop.yml','green2d-acceptance.yml','green3d-acceptance.yml'];
const artifactFor=(workflow,job)=>job?'verified-game-build':workflow==='green3d-acceptance.yml'?'green3d-verified-build':'green2d-verified-build';
const proofFields=['schema','apk_sha256','apk_bytes','syntax','smoke','arm64_sign'];
export function validateGreenProof(b){
 if(!exact(b,['run_id','run_attempt','job_id','workflow','proof'])||!id(b.run_id)||!Number.isSafeInteger(b.run_attempt)||b.run_attempt<1||b.run_attempt>10000||!workflows.includes(b.workflow)||(b.workflow==='develop.yml'?!uuid(b.job_id):b.job_id!==null))return null;
 const p=b.proof;
 if(!(exact(p,proofFields)&&p.schema===1||exact(p,[...proofFields,'profile','scene_3d','template_version'])&&p.schema===2&&p.profile==='3d_starter'&&p.scene_3d===true&&is3dVersion(p.template_version)||exact(p,[...proofFields,'profile','scene_3d','template_version','source_changed','input_observed'])&&validCreator3d(p)&&b.workflow==='develop.yml')||!hash(p.apk_sha256)||!Number.isSafeInteger(p.apk_bytes)||p.apk_bytes<=0||p.apk_bytes>512*1024*1024||p.syntax!==true||p.smoke!==true||p.arm64_sign!==true||!proofMatchesWorkflow(p,b.workflow))return null;
 return b;
}
function savedProof(g){try{return JSON.parse(g.proof_json)}catch{return null;}}
export async function readGreenGate(env,run,attempt,job){
 if(!id(String(run))||!Number.isSafeInteger(Number(attempt)))return null;
 return env.DB.prepare('SELECT * FROM green_apk_gates WHERE run_id=? AND run_attempt=? AND (job_id=? OR (job_id IS NULL AND ? IS NULL))').bind(String(run),Number(attempt),job??null,job??null).first();
}
export async function handleGreenGate(request,env,gh,json,verify=verifyGreenGateOidc){
 const header=request.headers.get('Authorization')||'';
 if(!header.startsWith('OIDC '))return json({error:'OIDC gerekli'},401);
 let b;try{const text=await request.text();if(text.length>3000)return json({error:'Kapı raporu çok uzun'},413);b=validateGreenProof(JSON.parse(text));}catch{}
 if(!b)return json({error:'Geçersiz yeşil APK kapısı raporu'},400);
 if(!await verify(header.slice(5),b.run_id,b.run_attempt,b.workflow))return json({error:'Kapı imzalı kimliği eşleşmedi'},401);
 const rr=await gh(env,'/actions/runs/'+b.run_id);if(!rr.ok)return json({error:'Çalışma doğrulanamadı'},502);
 const run=await rr.json();
 if(String(run.id)!==b.run_id||Number(run.run_attempt)!==b.run_attempt||run.repository?.full_name!==repo||run.path!=='.github/workflows/'+b.workflow||run.event!==(b.job_id?'workflow_dispatch':'push')||(b.job_id&&run.display_title!=='GDA | '+b.job_id))return json({error:'Kapı çalışma kimliği uyuşmuyor'},409);
 if(b.job_id){
  const job=await env.DB.prepare('SELECT id,run_url,status,cancel_requested_at,diagnostic,green_gate_required,error_template_version,dispatch_inputs_json FROM jobs WHERE id=?').bind(b.job_id).first();
  if(!job||job.diagnostic||!job.green_gate_required||job.cancel_requested_at!=null||job.run_url&&job.run_url!==base+b.run_id||!proofMatchesJob(b.proof,job))return json({error:'Görev kapı kimliği uyuşmuyor'},409);
 }
 const existing=await readGreenGate(env,b.run_id,b.run_attempt,b.job_id);
 if(existing){
  if(existing.apk_sha256!==b.proof.apk_sha256||Number(existing.apk_bytes)!==b.proof.apk_bytes||savedProof(existing)?.schema!==b.proof.schema||savedProof(existing)?.template_version!==b.proof.template_version)return json({error:'D1 SHA-256 kaydı eşleşmedi'},409);
  return json({verified:true,idempotent:true,apk_sha256:existing.apk_sha256,artifact_id:existing.artifact_id});
 }
 const jr=await gh(env,'/actions/runs/'+b.run_id+'/jobs?per_page=50');if(!jr.ok)return json({error:'Kapı iş adımları okunamadı'},502);
 const jobs=(await jr.json()).jobs||[],verifyJob=jobs.find(x=>x.name==='verify');
 const name=b.job_id?'Verify syntax and build':'Green APK actual isolated build';
 if(!jobs.some(x=>x.name==='generate'&&x.conclusion==='success')||verifyJob?.conclusion!=='success'||!verifyJob.steps?.some(s=>s.name===name&&s.conclusion==='success'))return json({error:'Gerçek derleme henüz başarılı değil'},409);
 const ar=await gh(env,'/actions/runs/'+b.run_id+'/artifacts?per_page=100');if(!ar.ok)return json({error:'Kapı arşivi okunamadı'},502);
 const artifactName=artifactFor(b.workflow,b.job_id);
 const artifacts=((await ar.json()).artifacts||[]).filter(x=>x.name===artifactName&&x.size_in_bytes>0&&!x.expired&&id(String(x.id)));
 if(artifacts.length!==1)return json({error:'Tek doğrulanmış APK arşivi bulunamadı'},409);
 const artifactId=String(artifacts[0].id),p=b.proof;
 await env.DB.prepare('INSERT OR IGNORE INTO green_apk_gates(run_id,run_attempt,job_id,apk_sha256,apk_bytes,artifact_id,proof_json) VALUES(?,?,?,?,?,?,?)').bind(b.run_id,b.run_attempt,b.job_id,p.apk_sha256,p.apk_bytes,artifactId,JSON.stringify(p)).run();
 const saved=await readGreenGate(env,b.run_id,b.run_attempt,b.job_id);
 if(!saved||saved.apk_sha256!==p.apk_sha256||Number(saved.apk_bytes)!==p.apk_bytes||saved.artifact_id!==artifactId||savedProof(saved)?.template_version!==p.template_version)return json({error:'D1 SHA-256 kaydı eşleşmedi'},409);
 return json({verified:true,apk_sha256:saved.apk_sha256,artifact_id:saved.artifact_id});
}

import {streamVerifiedArtifact} from './artifact-delivery.mjs';
const utf8=new TextDecoder('utf-8',{fatal:true});
export async function parseReceiptZip(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length<70||bytes.length>8192)throw Error('receipt size');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true);
 let e=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-128);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){e=i;break;}
 if(e<0||u16(e+4)||u16(e+6)||u16(e+8)!==1||u16(e+10)!==1)throw Error('receipt ZIP layout');
 const c=u32(e+16),cs=u32(e+12);if(c+cs!==e||cs<46||c+46>e||u32(c)!==0x02014b50)throw Error('receipt ZIP directory');
 const flags=u16(c+8),method=u16(c+10),packed=u32(c+20),size=u32(c+24),nl=u16(c+28),el=u16(c+30),cl=u16(c+32),off=u32(c+42);
 if(flags&1||![0,8].includes(method)||size<2||size>3000||packed>4096||c+46+nl+el+cl!==e||off!==0||utf8.decode(bytes.subarray(c+46,c+46+nl))!=='green-gate-receipt.json'||u32(0)!==0x04034b50||u16(6)!==flags||u16(8)!==method)throw Error('receipt ZIP fields');
 const localName=u16(26),localExtra=u16(28),start=30+localName+localExtra;
 if(start+packed>c||utf8.decode(bytes.subarray(30,30+localName))!=='green-gate-receipt.json')throw Error('receipt ZIP local header');
 let raw=bytes.subarray(start,start+packed);
 if(method===8){const reader=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();let chunks=[],n=0;try{while(true){const item=await reader.read();if(item.done)break;n+=item.value.length;if(n>size)throw Error('receipt inflated size');chunks.push(item.value)}}finally{await reader.cancel().catch(()=>{})}raw=new Uint8Array(n);let p=0;for(const chunk of chunks){raw.set(chunk,p);p+=chunk.length;}}
 if(raw.length!==size)throw Error('receipt length');
 return validateGreenProof(JSON.parse(utf8.decode(raw)));
}
export async function reconcileGreenGate(env,gh,run,jobs,jobId=null,{allowRunning=false,expectedHash=null,acceptanceWorkflow='green2d-acceptance.yml'}={}){
 const runId=String(run.id),attempt=Number(run.run_attempt),workflow=jobId?'develop.yml':acceptanceWorkflow;
 if(!workflows.includes(workflow)||!jobId&&workflow==='develop.yml')return null;
 if(!id(runId)||run.repository?.full_name!==repo||run.path!=='.github/workflows/'+workflow||run.event!==(jobId?'workflow_dispatch':'push')||(run.status!=='completed'&&!(allowRunning&&jobId&&run.status==='in_progress'))||(jobId&&run.display_title!=='GDA | '+jobId))return null;
 let job=null;
 if(jobId){job=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(jobId).first();if(!job?.green_gate_required||job.diagnostic||job.cancel_requested_at!=null||job.run_url&&job.run_url!==base+runId)return null;}
 const matches=p=>jobId?proofMatchesJob(p,job):proofMatchesWorkflow(p,workflow);
 const saved=await readGreenGate(env,runId,attempt,jobId);if(saved)return (!expectedHash||saved.apk_sha256===expectedHash)&&matches(savedProof(saved))?saved:null;
 const needed=jobId?'green-gate':'gate';
 if(!jobs.some(j=>j.name==='generate'&&j.conclusion==='success')||!jobs.some(j=>j.name==='verify'&&j.conclusion==='success'&&j.steps?.some(s=>s.name===(jobId?'Verify syntax and build':'Green APK actual isolated build')&&s.conclusion==='success'))||!jobs.some(j=>j.name===needed&&j.conclusion==='success'&&j.steps?.some(s=>s.name==='Independently hash actual APK'&&s.conclusion==='success')))return null;
 const r=await gh(env,'/actions/runs/'+runId+'/artifacts?per_page=100');if(!r.ok)return null;
 const artifacts=(await r.json()).artifacts||[],select=n=>artifacts.filter(a=>a.name===n&&a.expired===false&&id(String(a.id))&&a.size_in_bytes>0);
 const receipts=select('green-gate-receipt'),apks=select(artifactFor(workflow,jobId));
 if(receipts.length!==1||apks.length!==1||receipts[0].size_in_bytes>8192||!/^sha256:[a-f0-9]{64}$/.test(receipts[0].digest||''))return null;
 const receipt=receipts[0],download=await streamVerifiedArtifact(env,String(receipt.id),receipt.size_in_bytes);if(!download.ok)return null;
 const bytes=new Uint8Array(await download.arrayBuffer()),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
 if('sha256:'+digest!==receipt.digest)return null;
 let b;try{b=await parseReceiptZip(bytes)}catch{return null;}
 if(!b||b.run_id!==runId||b.run_attempt!==attempt||b.job_id!==jobId||b.workflow!==workflow)return null;
 const p=b.proof,artifactId=String(apks[0].id);
 if(expectedHash&&p.apk_sha256!==expectedHash||!matches(p))return null;
 if(jobId){
  await env.DB.prepare("INSERT OR IGNORE INTO green_apk_gates(run_id,run_attempt,job_id,apk_sha256,apk_bytes,artifact_id,proof_json) SELECT ?,?,?,?,?,?,? FROM jobs WHERE id=? AND green_gate_required=1 AND diagnostic=0 AND cancel_requested_at IS NULL AND (run_url IS NULL OR run_url=?) AND NOT EXISTS(SELECT 1 FROM jobs other WHERE other.run_url=? AND other.id<>?)").bind(runId,attempt,jobId,p.apk_sha256,p.apk_bytes,artifactId,JSON.stringify(p),jobId,base+runId,base+runId,jobId).run();
 }else await env.DB.prepare('INSERT OR IGNORE INTO green_apk_gates(run_id,run_attempt,job_id,apk_sha256,apk_bytes,artifact_id,proof_json) VALUES(?,?,?,?,?,?,?)').bind(runId,attempt,jobId,p.apk_sha256,p.apk_bytes,artifactId,JSON.stringify(p)).run();
 const match=await readGreenGate(env,runId,attempt,jobId);
 return match&&match.apk_sha256===p.apk_sha256&&Number(match.apk_bytes)===p.apk_bytes&&match.artifact_id===artifactId&&savedProof(match)?.template_version===p.template_version?match:null;
}
