// Acceptance APKs are isolated verified builds, not user job records.
import {readGreenGate,validateGreenProof} from './green-gate.mjs';
import {ARTIFACT_CAP,streamVerifiedArtifact} from './artifact-delivery.mjs';
const REPO='PataraKutere/GAME-DEV-AGENT',RUN_BASE='https://github.com/'+REPO+'/actions/runs/';
const NEON={run:'51589728319',attempt:1,sha:'51e8f1efe249f5ec1e92f2fb6f052cedd9d9c85e',artifact:'17768779260',title:'NEON ÇEKİRDEK'};
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
async function proof(env,gh,entry){
 const gate=await readGreenGate(env,entry.run,entry.attempt,null);
 let proof;try{proof=JSON.parse(gate?.proof_json||'null');}catch{}
 if(!gate||gate.job_id!==null||gate.artifact_id!==entry.artifact||!hash(gate.apk_sha256)||!validateGreenProof({run_id:entry.run,run_attempt:entry.attempt,job_id:null,workflow:'green2d-acceptance.yml',proof})||proof.apk_sha256!==gate.apk_sha256||proof.apk_bytes!==Number(gate.apk_bytes))return null;
 const rr=await gh(env,'/actions/runs/'+entry.run);if(!rr.ok)throw Error('Run unavailable');
 const r=await rr.json();
 if(String(r.id)!==entry.run||Number(r.run_attempt)!==entry.attempt||r.head_sha!==entry.sha||r.status!=='completed'||r.conclusion!=='success'||r.repository?.full_name!==REPO||r.path!=='.github/workflows/green2d-acceptance.yml'||r.event!=='push')return null;
 const jr=await gh(env,'/actions/runs/'+entry.run+'/jobs?per_page=50');if(!jr.ok)throw Error('Jobs unavailable');
 const jobs=(await jr.json()).jobs||[];
 const good=(name,step)=>jobs.some(j=>j.name===name&&j.conclusion==='success'&&(!step||j.steps?.some(s=>s.name===step&&s.conclusion==='success')));
 if(!good('generate')||!good('verify','Green APK actual isolated build')||!good('gate','Independently hash actual APK'))return null;
 const ar=await gh(env,'/actions/artifacts/'+entry.artifact);if(ar.status===404||ar.status===410)return null;if(!ar.ok)throw Error('Artifact unavailable');
 const a=await ar.json();
 if(String(a.id)!==entry.artifact||a.name!=='green2d-verified-build'||a.expired!==false||!a.expires_at||!(Date.parse(a.expires_at)>Date.now())||String(a.workflow_run?.id)!==entry.run||a.workflow_run?.head_sha!==entry.sha||!Number.isSafeInteger(a.size_in_bytes)||a.size_in_bytes<4||a.size_in_bytes>ARTIFACT_CAP||!/^sha256:[a-f0-9]{64}$/.test(a.digest||''))return null;
 return {run_id:entry.run,title:entry.title,scope:'isolated_acceptance',status:'verified',run_url:RUN_BASE+entry.run,artifact_url:RUN_BASE+entry.run+'/artifacts/'+entry.artifact,apk_sha256:gate.apk_sha256,apk_bytes:Number(gate.apk_bytes),archive_sha256:a.digest.slice(7),archive_bytes:a.size_in_bytes,verified_at:typeof gate.verified_at==='string'&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(gate.verified_at)?gate.verified_at.replace(' ','T')+'Z':null};
}
export async function listAcceptanceApks(env,gh,json){
 try{const entry=await proof(env,gh,NEON);return json({acceptances:entry?[entry]:[]});}catch{return json({error:'Doğrulanmış kabul APK durumu okunamadı'},502);}
}
export async function downloadAcceptanceApk(env,gh,json,run){
 if(run!==NEON.run)return json({error:'Kabul APK kimliği bulunamadı'},404);
 try{
  const entry=await proof(env,gh,NEON);if(!entry)return json({error:'Doğrulanmış kabul arşivi bulunamadı veya süresi doldu'},409);
  const zip=await streamVerifiedArtifact(env,NEON.artifact,entry.archive_bytes);if(!zip.ok)return zip;
  const headers=new Headers(zip.headers);headers.set('X-GDA-Artifact-Sha256',entry.archive_sha256);headers.set('X-GDA-APK-Sha256',entry.apk_sha256);headers.set('X-GDA-APK-Bytes',String(entry.apk_bytes));
  return new Response(zip.body,{status:zip.status,headers});
 }catch{return json({error:'Kabul APK arşivi alınamadı'},502);}
}
