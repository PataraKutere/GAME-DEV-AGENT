// Acceptance APKs are isolated verified builds, not user job records.
import {readGreenGate,validateGreenProof} from './green-gate.mjs';
import {ARTIFACT_CAP,streamVerifiedArtifact} from './artifact-delivery.mjs';
const REPO='PataraKutere/GAME-DEV-AGENT',RUN_BASE='https://github.com/'+REPO+'/actions/runs/';
const NEON={run:'51589728319',attempt:1,sha:'51e8f1efe249f5ec1e92f2fb6f052cedd9d9c85e',artifact:'17768779260',title:'NEON ÇEKİRDEK'};
// User-requested recovery, independently verified and pinned to actual CI
// artifacts. Never represented as an autonomous job or a D1 green-gate row.
const KAYIS={run:"51676401929",attempt:1,sha:"bf00df05998e334ab08fbac6602ec53c383e2bb8",branch:"recovery/kayisdagi-drive",artifact:"17805665188",archive:"4cd675468c75e4fab272047f9b5a2a6deba16e3b40c497ce27092dec189da616",archiveBytes:27294933,verifiedArtifact:"17803858959",verifiedArchive:"6771f620df5b92960f331a19c1fa39a3ef817bb22b768a4b9124e5535f8c22aa",verifiedBytes:27278556,apk:"fe6360e7753261c78fdbd7821918d050b1c1451b0ec9e5e9106e4b5ddb2aa878",apkBytes:27482263,title:"KAYIŞDAĞI DRIVE · Kurtarma",verifiedAt:"2026-12-24T22:15:11Z"};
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
async function recoveryProof(env,gh){
 const e=KAYIS;
 const rr=await gh(env,'/actions/runs/'+e.run);if(!rr.ok)throw Error('Recovery run unavailable');
 const r=await rr.json();
 if(String(r.id)!==e.run||Number(r.run_attempt)!==e.attempt||r.head_sha!==e.sha||r.head_branch!==e.branch||r.status!=='completed'||r.conclusion!=='success'||r.repository?.full_name!==REPO||r.path!=='.github/workflows/kayisdagi-recovery.yml'||r.event!=='push')return null;
 const jr=await gh(env,'/actions/runs/'+e.run+'/jobs?per_page=50');if(!jr.ok)throw Error('Recovery jobs unavailable');
 const jobs=(await jr.json()).jobs||[];
 const good=(name,step)=>jobs.some(j=>j.name===name&&j.conclusion==='success'&&j.steps?.some(s=>s.name===step&&s.conclusion==='success'));
 if(!good('build','Observe complete actual vehicle tours and boundary collision')||!good('build','Isolated ARM64 export and signing')||!good('independently-verify','Check independent downloaded APK signature, hash, source and tours'))return null;
 async function pinned(id,name,digest,size){
  const reply=await gh(env,'/actions/artifacts/'+id);if(reply.status===404||reply.status===410)return null;if(!reply.ok)throw Error('Recovery artifact unavailable');
  const a=await reply.json();
  return String(a.id)===id&&a.name===name&&a.expired===false&&Date.parse(a.expires_at)>Date.now()&&String(a.workflow_run?.id)===e.run&&a.workflow_run?.head_sha===e.sha&&a.size_in_bytes===size&&a.digest==='sha256:'+digest?a:null;
 }
 if(!await pinned(e.artifact,'kayisdagi-recovery-candidate',e.archive,e.archiveBytes)||!await pinned(e.verifiedArtifact,'kayisdagi-drive-verified-apk',e.verifiedArchive,e.verifiedBytes))return null;
 return {run_id:e.run,title:e.title,scope:'isolated_acceptance',origin:'manual_recovery',d1_registered:false,status:'verified',run_url:RUN_BASE+e.run,artifact_url:RUN_BASE+e.run+'/artifacts/'+e.artifact,apk_sha256:e.apk,apk_bytes:e.apkBytes,archive_sha256:e.archive,archive_bytes:e.archiveBytes,verified_at:e.verifiedAt};
}
export async function listAcceptanceApks(env,gh,json){
 const results=await Promise.allSettled([proof(env,gh,NEON),recoveryProof(env,gh)]);
 if(results.every(r=>r.status==='rejected'))return json({error:'Doğrulanmış kabul APK durumu okunamadı'},502);
 return json({acceptances:results.filter(r=>r.status==='fulfilled'&&r.value).map(r=>r.value)});
}
export async function downloadAcceptanceApk(env,gh,json,run){
 if(run!==NEON.run&&run!==KAYIS.run)return json({error:'Kabul APK kimliği bulunamadı'},404);
 try{
  const entry=run===NEON.run?await proof(env,gh,NEON):await recoveryProof(env,gh);
  if(!entry)return json({error:'Doğrulanmış kabul arşivi bulunamadı veya süresi doldu'},409);
  const artifact=run===NEON.run?NEON.artifact:KAYIS.artifact;
  const zip=await streamVerifiedArtifact(env,artifact,entry.archive_bytes);if(!zip.ok)return zip;
  const headers=new Headers(zip.headers);headers.set('X-GDA-Artifact-Sha256',entry.archive_sha256);headers.set('X-GDA-APK-Sha256',entry.apk_sha256);headers.set('X-GDA-APK-Bytes',String(entry.apk_bytes));
  return new Response(zip.body,{status:zip.status,headers});
 }catch{return json({error:'Kabul APK arşivi alınamadı'},502);}
}
