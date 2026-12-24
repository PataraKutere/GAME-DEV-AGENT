import {verifyGreenGateOidc} from './github-auth.mjs';
const repo='PataraKutere/GAME-DEV-AGENT',base='https://github.com/'+repo+'/actions/runs/';
const id=s=>typeof s==='string'&&/^[1-9][0-9]{0,19}$/.test(s);
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const uuid=s=>typeof s==='string'&&/^[a-f0-9-]{36}$/i.test(s);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function validateGreenProof(b){
 return exact(b,['run_id','run_attempt','job_id','workflow','proof'])&&id(b.run_id)&&Number.isSafeInteger(b.run_attempt)&&b.run_attempt>=1&&b.run_attempt<=10000&&
 ['develop.yml','green2d-acceptance.yml'].includes(b.workflow)&&(b.workflow==='develop.yml'?uuid(b.job_id):b.job_id===null)&&
 exact(b.proof,['schema','apk_sha256','apk_bytes','syntax','smoke','arm64_sign'])&&b.proof.schema===1&&hash(b.proof.apk_sha256)&&Number.isSafeInteger(b.proof.apk_bytes)&&b.proof.apk_bytes>0&&b.proof.apk_bytes<=512*1024*1024&&b.proof.syntax===true&&b.proof.smoke===true&&b.proof.arm64_sign===true?b:null;
}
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
  const job=await env.DB.prepare('SELECT id,run_url,status,cancel_requested_at,diagnostic,green_gate_required FROM jobs WHERE id=?').bind(b.job_id).first();
  if(!job||job.diagnostic||!job.green_gate_required||job.cancel_requested_at!=null||job.run_url&&job.run_url!==base+b.run_id)return json({error:'Görev kapı kimliği uyuşmuyor'},409);
 }
 const jr=await gh(env,'/actions/runs/'+b.run_id+'/jobs?per_page=50');if(!jr.ok)return json({error:'Kapı iş adımları okunamadı'},502);
 const jobs=(await jr.json()).jobs||[],verifyJob=jobs.find(x=>x.name==='verify');
 const name=b.job_id?'Verify syntax and build':'Green APK actual isolated build';
 if(!jobs.some(x=>x.name==='generate'&&x.conclusion==='success')||verifyJob?.conclusion!=='success'||!verifyJob.steps?.some(s=>s.name===name&&s.conclusion==='success'))return json({error:'Gerçek derleme henüz başarılı değil'},409);
 const ar=await gh(env,'/actions/runs/'+b.run_id+'/artifacts?per_page=100');if(!ar.ok)return json({error:'Kapı arşivi okunamadı'},502);
 const artifactName=b.job_id?'verified-game-build':'green2d-verified-build';
 const artifacts=((await ar.json()).artifacts||[]).filter(x=>x.name===artifactName&&x.size_in_bytes>0&&!x.expired&&id(String(x.id)));
 if(artifacts.length!==1)return json({error:'Tek doğrulanmış APK arşivi bulunamadı'},409);
 const artifactId=String(artifacts[0].id),p=b.proof;
 await env.DB.prepare('INSERT OR IGNORE INTO green_apk_gates(run_id,run_attempt,job_id,apk_sha256,apk_bytes,artifact_id,proof_json) VALUES(?,?,?,?,?,?,?)').bind(b.run_id,b.run_attempt,b.job_id,p.apk_sha256,p.apk_bytes,artifactId,JSON.stringify(p)).run();
 const saved=await readGreenGate(env,b.run_id,b.run_attempt,b.job_id);
 if(!saved||saved.apk_sha256!==p.apk_sha256||Number(saved.apk_bytes)!==p.apk_bytes||saved.artifact_id!==artifactId)return json({error:'D1 SHA-256 kaydı eşleşmedi'},409);
 return json({verified:true,apk_sha256:saved.apk_sha256,artifact_id:saved.artifact_id});
}
