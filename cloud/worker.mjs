import {profileOf,profileVersion,TEMPLATE_3D,TEMPLATE_CREATOR_3D,proofMatchesJob,proofMatchesWorkflow} from './template-profile.mjs';
import {handleVerifiedReport} from './verified-report.mjs';
import {reconcileQualityMetrics,getQualityMetrics} from './quality-metrics.mjs';
import {schemaReady,SCHEMA_ERROR,routeMayWrite} from './schema-guard.mjs';
import {jobGateProof,decorateGateJobs} from './job-apk-integrity.mjs';
import {prepareErrorContext,pruneExpiredErrorMemory,lookupErrorFingerprint,reconcileErrorMemory,storeErrorMemory,validateErrorReceipt} from './error-memory.mjs';
import {listAcceptanceApks,downloadAcceptanceApk} from './acceptance-apks.mjs';
import {autoPreference,markWaitingQuota,processAutoResume,processAutoFailedGeneration,creatorRecoveryEligible,creatorPlannerCheckpoint,progressResumePolicy,quotaKind} from './auto-resume.mjs';
import {validateGameplaySummary,storeGameplaySummary} from './gameplay-summary.mjs';
import {hasPanelSession,startPanelSession,getPanelSession,endPanelSession} from './panel-session.mjs';
import {saveProviderReadiness,getProviderReadiness,requestProviderReadiness} from './provider-readiness.mjs';
import {handleArtifactProbe} from './artifact-probe.mjs';
import {handleOidcDiagnostic} from './runner-diagnostics.mjs';
import {panel} from './panel.mjs';
import {handleGreenGate,readGreenGate,reconcileGreenGate} from './green-gate.mjs';
import {ARTIFACT_CAP,streamVerifiedArtifact} from './artifact-delivery.mjs';
import {githubToken,githubConfigured,requestBindings,isOidcEnabled,verifyRunnerOidc,verifyRunnerAttemptOidc,verifyE2eOidc,verifyAiE2eOidc} from './github-auth.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-GDA-Response':'1'}});
const E2E_ID='51523132-2930-4000-8000-000000000005';
const E2E_SOURCE='51523132293';
const AI_E2E_ID='51541173-2920-4000-8000-000000000006';
const AI_E2E_SOURCE='51541173292';
const AI_E2E_IDEA='Improve existing Crystal Run HUD: during play show Crystals: <collected>/8 | Time: <seconds>, on all 8 collected show YOU WIN | Score: 8/8, on timeout before 8 show TIME UP | Score: <n>/8. Modify only src/main.gd; preserve all other gameplay.';
const reservedDiagnostic=id=>typeof id==='string'&&[E2E_ID,AI_E2E_ID].includes(id.toLowerCase());
const rebuildDiagnostic={id:E2E_ID,source:E2E_SOURCE,sourceJob:E2E_ID,mode:'rebuild',idea:'One-shot verified rebuild acceptance',flag:'RUNNER_E2E_ENABLED',verify:verifyE2eOidc};
const aiDiagnostic={id:AI_E2E_ID,source:AI_E2E_SOURCE,sourceJob:E2E_ID,mode:'continue',idea:AI_E2E_IDEA,flag:'RUNNER_AI_E2E_ENABLED',verify:verifyAiE2eOidc};
const engines=new Set(['canvas','three','godot']);
const repo='PataraKutere/GAME-DEV-AGENT';
const apiRoot='https://api.github.com/repos/'+repo;
const runBase='https://github.com/'+repo+'/actions/runs/';
const apkBase='https://github.com/'+repo+'/releases/download/';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const runId=/^\d{1,20}$/;
const projectId=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const branchPattern=/^[A-Za-z0-9][A-Za-z0-9_.\/-]{0,120}$/;
const terminal=new Set(['verified','failed','cancelled','waiting_quota','partial_blocked']);
const stages={queued:0,dispatching:0,dispatched:1,running:2,static_pass:3,verified:4,failed:4,cancelled:4,waiting_quota:4,partial_blocked:4};
const ghHeaders=token=>({Authorization:'Bearer '+token,'User-Agent':'GameDevAgent','Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'});
const gh=async(env,path,options={})=>fetch(apiRoot+path,{...options,headers:ghHeaders(await githubToken(env)),redirect:'manual',signal:AbortSignal.timeout(15000)});
const decodeRun=url=>typeof url==='string'&&url.startsWith(runBase)&&runId.test(url.slice(runBase.length))?url.slice(runBase.length):null;
const validSource=(repository,branch)=>typeof repository==='string'&&/^PataraKutere\/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(repository)&&repository!==repo&&typeof branch==='string'&&branchPattern.test(branch)&&!branch.includes('..')&&!branch.includes('//')&&!branch.endsWith('/')&&!branch.endsWith('.')&&!branch.endsWith('.lock');
async function dispatch(env,id,inputs){
 if(!await schemaReady(env))return json(SCHEMA_ERROR,503);
 try{
  // Inherit the exact source profile for every continuation; never convert a 2D
  // checkpoint into a 3D one or mix their error scopes.
  if(inputs.resume_run){
   const child=await env.DB.prepare('SELECT parent_job_id FROM jobs WHERE id=?').bind(id).first();
   if(child?.parent_job_id){const parent=await env.DB.prepare('SELECT dispatch_inputs_json,error_template_version FROM jobs WHERE id=?').bind(child.parent_job_id).first();const inherited=profileOf(parent);if(inherited!=='green2d')inputs={...inputs,template_profile:inherited,template_version:profileVersion(parent)};}
  }
  if(inputs.template_profile==='3d_starter'&&!inputs.template_version)inputs={...inputs,template_version:TEMPLATE_3D};
  if(inputs.template_profile==='creator3d')inputs={...inputs,template_version:TEMPLATE_CREATOR_3D};
  // Preserve exact non-secret submitted mission/context before handing it to GitHub.
  const snapshot=Object.fromEntries(Object.entries(inputs).filter(([key])=>['idea','engine','repository','branch','resume_run','resume_mode','publish_apk','push_branch','require_verified_source','template_profile','template_version'].includes(key)));
  const claim=await env.DB.prepare("UPDATE jobs SET dispatch_inputs_json=CASE WHEN ?=1 THEN json_set(COALESCE(dispatch_inputs_json,?), '$.template_profile',?,'$.template_version',?) ELSE COALESCE(dispatch_inputs_json,?) END,green_gate_required=CASE WHEN engine='godot' AND diagnostic=0 THEN 1 ELSE green_gate_required END,dispatch_phase='sending',status='dispatching' WHERE id=? AND status IN ('queued','dispatching') AND cancel_requested_at IS NULL AND (dispatch_phase IS NULL OR dispatch_phase='ready')").bind(['3d_starter','creator3d'].includes(inputs.template_profile)?1:0,JSON.stringify(snapshot),inputs.template_profile||null,inputs.template_version||null,JSON.stringify(snapshot),id).run();
  if(!claim.meta.changes)return json({id,dispatched:false,error:'Görev iptal edildi veya gönderim daha önce talep edildi'},409);
  const known=await prepareErrorContext(env,id);
  const r=await gh(env,'/actions/workflows/develop.yml/dispatches',{method:'POST',body:JSON.stringify({ref:'main',inputs:{job_id:id,...inputs,...(known?.schema===2?{known_error_fingerprints:JSON.stringify(known)}:{})}})});
  if(r.ok){
   await env.DB.prepare("UPDATE jobs SET dispatch_phase='sent',status=CASE WHEN cancel_requested_at IS NULL AND status IN ('queued','dispatching') THEN 'dispatched' ELSE status END WHERE id=? AND dispatch_phase='sending'").bind(id).run();
   return json({id,dispatched:true},201);
  }
  await env.DB.prepare("UPDATE jobs SET detail=? WHERE id=? AND status IN ('queued','dispatching')").bind('GitHub HTTP '+r.status+' — '+(r.status===403?'Actions yazma iznini veya kota durumunu kontrol et.':'Bağlantıyı denetle.'),id).run();
 }catch{await env.DB.prepare("UPDATE jobs SET detail=? WHERE id=? AND status IN ('queued','dispatching')").bind('GitHub bağlantısı belirsiz; yeniden göndermeden önce çalışma durumunu eşitle.',id).run();}
 return json({id,dispatched:false,error:'Görev kaydedildi ancak GitHub başlatılması doğrulanamadı. Yeniden görev oluşturmadan önce eşitleyin.'},502);
}
const actionState=new Set(['queued','in_progress','completed','waiting','pending','requested']);
const conclusions=new Set(['success','failure','cancelled','skipped','timed_out','neutral','action_required','stale','startup_failure']);
const short=(value,max=140)=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,max):'';
const stageStatus=x=>conclusions.has(x?.conclusion)?x.conclusion:(actionState.has(x?.status)?x.status:'unknown');
function stageSnapshot(records){
 const steps=records.slice(0,12).map(j=>({name:short(j.name),status:stageStatus(j),steps:(Array.isArray(j.steps)?j.steps:[]).slice(0,30).map(step=>({name:short(step.name),status:stageStatus(step)}))}));
 const all=steps.flatMap(j=>j.steps.length?j.steps:[j]);
 const completed=all.filter(j=>conclusions.has(j.status)).length;
 const failed=steps.flatMap(j=>(j.steps.length?j.steps:[j]).filter(step=>['failure','timed_out','startup_failure','action_required'].includes(step.status)).map(step=>j.name+' / '+step.name));
 return {steps,total:all.length,completed,failed:failed.slice(0,10)};
}
// Read only the exact one-shot acceptance already requested for this existing project.
const acceptanceRun={id:'51582383510',sha:'2e5ed73e88b162364d114160d4bf93ad44d370d6',path:'.github/workflows/one-shot-lost-station-acceptance.yml'};
async function latestAcceptance(env){
 if(!githubConfigured(env))return json({error:'GitHub bağlantısı yok'},503);
 try{
  const id=acceptanceRun.id,r=await gh(env,'/actions/runs/'+id);
  if(!r.ok)return json({error:'Üretim testi durumu okunamadı'},502);
  const run=await r.json();
  if(String(run.id)!==id||run.head_sha!==acceptanceRun.sha||run.path!==acceptanceRun.path||run.event!=='push'||run.repository?.full_name!==repo)return json({error:'Üretim testi kimliği doğrulanamadı'},409);
  const jr=await gh(env,'/actions/runs/'+id+'/jobs?per_page=50');
  if(!jr.ok)return json({error:'Üretim testi aşamaları okunamadı'},502);
  const records=(await jr.json()).jobs;
  if(!Array.isArray(records))return json({error:'Geçersiz üretim aşamaları'},502);
  const gen=records.filter(j=>j.name==='generate'),ver=records.filter(j=>j.name==='verify');
  let status=run.status==='completed'?'failed':run.status==='queued'?'queued':'running',artifact=null;
  if(run.status==='completed'&&run.conclusion==='cancelled')status='cancelled';
  if(run.status!=='completed'&&gen.length===1&&gen[0].conclusion==='success')status='static_pass';
  if(run.status==='completed'&&run.conclusion==='success'&&gen.length===1&&gen[0].conclusion==='success'&&ver.length===1&&ver[0].conclusion==='success'&&ver[0].steps?.some(x=>x.name==='Real isolated Godot import, runtime verification and signed Android APK export'&&x.conclusion==='success')){
   const ar=await gh(env,'/actions/runs/'+id+'/artifacts?per_page=100');
   if(ar.ok){const matches=((await ar.json()).artifacts||[]).filter(x=>x.name==='existing-lost-station-verification'&&!x.expired&&x.size_in_bytes>0&&runId.test(String(x.id)));if(matches.length===1){status='verified';artifact=runBase+id+'/artifacts/'+matches[0].id;}}
  }
  return json({title:'LOST STATION',status,run_url:runBase+id,artifact_url:artifact,progress_json:JSON.stringify(stageSnapshot(records)),checked_at:new Date().toISOString(),scope:'isolated_acceptance'});
 }catch{return json({error:'Üretim testi bağlantısı geçici olarak okunamadı'},502);}
}
async function latestGreenAcceptance(env,threeD=false){
 const workflow=threeD?'green3d-acceptance.yml':'green2d-acceptance.yml',title=threeD?'3D STARTER':'NEON ÇEKİRDEK';
 if(!githubConfigured(env))return json({error:'GitHub bağlantısı yok'},503);
 try{
  const reply=await gh(env,'/actions/workflows/'+workflow+'/runs?event=push&per_page=1');
  if(!reply.ok)return json({error:'Yeşil APK testi okunamadı'},502);
  const run=(await reply.json()).workflow_runs?.[0];
  if(!run)return json({title,status:'queued',scope:'isolated_acceptance',checked_at:new Date().toISOString()});
  const id=String(run.id);
  if(!runId.test(id)||run.repository?.full_name!==repo||run.path!=='.github/workflows/'+workflow||run.event!=='push')return json({error:'Test kimliği uyuşmuyor'},409);
  const jr=await gh(env,'/actions/runs/'+id+'/jobs?per_page=50');
  if(!jr.ok)return json({error:'Test adımları okunamadı'},502);
  const records=(await jr.json()).jobs||[];
  const receipt=await readGreenGate(env,id,Number(run.run_attempt),null)||await reconcileGreenGate(env,gh,run,records,null,{acceptanceWorkflow:workflow});
  const verified=run.status==='completed'&&run.conclusion==='success'&&receipt&&proofMatchesWorkflow(JSON.parse(receipt.proof_json||'null'),workflow)&&records.some(j=>j.name==='gate'&&j.conclusion==='success');
  const status=verified?'verified':run.status==='completed'?'partial_blocked':run.status==='queued'?'queued':'running';
  return json({title,status,run_url:runBase+id,artifact_url:verified?runBase+id+'/artifacts/'+receipt.artifact_id:null,apk_sha256:verified?receipt.apk_sha256:null,progress_json:JSON.stringify(stageSnapshot(records)),scope:'isolated_acceptance',checked_at:new Date().toISOString()});
 }catch{return json({error:'Yeşil APK testi okunamadı'},502);}
}
async function recordEvent(env,id,status,detail,progress){
 const body=JSON.stringify({status,detail,progress});
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body))),x=>x.toString(16).padStart(2,'0')).join('');
 await env.DB.batch([
  env.DB.prepare('INSERT OR IGNORE INTO job_events(job_id,event_key,status,detail,progress_json) SELECT ?,?,?,?,? FROM jobs WHERE id=? AND status=?').bind(id,digest,status,detail,JSON.stringify(progress),id,status),
  env.DB.prepare('DELETE FROM job_events WHERE job_id=? AND event_key NOT IN (SELECT event_key FROM job_events WHERE job_id=? ORDER BY created_at DESC,rowid DESC LIMIT 30)').bind(id,id)
 ]);
}
async function syncFailure(env,row,message,status=502){
 await recordEvent(env,row.id,row.status,message,null);
 return json({error:message},status);
}
async function cancelJob(env,id){
 const row=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
 if(!row||row.diagnostic)return json({error:'Görev bulunamadı'},404);
 if(row.cancel_requested_at!=null&&row.status!=='cancel_requested')return json({id,status:row.status,existing:true});
 if(row.status==='cancel_requested')return json({id,status:row.status,existing:true},202);
 if(!['queued','dispatching','dispatched','running','static_pass','waiting_quota'].includes(row.status))return json({error:'Görev zaten sonuçlandı'},409);
 if(row.status==='waiting_quota'&&row.recovered_by)return json({error:'Devam eden yeni görevi iptal edin',id:row.recovered_by},409);
 const now=Date.now();
 // Only a freshly inserted not-yet-claimed dispatch or an already deferred local
 // job can be cancelled without GitHub. Legacy NULL dispatch phase is ambiguous.
 const result=await env.DB.prepare("UPDATE jobs SET cancel_requested_at=?,status=CASE WHEN (dispatch_phase='ready' AND run_url IS NULL AND status='queued') OR (status='waiting_quota' AND recovered_by IS NULL) THEN 'cancelled' ELSE 'cancel_requested' END,detail=CASE WHEN (dispatch_phase='ready' AND run_url IS NULL AND status='queued') OR (status='waiting_quota' AND recovered_by IS NULL) THEN 'Görev yerel olarak iptal edildi; yeni çalışma başlatılmayacak.' ELSE 'İptal talebi kaydedildi; GitHub sonucu bekleniyor.' END,synced_at=NULL WHERE id=? AND diagnostic=0 AND cancel_requested_at IS NULL AND status IN ('queued','dispatching','dispatched','running','static_pass','waiting_quota') AND (status<>'waiting_quota' OR recovered_by IS NULL)").bind(now,id).run();
 const current=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
 if(!result.meta.changes)return current?.cancel_requested_at!=null?json({id,status:current.status,existing:true},current.status==='cancel_requested'?202:200):json({error:'Görev durumu değişti; yenileyin'},409);
 // Prevent any separately queued, previously user-authorized deferred resume.
 await env.DB.prepare("UPDATE job_resume_requests SET state='blocked',detail='Kullanıcı görevi iptal etti' WHERE job_id=? AND state IN ('pending','claimed')").bind(id).run();
 await recordEvent(env,id,current.status,current.detail,null);
 if(current.status==='cancelled')return json({id,status:'cancelled'});
 if(!githubConfigured(env))return json({id,status:'cancel_requested',detail:'GitHub bağlantısı yok; istek saklandı'},202);
 // Bounded reconciliation claims one normal sync lease; the next cron may complete it.
 try{await syncJob(env,id);}catch{}
 const after=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
 return json({id,status:after.status},after.status==='cancel_requested'?202:200);
}
// Runner preflight, read-only: independently verify precise workflow identity.
async function runnerErrorFingerprint(request,env){
 const raw=request.headers.get('Authorization')||'',oidc=raw.startsWith('OIDC ')&&isOidcEnabled(env);
 if(!oidc&&!await authorized(request,env.RUNNER_TOKEN))return json({error:'Yetkisiz'},401);
 let b;try{const body=await request.text();if(body.length>400)return json({error:'İstek çok uzun'},413);b=JSON.parse(body);}catch{return json({error:'Geçersiz istek'},400);}
 if(!b||Object.keys(b).length!==3||typeof b.job_id!=='string'||!uuid.test(b.job_id)||typeof b.run_id!=='string'||!runId.test(b.run_id)||typeof b.fingerprint!=='string'||!(/^[a-f0-9]{64}$/).test(b.fingerprint))return json({error:'Geçersiz görev veya parmak izi'},400);
 if(oidc&&!await verifyRunnerOidc(raw.slice(5),b.run_id))return json({error:'OIDC geçersiz'},401);
 if(!githubConfigured(env))return json({error:'GitHub bağlantısı yok'},503);
 const row=await env.DB.prepare('SELECT id,engine,run_url,diagnostic,error_template_version,error_scope FROM jobs WHERE id=?').bind(b.job_id).first();
 if(!row||row.diagnostic)return json({error:'Görev bulunamadı'},404);
 if(row.run_url&&decodeRun(row.run_url)!==b.run_id)return json({error:'Çalışma kimliği eşleşmedi'},409);
 const proof=await gh(env,'/actions/runs/'+b.run_id);if(!proof.ok)return json({error:'Çalışma doğrulanamadı'},502);
 const run=await proof.json();if(String(run.id)!==b.run_id)return json({error:'Çalışma kimliği eşleşmedi'},409);
 const result=await lookupErrorFingerprint(env,row,run,b.fingerprint);
 return result?json(result):json({error:'Çalışma kimliği eşleşmedi'},409);
}
async function runnerCancelIntent(request,env){
 const raw=request.headers.get('Authorization')||'';
 const oidc=raw.startsWith('OIDC ')&&isOidcEnabled(env);
 if(!oidc&&!await authorized(request,env.RUNNER_TOKEN))return json({error:'Yetkisiz'},401);
 let b;try{const body=await request.text();if(body.length>300)return json({error:'İstek çok uzun'},413);b=JSON.parse(body);}catch{return json({error:'Geçersiz istek'},400);}
 if(!b||Object.keys(b).length!==2||typeof b.job_id!=='string'||!uuid.test(b.job_id)||typeof b.run_id!=='string'||!runId.test(b.run_id))return json({error:'Geçersiz görev veya çalışma kimliği'},400);
 if(oidc&&!await verifyRunnerOidc(raw.slice(5),b.run_id))return json({error:'OIDC kimliği geçersiz'},401);
 if(!githubConfigured(env))return json({error:'GitHub bağlantısı yok'},503);
 const row=await env.DB.prepare('SELECT id,run_url,status,cancel_requested_at,diagnostic FROM jobs WHERE id=?').bind(b.job_id).first();
 if(!row)return json({error:'Görev bulunamadı'},404);
 if(row.diagnostic&&!oidc)return json({error:'Denetim yalnız OIDC kabul eder'},401);
 if(row.run_url&&decodeRun(row.run_url)!==b.run_id)return json({error:'Çalışma kimliği eşleşmedi'},409);
 const proof=await gh(env,'/actions/runs/'+b.run_id);
 if(!proof.ok)return json({error:'Çalışma doğrulanamadı'},502);
 const run=await proof.json();
 if(String(run.id)!==b.run_id||run.event!=='workflow_dispatch'||run.display_title!=='GDA | '+b.job_id||run.path!=='.github/workflows/develop.yml'||run.repository?.full_name!==repo)return json({error:'Çalışma kimliği eşleşmedi'},409);
 // Re-read after network proof to avoid returning a stale false during cancellation.
 const fresh=await env.DB.prepare('SELECT run_url,status,cancel_requested_at FROM jobs WHERE id=?').bind(b.job_id).first();
 if(!fresh||fresh.run_url&&decodeRun(fresh.run_url)!==b.run_id)return json({error:'Görev kimliği değişti'},409);
 return json({cancel_requested:fresh.cancel_requested_at!=null||fresh.status==='cancelled'});
}
const CANCEL_ARCHIVE='İptal doğrulanamadı (arşiv)';
const oldUnlinkedCancellation=(row,now)=>{
 const created=Date.parse(String(row.created||'').replace(' ','T')+'Z');
 return row.status==='cancel_requested'&&row.run_url===null&&Number.isFinite(created)&&created<=now-7200000;
};
const exactCancellationRun=(run,row)=>runId.test(String(run?.id))&&run.event==='workflow_dispatch'&&run.display_title==='GDA | '+row.id&&run.path==='.github/workflows/develop.yml'&&run.repository?.full_name===repo;
// An old row without a dispatch claim or run identifier is not proof of any
// GitHub outcome. Search its original bounded creation/cancel window as well
// as the recent history; do not infer cancellation from an absent match.
async function historicalCancellationRuns(env,row,now,recent){
 const created=Date.parse(String(row.created||'').replace(' ','T')+'Z'),cancelledAt=Number(row.cancel_requested_at);
 const bound=Number.isSafeInteger(cancelledAt)&&cancelledAt>=created?cancelledAt:created;
 const from=new Date(created-300000).toISOString(),to=new Date(Math.min(now,created+48*3600000,bound+300000)).toISOString();
 const path='/actions/workflows/develop.yml/runs?event=workflow_dispatch&per_page=100&created='+encodeURIComponent(from+'..'+to);
 const r=await gh(env,path);
 if(!r.ok)return {matches:[],complete:false};
 const result=await r.json(),historical=result.workflow_runs;
 if(!Array.isArray(historical))return {matches:[],complete:false};
 const combined=new Map();
 for(const run of [...recent,...historical])if(run?.display_title==='GDA | '+row.id)combined.set(String(run.id),run);
 // GitHub page limits/uncertain listings cannot establish uniqueness.
 return {matches:[...combined.values()],complete:Number.isSafeInteger(result.total_count)&&result.total_count<=historical.length&&historical.length<=100};
}
async function archiveUnresolvedCancellation(env,row,reason){
 const detail=CANCEL_ARCHIVE+' · '+reason+' · GitHub sonucu kesinleşmedi. Yeni çalışma gönderilmedi. Elle eşitleme veya kesin çalışma kimliğiyle bağlama açık.';
 const changed=await env.DB.prepare("UPDATE jobs SET detail=? WHERE id=? AND run_url IS NULL AND status='cancel_requested' AND diagnostic=0 AND (detail IS NULL OR detail<>?)").bind(detail,row.id,detail).run();
 if(changed.meta.changes)await recordEvent(env,row.id,'cancel_requested',detail,null);
 const updated=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(row.id).first();
 return json({job:(await decorateGateJobs(env,[updated]))[0],found:false,ambiguous:true,cancellation_unresolved:true});
}
async function reconcileCancellation(env,row,run,rid){
 const id=row.id;
 if(!exactCancellationRun(run,row)||String(run.id)!==rid)return syncFailure(env,row,'İptal için kesin GitHub çalışma kimliği gerekli',409);
 if(run.status==='completed'&&run.conclusion==='cancelled'){
  const detail='GitHub çalışma iptali doğrulandı.';
  await env.DB.prepare("UPDATE jobs SET status='cancelled',detail=? WHERE id=? AND status='cancel_requested' AND run_url=?").bind(detail,id,runBase+rid).run();
  await recordEvent(env,id,'cancelled',detail,null);
  return json({job:(await decorateGateJobs(env,[await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first()]))[0],found:true});
 }
 if(run.status==='completed')return null; // completed before cancellation: use actual build evidence below
 const now=Date.now();
 const lease=await env.DB.prepare("UPDATE jobs SET cancel_sent_at=? WHERE id=? AND status='cancel_requested' AND run_url=? AND (cancel_sent_at IS NULL OR cancel_sent_at<=?)").bind(now,id,runBase+rid,now-120000).run();
 if(!lease.meta.changes)return json({job:(await decorateGateJobs(env,[await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first()]))[0],found:true,throttled:true});
 let detail='İptal talebi saklandı; GitHub yanıtı belirsiz. Sonuç doğrulanmadan iptal kabul edilmez.';
 try{const response=await gh(env,'/actions/runs/'+rid+'/cancel',{method:'POST'});detail=response.status===202?'GitHub iptal talebini kabul etti; çalışma sonlanması bekleniyor.':'GitHub iptal HTTP '+response.status+'; gerçek çalışma sonucu bekleniyor.';}catch{}
 await env.DB.prepare("UPDATE jobs SET detail=? WHERE id=? AND status='cancel_requested' AND run_url=?").bind(detail,id,runBase+rid).run();
 await recordEvent(env,id,'cancel_requested',detail,null);
 return json({job:(await decorateGateJobs(env,[await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first()]))[0],found:true});
}
async function syncJob(env,id,candidateId=null){
 const row=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
 if(!row)return json({error:'Görev bulunamadı'},404);
 if(row.status==='cancelled')return json({job:(await decorateGateJobs(env,[row]))[0],found:!!row.run_url});
 // A durable ready claim proves this specific dispatch never began; the
 // cancellation intent also prevents any future claim. NULL is never proof.
 if(row.status==='cancel_requested'&&row.cancel_requested_at!=null&&row.dispatch_phase==='ready'&&row.run_url===null&&row.cancel_sent_at===null&&!row.diagnostic){
  const detail='Görev yerel olarak iptal edildi; GitHub gönderim talebi hiç alınmamış.';
  const result=await env.DB.prepare("UPDATE jobs SET status='cancelled',detail=? WHERE id=? AND status='cancel_requested' AND cancel_requested_at IS NOT NULL AND dispatch_phase='ready' AND run_url IS NULL AND cancel_sent_at IS NULL AND diagnostic=0").bind(detail,id).run();
  if(result.meta.changes){await recordEvent(env,id,'cancelled',detail,null);return json({job:(await decorateGateJobs(env,[await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first()]))[0],found:false});}
  return json({error:'Görev durumu değişti; yenileyin'},409);
 }
 if(!githubConfigured(env))return syncFailure(env,row,'GitHub bağlantısı yok',503);
 if(candidateId!==null&&(!runId.test(candidateId)||row.run_url&&decodeRun(row.run_url)!==candidateId))return json({error:'Göreve farklı veya geçersiz çalışma bağlanamaz'},409);
 const now=Date.now();
 // Claim a persistent 30-second lease to bound GitHub traffic across devices.
 const lease=await env.DB.prepare('UPDATE jobs SET synced_at=? WHERE id=? AND (synced_at IS NULL OR synced_at<=?)').bind(now,id,now-30000).run();
 if(!lease.meta.changes)return json({job:(await decorateGateJobs(env,[row]))[0],throttled:true});
 try{
 let run;
 const existing=decodeRun(row.run_url);
 if(existing||candidateId){const r=await gh(env,'/actions/runs/'+(existing||candidateId));if(!r.ok)return syncFailure(env,row,'GitHub HTTP '+r.status+' (çalışma sorgusu)');run=await r.json();}
 else {
  const r=await gh(env,'/actions/workflows/develop.yml/runs?event=workflow_dispatch&per_page=50');if(!r.ok)return syncFailure(env,row,'GitHub HTTP '+r.status+' (çalışma listesi)');
  const runs=(await r.json()).workflow_runs||[];
  let matches=runs.filter(x=>x.display_title==='GDA | '+id);
  if(oldUnlinkedCancellation(row,now)){
   const historical=await historicalCancellationRuns(env,row,now,runs);
   matches=historical.matches;
   if(!historical.complete||matches.length!==1)return archiveUnresolvedCancellation(env,row,!historical.complete?'Tarihsel çalışma listesi tam doğrulanamadı':matches.length>1?'Birden fazla kesin başlık bulundu':'Kesin görev kimliği bulunamadı');
   // A canonical exact title alone is not enough: independently fetch the
   // individual run and match its path, repository, event and numeric ID.
   if(!exactCancellationRun(matches[0],row))return archiveUnresolvedCancellation(env,row,'Çalışma kimliği doğrulanamadı');
   const verified=await gh(env,'/actions/runs/'+matches[0].id);
   if(!verified.ok)return archiveUnresolvedCancellation(env,row,'Çalışma ayrıntısı doğrulanamadı');
   const exact=await verified.json();
   if(!exactCancellationRun(exact,row)||String(exact.id)!==String(matches[0].id))return archiveUnresolvedCancellation(env,row,'Çalışma kimliği doğrulanamadı');
   matches=[exact];
  }
  if(matches.length!==1){
   const note=matches.length>1?'GitHub çalışma eşleşmesi birden fazla; güvenli eşitleme bekliyor.':'GitHub çalışma kimliği henüz kesin eşleşmedi; otomatik yeniden gönderilmedi.';
   const detail=(row.detail&&!row.detail.includes(note)?row.detail+' · '+note:row.detail||note).slice(-1000);
   const changed=await env.DB.prepare('UPDATE jobs SET detail=? WHERE id=? AND run_url IS NULL AND status=?').bind(detail,id,row.status).run();
   if(changed.meta.changes)await recordEvent(env,id,row.status,detail,null);
   const updated=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
   return json({job:(await decorateGateJobs(env,[updated]))[0],found:false,ambiguous:matches.length>1});
  }
  run=matches[0];
 }
 const rid=String(run.id);
 // Unlinked tasks require canonical exact title and ID. Already-bound old reports
 // may retain historical non-canonical titles, but never overwrite another job.
 const expected=existing||candidateId;
 const canonical=run.display_title==='GDA | '+id;
 if(row.status==='cancel_requested'&&!exactCancellationRun(run,row))return json({error:'İptal için kesin GitHub çalışma kimliği gerekli'},409);
 const legacy=existing===rid&&!String(run.display_title||'').startsWith('GDA | ');
 if(!runId.test(rid)||expected&&expected!==rid||run.event!=='workflow_dispatch'||(!canonical&&!legacy)||run.path&&run.path!=='.github/workflows/develop.yml'||run.repository?.full_name&&run.repository.full_name!==repo)return json({error:'Çalışma kimliği eşleşmedi; yalnızca kesin GitHub kanıtı kabul edilir'},409);
 if(!existing){
  const linked=await env.DB.prepare('UPDATE jobs SET run_url=? WHERE id=? AND run_url IS NULL AND NOT EXISTS (SELECT 1 FROM jobs AS other WHERE other.run_url=? AND other.id<>?)').bind(runBase+rid,id,runBase+rid,id).run();
  if(!linked.meta.changes)return json({error:'Çalışma farklı bir göreve bağlı veya görev zaten değişti'},409);
 }
 const latest=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
 if(latest?.status==='cancelled')return json({job:(await decorateGateJobs(env,[latest]))[0],found:true});
 const cancelling=latest?.status==='cancel_requested';
 if(cancelling){const result=await reconcileCancellation(env,latest,run,rid);if(result)return result;}
 // Only fixed-repository canonical links are exposed.
 let state=run.status==='completed'?(run.conclusion==='cancelled'?'cancelled':'failed'):run.status==='in_progress'?'running':'dispatched';
 let detail='GitHub: '+run.status+(run.conclusion?' / '+run.conclusion:'');
 let apk=null,artifact=null,diagnostics=null,progress=null,records=[],apkHash=null,stop=null;
 const jobs=await gh(env,'/actions/runs/'+rid+'/jobs?per_page=50');
 if(!jobs.ok&&run.status==='completed')return syncFailure(env,row,'GitHub HTTP '+jobs.status+' (doğrulama adımları okunamadı)');
 if(jobs.ok){
  records=(await jobs.json()).jobs||[];
  progress=stageSnapshot(records);
  detail=records.slice(0,12).map(j=>j.name+': '+(j.conclusion||j.status)).join(' · ').slice(0,1000)||detail;
  const generate=records.find(j=>j.name==='generate'),verify=records.find(j=>j.name==='verify'),releaseJob=records.find(j=>j.name==='release');
  if(run.status==='completed'){
   // The report step can fail independently of the generated artifact. Only actual
   // successful generation + verification establish a verified build.
   if(generate?.conclusion==='success'&&verify?.conclusion==='success'){
    state='verified';
    if(releaseJob&&releaseJob.conclusion!=='success'&&releaseJob.conclusion!=='skipped')detail=('Yapı doğrulandı; herkese açık yayın tamamlanmadı · '+detail).slice(0,1000);
   }else if(generate?.conclusion==='cancelled'||verify?.conclusion==='cancelled'||run.conclusion==='cancelled')state='cancelled';
   else if([generate,verify].some(j=>j?.conclusion==='failure'&&Array.isArray(j.steps)&&j.steps.some(step=>step.name==='Record quota deferred'&&step.conclusion==='success'))||(row.quota_report_run===rid&&(generate?.conclusion==='failure'||verify?.conclusion==='failure'))){
    state='waiting_quota';
    detail=('Ücretsiz AI kotası bekleniyor; otomatik yeniden başlatılmadı · '+detail).slice(0,1000);
   }else {state=row.green_gate_required?'partial_blocked':'failed';stop=generate?.conclusion==='failure'?'generate':verify?.conclusion==='failure'?'verify':null;}
  }else if(state==='running'&&generate?.conclusion==='success')state='static_pass';
  if(run.status==='completed'){
    const ar=await gh(env,'/actions/runs/'+rid+'/artifacts?per_page=100');
    if(ar.ok){const matches=(await ar.json()).artifacts||[];const find=name=>matches.find(a=>a.name===name&&!a.expired&&a.size_in_bytes>0&&runId.test(String(a.id)));const log=find('build-diagnostics');if(log)diagnostics=runBase+rid+'/artifacts/'+log.id;const match=state==='verified'&&row.engine==='godot'&&find('verified-game-build');if(match)artifact=runBase+rid+'/artifacts/'+match.id;}
   }
  if(row.engine==='godot'&&state==='verified'){
   const release=records.find(j=>j.name==='release'&&j.conclusion==='success');
   const attempt=String(run.run_attempt);
   if(release&&runId.test(attempt)){
    const response=await gh(env,'/releases/tags/game-'+rid+'-'+attempt);
    if(response.ok){const data=await response.json();for(const name of ['game-arm64-release.apk','game-arm64-debug.apk']){const candidate=apkBase+'game-'+rid+'-'+attempt+'/'+name;if((data.assets||[]).some(a=>a.name===name&&a.browser_download_url===candidate&&a.state==='uploaded'&&a.size>0)){apk=candidate;break;}}}
   }
  }
 }
 if(row.engine==='godot'&&row.green_gate_required&&state==='verified'){
  const gate=await readGreenGate(env,rid,Number(run.run_attempt),row.id)||await reconcileGreenGate(env,gh,run,records,row.id);
  if(!gate||!proofMatchesJob(JSON.parse(gate.proof_json||'null'),row)||!artifact||!artifact.endsWith('/artifacts/'+gate.artifact_id)){state='partial_blocked';stop='green_gate';apk=null;artifact=null;detail='Yeşil APK kapısı doğrulanmadı: D1 SHA-256 veya arşiv eşleşmesi yok.';}
  else apkHash=/^[a-f0-9]{64}$/.test(gate.apk_sha256)?gate.apk_sha256:null;
  // A re-signed public release has different bytes; only the matched private artifact is offered.
  apk=null;
 }
 if(cancelling&&state==='waiting_quota'){state='cancelled';detail='GitHub çalışma kota nedeniyle durdu; kullanıcı devam isteğini iptal etti.';}
 await env.DB.prepare('UPDATE jobs SET status=?,detail=?,run_url=?,apk_url=?,artifact_url=?,diagnostics_url=?,progress_json=?,apk_sha256=CASE WHEN ?=\'verified\' THEN ? WHEN ?=\'partial_blocked\' THEN NULL ELSE apk_sha256 END,stopped_step=CASE WHEN ?=\'verified\' THEN NULL WHEN ?=\'partial_blocked\' THEN COALESCE(stopped_step,?) ELSE stopped_step END,repeated_error=CASE WHEN ?=\'verified\' THEN NULL ELSE repeated_error END WHERE id=? AND (run_url IS NULL OR run_url=?) AND (status NOT IN (\'verified\',\'failed\',\'cancelled\',\'waiting_quota\',\'partial_blocked\') OR ? IN (\'verified\',\'failed\',\'cancelled\',\'waiting_quota\',\'partial_blocked\')) AND NOT (status=\'waiting_quota\' AND quota_report_run IS NOT NULL AND ?=\'failed\') AND status<>\'cancelled\' AND (status<>\'cancel_requested\' OR ?=1) AND NOT (status=\'verified\' AND green_gate_required=1 AND ?=\'partial_blocked\' AND ?=\'green_gate\' AND EXISTS(SELECT 1 FROM green_apk_gates g WHERE g.job_id=jobs.id AND g.run_id=? AND g.run_attempt=? AND g.apk_sha256=jobs.apk_sha256 AND jobs.artifact_url=?||g.artifact_id))').bind(state,cancelling?('İptal talebinden önce GitHub çalışması sonuçlandı · '+detail).slice(0,1000):detail,runBase+rid,apk,artifact,diagnostics,progress?JSON.stringify(progress):null,state,apkHash,state,state,state,stop,state,id,runBase+rid,state,state,cancelling&&run.status==='completed'?1:0,state,stop,rid,Number(run.run_attempt)||0,runBase+rid+'/artifacts/').run();
 let updated=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
 if(updated?.status==='partial_blocked'&&updated.run_url===runBase+rid){
  await reconcileErrorMemory(env,gh,run,records,updated).catch(()=>false);
 }
 updated=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
 if(updated?.error_scope&&['verified','partial_blocked'].includes(updated.status)&&run.status==='completed'&&records.some(j=>j.name==='report'&&j.steps?.some(x=>x.name==='Upload quality metrics receipt'&&x.conclusion==='success'))){await reconcileQualityMetrics(env,gh,run,records,updated).catch(()=>false);}
 if(updated?.status==='waiting_quota')await markWaitingQuota(env,id,'unknown');
 if(updated?.status===state&&(row.status!==state||row.detail!==updated.detail||row.progress_json!==JSON.stringify(progress)))await recordEvent(env,id,state,updated.detail,progress);
 return json({job:(await decorateGateJobs(env,[updated]))[0],found:true});
 }catch{return syncFailure(env,row,'GitHub eşitleme bağlantısı başarısız. Durum korunuyor.');}
}

async function syncPending(env){
 if(!githubConfigured(env))return {checked:0,failed:0,matched:0,unmatched:0};
 const cutoff=Date.now()-60000;
 // Ignore indefinitely old queued or completed artifact-less tasks. No dispatch or AI spend.
 const r=await env.DB.prepare("SELECT id FROM jobs WHERE ((status='cancel_requested' AND (run_url IS NOT NULL OR COALESCE(detail,'') NOT LIKE 'İptal doğrulanamadı (arşiv)%')) OR ((status IN ('queued','dispatching','dispatched','running','static_pass') OR (status='verified' AND engine='godot' AND artifact_url IS NULL AND apk_url IS NULL) OR (status='partial_blocked' AND green_gate_required=1 AND (detail LIKE 'Yeşil APK kapısı doğrulanmadı:%' OR (first_error_fingerprint IS NULL AND (progress_json LIKE '%Record first build error receipt%' OR progress_json LIKE '%Record first generation error receipt%' OR progress_json LIKE '%Record first gate error receipt%'))))) AND created>=datetime('now','-3 days'))) AND (synced_at IS NULL OR synced_at<=CASE WHEN status='cancel_requested' AND run_url IS NULL AND created<datetime('now','-2 hours') THEN ? ELSE ? END) ORDER BY COALESCE(synced_at,0),created LIMIT 2").bind(Date.now()-3600000,cutoff).all();
 let checked=0,failed=0,matched=0,unmatched=0;for(const row of r.results){checked++;try{const result=await syncJob(env,row.id);if(!result.ok){failed++;continue;}const body=await result.json();if(body.found===true)matched++;else if(body.found===false)unmatched++;}catch{failed++;}}
 return {checked,failed,matched,unmatched};
}
// Final callbacks can arrive just before GitHub marks the report job completed.
 // Reconcile at most one recent measured terminal job, never dispatch a new run.
async function syncQualityPending(env){
 if(!githubConfigured(env))return;
 const row=await env.DB.prepare("SELECT id FROM jobs WHERE diagnostic=0 AND engine='godot' AND green_gate_required=1 AND error_scope IS NOT NULL AND status IN ('verified','partial_blocked') AND cancel_requested_at IS NULL AND COALESCE(resume_mode,'')!='rebuild' AND run_url IS NOT NULL AND created>=datetime('now','-3 days') AND (synced_at IS NULL OR synced_at<?) AND NOT EXISTS(SELECT 1 FROM job_quality_metrics m WHERE m.job_id=jobs.id) ORDER BY COALESCE(synced_at,0),created LIMIT 1").bind(Date.now()-1800000).first();
 if(row)await syncJob(env,row.id);
}
async function sourceFromJob(env,row,requireVerified=false,strictIdentity=false){
 const rid=decodeRun(row?.run_url);
 if(!rid)return {error:'Göreve bağlı kaynak çalışma yok.',status:409};
 const proof=await gh(env,'/actions/runs/'+rid);
 if(!proof.ok)return {error:'GitHub HTTP '+proof.status+' (kaynak doğrulama)',status:502};
 const run=await proof.json();
 if(String(run.id)!==rid||run.event!=='workflow_dispatch'||run.status!=='completed'||String(run.display_title||'').startsWith('GDA | ')&&run.display_title!=='GDA | '+row.id||run.path&&run.path!=='.github/workflows/develop.yml'||run.repository?.full_name&&run.repository.full_name!==repo)return {error:'Kaynak çalışma kimliği veya tamamlanma durumu doğrulanamadı.',status:409};
 if(strictIdentity&&(run.display_title!=='GDA | '+row.id||run.path!=='.github/workflows/develop.yml'||run.repository?.full_name!==repo))return {error:'Proje kaynağı kesin eşleştirilemedi',status:409};
 if(requireVerified){
  const check=await gh(env,'/actions/runs/'+rid+'/jobs?per_page=50');
  if(!check.ok)return {error:'GitHub HTTP '+check.status+' (kaynak testleri)',status:502};
  const jobs=(await check.json()).jobs||[];
  if(!jobs.some(j=>j.name==='generate'&&j.conclusion==='success')||!jobs.some(j=>j.name==='verify'&&j.conclusion==='success'))return {error:'Kaynak üretim ve doğrulama adımları başarılı değil.',status:409};
 }
 const r=await gh(env,'/actions/runs/'+rid+'/artifacts?per_page=100');
 if(!r.ok)return {error:'GitHub HTTP '+r.status+' (kaynak arşivi)',status:502};
 const available=(await r.json()).artifacts||[];
 const exact=available.filter(a=>a.name===(requireVerified?'verified-game-build':'generated-source')&&a.expired===false&&Number.isSafeInteger(a.size_in_bytes)&&a.size_in_bytes>0&&(!a.expires_at||Date.parse(a.expires_at)>Date.now())&&(!a.workflow_run||String(a.workflow_run.id)===rid));
 if(exact.length!==1)return {error:'Eksiksiz kaynak arşivi bulunamadı veya süresi doldu. Mevcut veriler korunuyor.',status:409};
 return {rid,available,repaired:available.some(a=>a.name==='repair-checkpoint'&&!a.expired&&a.size_in_bytes>0)};
}
// Only follow known project lineage. A repository/branch change must never
// silently select an older unrelated verified artifact.
async function projectLineageMatches(env,row,project){
 const visited=new Set();
 for(let depth=0;depth<12&&row;depth++){
  if(row.project_id!==project.id||row.diagnostic||visited.has(row.id))return false;
  visited.add(row.id);
  let snapshot;try{snapshot=JSON.parse(row.dispatch_inputs_json||'null');}catch{}
  if(snapshot?.project_repository||snapshot?.repository){
   return (snapshot.project_repository||snapshot.repository)===project.repository&&(snapshot.project_branch||snapshot.branch)===project.branch;
  }
  if(!row.parent_job_id)return false;
  row=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(row.parent_job_id).first();
 }
 return false;
}
function projectContext(idea,project,previous){
 let context=idea;
 const append=text=>{if(text&&context.length<7900)context+=text.slice(0,7900-context.length);};
 if(project.memory)append('\n\nKayıtlı proje notları:\n'+project.memory);
 if(previous)append('\n\nÖnceki doğrulanmış derleme (tam oyun kabulü değil): '+String(previous.idea||'').replace(/\s+/g,' ').slice(0,500)+'. Kaynak çalışma: '+decodeRun(previous.run_url)+'. Mevcut özellikleri koru; yeni talimata odaklan.');
 return context;
}
async function jobFingerprint(b){
 const body=JSON.stringify({idea:b.idea.trim(),engine:b.engine,project_id:b.project_id||null,publish_apk:b.publish_apk===true,use_repository_base:b.use_repository_base===true,...(['3d_starter','creator3d'].includes(b.template_profile)?{template_profile:b.template_profile}:{}),...(b.auto_resume===true?{auto_resume:true}:{})});
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body))),x=>x.toString(16).padStart(2,'0')).join('');
}
function sameCreatedJob(row,fingerprint){
 let snapshot;try{snapshot=JSON.parse(row.dispatch_inputs_json||'null');}catch{}
 return snapshot?.request_fingerprint===fingerprint?json({id:row.id,existing:true,status:row.status,dispatched:!['queued','dispatching','cancel_requested','cancelled'].includes(row.status)}):json({error:'İstek kimliği başka bir görevde kullanılmış'},409);
}
async function continueJob(env,row,b){
 if(!b||typeof b.request_id!=='string'||!uuid.test(b.request_id)||typeof b.idea!=='string'||b.idea.trim().length<10||b.idea.length>4000||(b.publish_apk!==undefined&&typeof b.publish_apk!=='boolean')||(b.auto_resume!==undefined&&typeof b.auto_resume!=='boolean'))return json({error:'Geçerli talimat (10–4000 karakter) ve istek kimliği gerekiyor'},400);
 if(!row||row.diagnostic||row.status!=='verified')return json({error:'Sadece doğrulanmış bir yapıdan yeni geliştirme başlatılabilir'},409);
 const idea=b.idea.trim(),id=b.request_id,publish=b.publish_apk===true&&row.engine==='godot'?'true':'false';
 if(reservedDiagnostic(id))return json({error:'Ayrılmış görev kimliği'},400);
 const replay=previous=>{
  if(previous.parent_job_id!==row.id||previous.resume_mode!=='continue'||previous.idea!==idea)return json({error:'İstek kimliği başka bir işlemde kullanılmış'},409);
  let snapshot;try{snapshot=JSON.parse(previous.dispatch_inputs_json||'null');}catch{}
  if(snapshot?.publish_apk!==undefined&&snapshot.publish_apk!==publish||((snapshot?.auto_resume===true)!==(b.auto_resume===true)))return json({error:'Aynı devam isteğinin yayın veya otomatik devam tercihi değiştirilemez'},409);
  return json({id,existing:true,status:previous.status,dispatched:!['queued','dispatching','cancel_requested','cancelled'].includes(previous.status)});
 };
 const previous=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
 if(previous)return replay(previous);
 const source=await sourceFromJob(env,row,true);
 if(source.error)return json({error:source.error},source.status);
 let context=idea;
 if(row.project_id){const project=await env.DB.prepare('SELECT * FROM projects WHERE id=?').bind(row.project_id).first();if(project?.memory)context+='\n\nKayıtlı proje notları:\n'+project.memory;}
 const inputs={idea:context,engine:row.engine,resume_run:source.rid,resume_mode:'continue',require_verified_source:'true',publish_apk:publish};
 // A project or the same selected standalone source may have only one active
 // continuation. Prevent double branches even when two devices submit at once.
 const active="status IN ('queued','dispatching','dispatched','running','static_pass','cancel_requested')";
 const claim=await env.DB.prepare("INSERT OR IGNORE INTO jobs(id,idea,engine,project_id,resume_run,parent_job_id,resume_mode,dispatch_inputs_json,dispatch_phase,auto_resume_budget,auto_resume_until) SELECT ?,?,?,?,?,?,'continue',?,'ready',?,? WHERE EXISTS(SELECT 1 FROM jobs WHERE id=? AND status='verified' AND run_url=?) AND NOT EXISTS(SELECT 1 FROM jobs WHERE diagnostic=0 AND "+active+" AND ((? IS NOT NULL AND project_id=?) OR parent_job_id=?))").bind(id,idea,row.engine,row.project_id||null,source.rid,row.id,JSON.stringify({...inputs,auto_resume:b.auto_resume===true}),...autoPreference(b.auto_resume),row.id,row.run_url,row.project_id||null,row.project_id||null,row.id).run();
 if(!claim.meta.changes){const prior=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();return prior?replay(prior):json({error:'Bu kaynak veya proje için aktif bir geliştirme var; önceki görev tamamlanmadan yeni işlem başlatılmadı'},409);}
 return dispatch(env,id,inputs);
}

async function rebuildVerifiedJob(env,row,b){
 if(!b||Object.keys(b).length!==1||typeof b.request_id!=='string'||!uuid.test(b.request_id)||reservedDiagnostic(b.request_id))return json({error:'Geçerli istek kimliği gerekli'},400);
 if(!row||row.diagnostic||row.status!=='verified'||row.engine!=='godot')return json({error:'Yalnız doğrulanmış Android oyunu yeniden paketlenebilir'},409);
 const id=b.request_id;
 if(row.recovered_by){
  const prior=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(row.recovered_by).first();
  if(prior?.parent_job_id===row.id&&prior.resume_mode==='rebuild')return json({id:prior.id,existing:true,dispatched:!['queued','dispatching'].includes(prior.status)});
  return json({error:'Kaynak için mevcut devam isteği var'},409);
 }
 if(await env.DB.prepare('SELECT id FROM jobs WHERE id=?').bind(id).first())return json({error:'İstek kimliği başka görevde kullanılmış'},409);
 const source=await sourceFromJob(env,row,true);
 if(source.error)return json({error:source.error},source.status);
 const verified=source.available.filter(x=>x.name==='verified-game-build'&&x.expired===false&&Number.isSafeInteger(x.size_in_bytes)&&x.size_in_bytes>0&&(!x.expires_at||Date.parse(x.expires_at)>Date.now())&&(!x.workflow_run||String(x.workflow_run.id)===source.rid));
 if(verified.length!==1)return json({error:'Tam doğrulanmış kaynak arşivi bulunamadı; eski kaynak yerine yeni oyun üretilmedi'},409);
 const inputs={idea:row.idea,engine:'godot',resume_run:source.rid,resume_mode:'rebuild',require_verified_source:'true',publish_apk:'false',push_branch:'false'};
 const [claim]=await env.DB.batch([
  env.DB.prepare("UPDATE jobs SET recovered_by=? WHERE id=? AND status='verified' AND recovered_by IS NULL AND NOT EXISTS (SELECT 1 FROM jobs WHERE id=?)").bind(id,row.id,id),
  env.DB.prepare("INSERT OR IGNORE INTO jobs(id,idea,engine,project_id,resume_run,parent_job_id,resume_mode,dispatch_inputs_json,dispatch_phase) SELECT ?,idea,engine,project_id,?,id,'rebuild',?,'ready' FROM jobs WHERE id=? AND recovered_by=?").bind(id,source.rid,JSON.stringify(inputs),row.id,id)
 ]);
 if(!claim.meta.changes){const updated=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(row.id).first();return updated?.recovered_by?json({id:updated.recovered_by,existing:true},200):json({error:'Görev durumu değişti'},409);}
 const child=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
 if(child?.parent_job_id!==row.id||child.resume_mode!=='rebuild')return json({error:'Yeniden paketleme isteği doğrulanamadı'},409);
 return dispatch(env,id,inputs);
}
async function resumeQuotaJob(env,row,b,automatic=false){
 if(!b||Object.keys(b).length!==1||typeof b.request_id!=='string'||!uuid.test(b.request_id)||reservedDiagnostic(b.request_id))return json({error:'Geçerli istek kimliği gerekli'},400);
 if(!row||row.diagnostic||row.status!=='waiting_quota'||row.cancel_requested_at!=null)return json({error:'Yalnız ücretsiz kota bekleyen görev devam ettirilebilir'},409);
 if(automatic&&/lost\s+station/i.test(row.idea||''))return json({error:'LOST STATION donduruldu'},409);
 if(automatic&&(row.auto_resume_budget<1||row.auto_resume_until<=Date.now()))return json({error:'Otomatik devam süresi veya hakkı doldu'},409);
 const id=b.request_id;
 if(row.recovered_by){
  const prior=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(row.recovered_by).first();
  if(prior?.parent_job_id===row.id&&prior.resume_mode==='resume_tasks'&&row.recovered_by===id)return json({id,existing:true,dispatched:!['queued','dispatching'].includes(prior.status)});
  return json({error:'Bu görev için devam isteği zaten kaydedildi',id:row.recovered_by},409);
 }
 if(await env.DB.prepare('SELECT id FROM jobs WHERE id=?').bind(id).first())return json({error:'İstek kimliği başka bir görevde kullanılmış'},409);
 const rid=decodeRun(row.run_url);
 if(!rid)return json({error:'Göreve bağlı çalışma yok'},409);
 const proof=await gh(env,'/actions/runs/'+rid);
 if(!proof.ok)return json({error:'Kaynak çalışma doğrulaması başarısız'},502);
 const run=await proof.json();
 if(String(run.id)!==rid||run.display_title!=='GDA | '+row.id||run.event!=='workflow_dispatch'||run.status!=='completed'||run.path!=='.github/workflows/develop.yml'||run.repository?.full_name!==repo)return json({error:'Kota kaynağının kimliği kesin doğrulanamadı'},409);
 const check=await gh(env,'/actions/runs/'+rid+'/jobs?per_page=50');
 if(!check.ok)return json({error:'Kaynak aşamaları okunamadı'},502);
 const records=(await check.json()).jobs||[];
 const deferred=records.filter(j=>['generate','verify'].includes(j.name)&&j.conclusion==='failure'&&(j.steps||[]).some(step=>step.name==='Record quota deferred'&&step.conclusion==='success'));
 if(!deferred.length&&!(row.quota_report_run===rid&&records.some(j=>['generate','verify'].includes(j.name)&&j.conclusion==='failure')))return json({error:'Ücretsiz kota bekleme kanıtı bulunamadı'},409);
 const artifacts=await gh(env,'/actions/runs/'+rid+'/artifacts?per_page=100');
 if(!artifacts.ok)return json({error:'Kaynak arşivleri okunamadı'},502);
 const entries=(await artifacts.json()).artifacts||[];
 const available=name=>entries.filter(a=>a.name===name&&a.expired===false&&Number.isSafeInteger(a.size_in_bytes)&&a.size_in_bytes>0&&(!a.expires_at||Date.parse(a.expires_at)>Date.now())&&(!a.workflow_run||String(a.workflow_run.id)===rid)).length===1;
 const verifyDeferred=deferred.some(j=>j.name==='verify')||(!deferred.length&&records.some(j=>j.name==='verify'&&j.conclusion==='failure'));
 if(!available(verifyDeferred?'quota-checkpoint':'generated-source'))return json({error:'Kaldığı yerden devam etmek için gereken kaynak arşivi yok veya süresi doldu'},409);
 let snapshot;try{snapshot=JSON.parse(row.dispatch_inputs_json||'null');}catch{}
 // A previous project context must not be silently reconstructed from mutable notes.
 if(!snapshot||snapshot.engine!==row.engine||typeof snapshot.idea!=='string'||!snapshot.idea.trim()||snapshot.idea.length>8000)return json({error:'Özgün görev talimatı kaydı eksik; güvenli devam başlatılmadı'},409);
 const inputs={idea:snapshot.idea,engine:row.engine,resume_run:rid,resume_mode:'resume_tasks',publish_apk:'false',push_branch:'false'};
 // Renew a bounded no-progress budget only from a digest-verified Creator3D
 // quota checkpoint and an authenticated previous cumulative progress record.
 // Unknown evidence is conservative, never permission for more retries.
 let policy={budget:Math.max(0,Number(row.auto_resume_budget)-(automatic?1:0)),until:row.auto_resume_until,progress:false};
 if(automatic&&!verifyDeferred&&row.quota_reason==='local_cpu_budget'&&snapshot.template_profile==='creator3d'&&snapshot.template_version===TEMPLATE_CREATOR_3D&&run.run_attempt===1&&records.some(j=>j.name==='generate'&&j.steps?.some(s=>s.name==='Verify cumulative model patch scope'&&s.conclusion==='success'))){
  const receipt=await creatorCheckpointProof(env,run,entries.find(a=>a.name==='generated-source'),snapshot,'quota');
  if(receipt.ok){
   const parent=row.parent_job_id?await env.DB.prepare('SELECT id,recovered_by,agent_progress_json FROM jobs WHERE id=?').bind(row.parent_job_id).first():null;
   policy=progressResumePolicy(row,parent,receipt.completed);
  }
 }

 const [claim]=await env.DB.batch([
  env.DB.prepare("UPDATE jobs SET recovered_by=?,auto_resume_detail=CASE WHEN ?=1 THEN 'Saklanan kaynaktan otomatik devam başlatılıyor.' ELSE auto_resume_detail END WHERE id=? AND status='waiting_quota' AND recovered_by IS NULL AND diagnostic=0 AND cancel_requested_at IS NULL AND NOT EXISTS(SELECT 1 FROM jobs AS other WHERE other.id=?) AND (?=0 OR (auto_resume_budget>0 AND auto_resume_until>? AND NOT EXISTS(SELECT 1 FROM jobs j WHERE j.diagnostic=0 AND j.status IN ('queued','dispatching','dispatched','running','static_pass','cancel_requested') AND j.dispatch_phase IN ('ready','sending','sent') AND j.created>=datetime('now','-7 hours'))))").bind(id,automatic?1:0,row.id,id,automatic?1:0,Date.now()),
  env.DB.prepare("INSERT OR IGNORE INTO jobs(id,idea,engine,project_id,resume_run,parent_job_id,resume_mode,dispatch_inputs_json,dispatch_phase,auto_resume_budget,auto_resume_until) SELECT ?,idea,engine,project_id,?,id,'resume_tasks',?,'ready',?,? FROM jobs WHERE id=? AND recovered_by=?").bind(id,rid,JSON.stringify(inputs),policy.budget,policy.until,row.id,id)
 ]);
 if(!claim.meta.changes){
  const prior=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
  if(prior?.parent_job_id===row.id&&prior.resume_mode==='resume_tasks')return json({id,existing:true,dispatched:!['queued','dispatching'].includes(prior.status)});
  if(automatic&&await env.DB.prepare("SELECT id FROM jobs WHERE diagnostic=0 AND status IN ('queued','dispatching','dispatched','running','static_pass','cancel_requested') AND dispatch_phase IN ('ready','sending','sent') AND created>=datetime('now','-7 hours') LIMIT 1").first())return json({error:'Aktif kullanıcı görevi var',busy:true},409);
  return json({error:'Devam isteği zaten kaydedildi'},409);
 }
 return dispatch(env,id,inputs);
}
// Explicit recovery of a real failed Godot build. Preserve original mission, exact
// lineage and private delivery; never silently start a new game or publish.
async function repairFailedJob(env,row,b){
 if(!b||Object.keys(b).length!==1||typeof b.request_id!=='string'||!uuid.test(b.request_id)||reservedDiagnostic(b.request_id))return json({error:'Geçerli istek kimliği gerekli'},400);
 if(!row||row.diagnostic||row.engine!=='godot'||row.status!=='failed'||row.cancel_requested_at!=null)return json({error:'Yalnız başarısız Godot derlemesi AI ile onarılabilir'},409);
 const id=b.request_id;
 if(row.recovered_by){
  const prior=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(row.recovered_by).first();
  if(prior?.parent_job_id===row.id&&prior.resume_mode==='repair_failed'&&prior.id===id)return json({id,existing:true,dispatched:!['queued','dispatching'].includes(prior.status)});
  return json({error:'Bu görev için mevcut devam isteği var',id:row.recovered_by},409);
 }
 if(await env.DB.prepare('SELECT id FROM jobs WHERE id=?').bind(id).first())return json({error:'İstek kimliği başka görevde kullanılmış'},409);
 const rid=decodeRun(row.run_url);
 if(!rid)return json({error:'Göreve bağlı çalışma yok'},409);
 const proof=await gh(env,'/actions/runs/'+rid);
 if(!proof.ok)return json({error:'Kaynak çalışma doğrulaması başarısız'},502);
 const run=await proof.json();
 if(String(run.id)!==rid||run.display_title!=='GDA | '+row.id||run.event!=='workflow_dispatch'||run.status!=='completed'||run.conclusion!=='failure'||run.path!=='.github/workflows/develop.yml'||run.repository?.full_name!==repo)return json({error:'Başarısız kaynak çalışma kimliği doğrulanamadı'},409);
 const check=await gh(env,'/actions/runs/'+rid+'/jobs?per_page=50');
 if(!check.ok)return json({error:'Derleme aşamaları okunamadı'},502);
 const records=(await check.json()).jobs||[];
 if(!records.some(j=>j.name==='generate'&&j.conclusion==='success')||!records.some(j=>j.name==='verify'&&j.conclusion==='failure'&&(j.steps||[]).some(step=>step.name==='Verify syntax and build'&&step.conclusion==='failure')))return json({error:'Gerçek derleme hatası kanıtı yok; yeni oyun üretilmedi'},409);
 const artifacts=await gh(env,'/actions/runs/'+rid+'/artifacts?per_page=100');
 if(!artifacts.ok)return json({error:'Kaynak arşivleri okunamadı'},502);
 const entries=(await artifacts.json()).artifacts||[];
 const available=name=>entries.filter(a=>a.name===name&&a.expired===false&&Number.isSafeInteger(a.size_in_bytes)&&a.size_in_bytes>0&&(!a.expires_at||Date.parse(a.expires_at)>Date.now())&&(!a.workflow_run||String(a.workflow_run.id)===rid)).length===1;
 if(!['generated-source','repair-checkpoint','build-diagnostics'].every(available))return json({error:'Kesin kaynak, onarım veya derleme günlükleri eksik; görev başlatılmadı'},409);
 let snapshot;try{snapshot=JSON.parse(row.dispatch_inputs_json||'null');}catch{}
 if(!snapshot||snapshot.engine!==row.engine||typeof snapshot.idea!=='string'||!snapshot.idea.trim()||snapshot.idea.length>8000)return json({error:'Özgün görev talimatı kaydı eksik'},409);
 const inputs={idea:snapshot.idea,engine:row.engine,resume_run:rid,resume_mode:'repair_failed',publish_apk:'false',push_branch:'false'};
 const [claim]=await env.DB.batch([
  env.DB.prepare("UPDATE jobs SET recovered_by=? WHERE id=? AND status='failed' AND recovered_by IS NULL AND diagnostic=0 AND NOT EXISTS(SELECT 1 FROM jobs AS other WHERE other.id=?)").bind(id,row.id,id),
  env.DB.prepare("INSERT OR IGNORE INTO jobs(id,idea,engine,project_id,resume_run,parent_job_id,resume_mode,dispatch_inputs_json,dispatch_phase) SELECT ?,idea,engine,project_id,?,id,'repair_failed',?,'ready' FROM jobs WHERE id=? AND recovered_by=?").bind(id,rid,JSON.stringify(inputs),row.id,id)
 ]);
 if(!claim.meta.changes){const prior=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();return prior?.parent_job_id===row.id&&prior.resume_mode==='repair_failed'?json({id,existing:true,dispatched:!['queued','dispatching'].includes(prior.status)}):json({error:'Onarım isteği zaten kaydedildi'},409);}
 return dispatch(env,id,inputs);
}
const CREATOR_CHECKPOINT_CAP=2*1024*1024;
// Read only a small digest-verified source checkpoint before reserving compute.
// Full exact Git tree and scope checks run again in Python before model use.
async function creatorCheckpointProof(env,run,a,snapshot,mode="failed"){
 const fail=reason=>({ok:false,reason});
 if(!a||!runId.test(String(a.id))||!Number.isSafeInteger(a.size_in_bytes)||a.size_in_bytes<70||a.size_in_bytes>CREATOR_CHECKPOINT_CAP||!/^sha256:[a-f0-9]{64}$/.test(a.digest||'')||!a.expires_at||!(Date.parse(a.expires_at)>Date.now())||String(a.workflow_run?.id)!==String(run.id)||a.workflow_run?.head_sha!==run.head_sha)return fail('Arşiv kimliği, boyutu veya süresi geçersiz');
 const meta=await gh(env,'/actions/artifacts/'+a.id);if(!meta.ok)return {...fail('Arşiv bilgisi alınamadı'),temporary:true};
 const m=await meta.json();
 if(String(m.id)!==String(a.id)||m.name!=='generated-source'||m.expired!==false||m.size_in_bytes!==a.size_in_bytes||m.digest!==a.digest||String(m.workflow_run?.id)!==String(run.id)||m.workflow_run?.head_sha!==run.head_sha||!(Date.parse(m.expires_at)>Date.now()))return fail('Kesin arşiv ve çalışma eşleşmedi');
 const response=await streamVerifiedArtifact(env,String(a.id),a.size_in_bytes);if(!response.ok)return {...fail('Arşiv indirilemedi'),temporary:response.status!==410};
 const bytes=new Uint8Array(await response.arrayBuffer());
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(bytes.length!==a.size_in_bytes||'sha256:'+digest!==a.digest)return fail('Arşiv özeti eşleşmedi');
 try{
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true),utf8=new TextDecoder('utf-8',{fatal:true});
  let e=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-128);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){e=i;break;}
  if(e<0||u16(e+4)||u16(e+6)||u16(e+8)!==u16(e+10)||u16(e+10)>64||u32(e+16)+u32(e+12)!==e)throw Error('directory');
  let c=u32(e+16),total=0;const files=new Map();
  for(let i=0;i<u16(e+10);i++){
   if(c+46>e||u32(c)!==0x02014b50)throw Error('entry');
   const flags=u16(c+8),method=u16(c+10),size=u32(c+24),packed=u32(c+20),nl=u16(c+28),el=u16(c+30),cl=u16(c+32),off=u32(c+42);
   if(flags&1||![0,8].includes(method)||c+46+nl+el+cl>e||off+30>u32(e+16)||u32(off)!==0x04034b50)throw Error('entry bounds');
   const name=utf8.decode(bytes.subarray(c+46,c+46+nl)),ln=u16(off+26),le=u16(off+28),start=off+30+ln+le;
   if(!/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(name)||name.split('/').some(x=>x.startsWith('.'))||files.has(name)||u16(off+6)!==flags||u16(off+8)!==method||utf8.decode(bytes.subarray(off+30,off+30+ln))!==name||start+packed>u32(e+16))throw Error('local entry');
   total+=size;if(total>CREATOR_CHECKPOINT_CAP)throw Error('inflated archive size');
   files.set(name,{method,size,start,packed});c+=46+nl+el+cl;
  }
  if(c!==e)throw Error('directory size');
  for(const name of ['game/demirgame-profile.json','game/project.godot','game/main.tscn','game/export_presets.cfg','game/src/main.gd','scope-baseline.json','game-mission.json','game-report.pending.json'])if(!files.has(name))throw Error('missing checkpoint file');
  async function read(name){
   const f=files.get(name);if(!f||!f.size||f.size>128*1024)throw Error('receipt bound');
   let raw=bytes.subarray(f.start,f.start+f.packed);
   if(f.method===8){
    const reader=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),out=new Uint8Array(f.size);let n=0;
    try{while(true){const item=await reader.read();if(item.done)break;if(n+item.value.length>f.size)throw Error('inflated receipt');out.set(item.value,n);n+=item.value.length;}}finally{await reader.cancel().catch(()=>{});}
    if(n!==f.size)throw Error('receipt length');raw=out;
   }
   if(raw.length!==f.size)throw Error('receipt length');
   return JSON.parse(utf8.decode(raw));
  }
  const marker=await read('game/demirgame-profile.json'),mission=await read('game-mission.json'),pending=await read('game-report.pending.json'),scope=await read('scope-baseline.json');
  if(marker?.schema!==2||marker.profile!=='creator3d'||marker.template_version!==TEMPLATE_CREATOR_3D||scope?.schema!==1||scope.policy!=='creator3d'||!scope.files||mission?.schema!==1||mission.engine!=='godot'||mission.idea!==snapshot.idea||typeof mission.exact!=='string'||mission.exact.length>32000||mission.mode!=='generation'||pending?.schema!==2||pending.engine!=='godot'||pending.idea!==mission.exact||!(/^[a-f0-9]{40}$/).test(pending.tree||'')||!Array.isArray(pending.tasks))throw Error('mission/scope mismatch');
  if(mode==='quota'){
   const report=await read('game-report.json'),last=Array.isArray(report)?report.at(-1):null;
   if(!last||last.status!=='deferred'||last.quota_reason!=='local_cpu_budget'||!Array.isArray(pending.completed)||pending.completed.length>64||JSON.stringify(report.slice(0,-1))!==JSON.stringify(pending.completed))throw Error('quota receipt mismatch');
   if(last.stage==='planner'){
    if(pending.tasks.length||pending.batch?.needs_plan!==true||last.batch!==pending.batch.index+1)throw Error('quota planner mismatch');
   }else if(!pending.tasks.length||JSON.stringify(last.task)!==JSON.stringify(pending.tasks[0]))throw Error('quota task mismatch');
   const accepted=pending.completed.filter(r=>r?.status==='static_pass');
   if(accepted.some(r=>typeof r.commit!=='string'||!(/^[a-f0-9]{40}$/).test(r.commit))||new Set(accepted.map(r=>r.commit)).size!==accepted.length)throw Error('invalid completed receipts');
   return {ok:true,completed:accepted.length};
  }
  if(!files.has('game-report.json')){
   if(!creatorPlannerCheckpoint(pending,mission,null))throw Error('unproven planner checkpoint');
  }else {
   const report=await read('game-report.json');
   if(report?.at?.(-1)?.stage==='planner'){
    if(!creatorPlannerCheckpoint(pending,mission,report))throw Error('planner report mismatch');
   }else if(!Array.isArray(report)||report.at(-1)?.status!=='failed'||!pending.tasks.length||JSON.stringify(report.at(-1)?.task)!==JSON.stringify(pending.tasks[0]))throw Error('failed task mismatch');
  }
  return {ok:true};
 }catch{return fail('Arşivde özgün görev ve güvenli devam makbuzu yok');}
}
async function resumeFailedGeneration(env,row,b,automatic=false){
 if(!b||Object.keys(b).length!==1||typeof b.request_id!=='string'||!uuid.test(b.request_id)||reservedDiagnostic(b.request_id))return json({error:'Geçerli istek kimliği gerekli'},400);
 const creator=creatorRecoveryEligible(row?{...row,recovered_by:null}:null);
 if(!row||row.diagnostic||(!creator&&row.status!=='failed')||row.cancel_requested_at!=null||automatic&&(!creator||row.auto_resume_budget<1||row.auto_resume_until<=Date.now()))return json({error:'Yalnızca başarısız kod üretimi kaldığı yerden sürdürülebilir'},409);
 const id=b.request_id;
 if(row.recovered_by){
  const prior=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(row.recovered_by).first();
  if(prior?.parent_job_id===row.id&&prior.resume_mode==='resume_failed'&&prior.id===id)return json({id,existing:true,dispatched:!['queued','dispatching'].includes(prior.status)});
  return json({error:'Bu görev için mevcut devam isteği var',id:row.recovered_by},409);
 }
 if(await env.DB.prepare('SELECT id FROM jobs WHERE id=?').bind(id).first())return json({error:'İstek kimliği başka görevde kullanılmış'},409);
 const rid=decodeRun(row.run_url);
 if(!rid)return json({error:'Göreve bağlı çalışma yok'},409);
 const proof=await gh(env,'/actions/runs/'+rid);
 if(!proof.ok)return json({error:'Kaynak çalışma doğrulaması başarısız'},502);
 const run=await proof.json();
 if(String(run.id)!==rid||run.display_title!=='GDA | '+row.id||run.event!=='workflow_dispatch'||run.status!=='completed'||run.conclusion!=='failure'||run.path!=='.github/workflows/develop.yml'||run.repository?.full_name!==repo)return json({error:'Başarısız kaynak çalışma kimliği doğrulanamadı'},409);
 const check=await gh(env,'/actions/runs/'+rid+'/jobs?per_page=50');
 if(!check.ok)return json({error:'Derleme aşamaları okunamadı'},502);
 const records=(await check.json()).jobs||[];
 const generation=records.find(j=>j.name==='generate');
 if(!generation||generation.conclusion!=='failure'||!(generation.steps||[]).some(step=>step.name==='Generate scoped patches'&&step.conclusion==='failure')||
    records.some(j=>['generate','verify'].includes(j.name)&&(j.steps||[]).some(step=>step.name==='Record quota deferred'&&step.conclusion==='success'))||
    String(row.quota_report_run||'')===rid||records.some(j=>j.name==='verify'&&j.conclusion!=='skipped'))
    return json({error:'Kesin kod üretimi hatası bulunamadı (kota, iptal veya derleme hatası için farklı işlem gerekir)'},409);
 const artifacts=await gh(env,'/actions/runs/'+rid+'/artifacts?per_page=100');
 if(!artifacts.ok)return json({error:'Kaynak arşivleri okunamadı'},502);
 const entries=(await artifacts.json()).artifacts||[];
 const available=name=>entries.filter(a=>a.name===name&&a.expired===false&&Number.isSafeInteger(a.size_in_bytes)&&a.size_in_bytes>0&&(!a.expires_at||Date.parse(a.expires_at)>Date.now())&&(!a.workflow_run||String(a.workflow_run.id)===rid)).length===1;
 if(!available('generated-source'))return json({error:'Kalan kod adımlarının kaynak arşivi eksik veya süresi doldu'},409);
 let snapshot;try{snapshot=JSON.parse(row.dispatch_inputs_json||'null');}catch{}
 if(!snapshot||snapshot.engine!==row.engine||typeof snapshot.idea!=='string'||!snapshot.idea.trim()||snapshot.idea.length>8000)return json({error:'Özgün görev talimatı kaydı eksik'},409);
 if(creator){
  if(run.run_attempt!==1||!generation.steps?.some(s=>s.name==='Verify cumulative model patch scope'&&s.conclusion==='success')||records.filter(j=>j.name==='verify'&&j.conclusion==='skipped').length!==1||records.some(j=>j.name==='green-gate'&&j.conclusion!=='skipped'))return json({error:'Creator3D güvenli kaynak veya deneme yok'},409);
  // A present but not yet reconciled error receipt cannot be ignored. In
  // particular a repeated/scope/signature failure must not be restarted.
  if(entries.some(a=>a.name==='error-memory-receipt')&&row.first_error_fingerprint==null){
   await reconcileErrorMemory(env,gh,run,records,row).catch(()=>false);
   const proven=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(row.id).first();
   if(!proven?.first_error_fingerprint||!creatorRecoveryEligible(proven))return json({error:'Creator3D ilk hata kaydı doğrulanmadı veya tekrar/güvenlik engeli var'},409);
  }
  const candidate=entries.find(a=>a.name==='generated-source');
  const receipt=await creatorCheckpointProof(env,run,candidate,snapshot);
  if(!receipt.ok)return json({error:'Creator3D kaynak kanıtı: '+receipt.reason},receipt.temporary?502:409);
 }
 const inputs={idea:snapshot.idea,engine:row.engine,resume_run:rid,resume_mode:'resume_failed',publish_apk:'false',push_branch:'false',...(creator?{template_profile:'creator3d',template_version:TEMPLATE_CREATOR_3D}:{})};
 const activeSQL="SELECT 1 FROM jobs j WHERE j.diagnostic=0 AND j.status IN ('queued','dispatching','dispatched','running','static_pass','cancel_requested') AND j.dispatch_phase IN ('ready','sending','sent') AND j.created>=datetime('now','-7 hours')";
 const claimSQL=creator
  ?"UPDATE jobs SET recovered_by=?,auto_resume_budget=MAX(0,auto_resume_budget-?),auto_resume_detail=CASE WHEN ?=1 THEN 'Özgün Creator3D kaynak kodundan otomatik devam başlatıldı.' ELSE auto_resume_detail END WHERE id=? AND status='partial_blocked' AND stopped_step='generate' AND recovered_by IS NULL AND diagnostic=0 AND cancel_requested_at IS NULL AND quota_report_run IS NULL AND error_template_version=? AND error_scope=? AND COALESCE(repeated_error,0)=0 AND (error_kind IS NULL OR error_kind IN ('runtime','unknown','gdscript_parse','missing_resource','toolchain','network','timeout')) AND run_url=? AND NOT EXISTS(SELECT 1 FROM jobs AS other WHERE other.id=?) AND (?=0 OR (auto_resume_budget>0 AND auto_resume_until>? AND auto_resume_due_at=? AND NOT EXISTS("+activeSQL+")))"
  :"UPDATE jobs SET recovered_by=? WHERE id=? AND status='failed' AND recovered_by IS NULL AND diagnostic=0 AND cancel_requested_at IS NULL AND quota_report_run IS NULL AND NOT EXISTS(SELECT 1 FROM jobs AS other WHERE other.id=?)";
 const claimArgs=creator?[id,automatic?1:0,automatic?1:0,row.id,TEMPLATE_CREATOR_3D,row.error_scope,row.run_url,id,automatic?1:0,Date.now(),row.auto_resume_due_at]:[id,row.id,id];
 const [claim]=await env.DB.batch([
  env.DB.prepare(claimSQL).bind(...claimArgs),
  env.DB.prepare("INSERT OR IGNORE INTO jobs(id,idea,engine,project_id,resume_run,parent_job_id,resume_mode,dispatch_inputs_json,dispatch_phase,auto_resume_budget,auto_resume_until) SELECT ?,idea,engine,project_id,?,id,'resume_failed',?,'ready',auto_resume_budget,auto_resume_until FROM jobs WHERE id=? AND recovered_by=?").bind(id,rid,JSON.stringify(inputs),row.id,id)
 ]);
 if(!claim.meta.changes){
  const prior=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
  if(prior?.parent_job_id===row.id&&prior.resume_mode==='resume_failed')return json({id,existing:true,dispatched:!['queued','dispatching'].includes(prior.status)});
  if(automatic&&await env.DB.prepare(activeSQL+' LIMIT 1').first())return json({error:'Aktif kullanıcı görevi var',busy:true},409);
  return json({error:'Kalan kod adımları için istek zaten kaydedildi'},409);
 }
 return dispatch(env,id,inputs);
}
// One explicit, durable request per existing user job; never scan arbitrary quota jobs.
async function processResumeRequest(env){
 if(!githubConfigured(env)||(!env.RUNNER_TOKEN&&!isOidcEnabled(env)))return;
 const entry=await env.DB.prepare("SELECT job_id,request_id FROM job_resume_requests WHERE state='pending' ORDER BY created LIMIT 1").first();
 if(!entry)return;
 const claimed=await env.DB.prepare("UPDATE job_resume_requests SET state='claimed' WHERE job_id=? AND state='pending'").bind(entry.job_id).run();
 if(!claimed.meta.changes)return;
 try{
  const row=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(entry.job_id).first();
  const result=/lost\s+station/i.test(row?.idea||'')?json({error:'LOST STATION donduruldu'},409):await resumeQuotaJob(env,row,{request_id:entry.request_id});
  const body=await result.json();
  const sent=result.ok&&body.dispatched===true;
  await env.DB.prepare("UPDATE job_resume_requests SET state=?,detail=? WHERE job_id=? AND state='claimed'").bind(sent?'sent':'blocked',sent?'Doğrulanmış kaynak devamı GitHub’a gönderildi':short(body.error||'Başlatma doğrulanamadı',300),entry.job_id).run();
 }catch{
  // A crash after dispatch is ambiguous: never resend automatically.
  await env.DB.prepare("UPDATE job_resume_requests SET state='blocked',detail=? WHERE job_id=? AND state='claimed'").bind('Devam durumu belirsiz; çalışma eşitlemesi gerekli',entry.job_id).run();
 }
}
async function jobArtifactDownload(env,id){
 const row=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
 if(!row)return json({error:'Görev bulunamadı'},404);
 if(row.engine!=='godot'||row.status!=='verified')return json({error:'Yalnızca doğrulanmış Android görev arşivi indirilebilir'},409);
 if(!row.green_gate_required||row.cancel_requested_at!=null)return json({error:'APK için D1 yeşil kapısı gerekli; önceki görev geçmişi korunur'},409);
 const rid=decodeRun(row.run_url);
 if(!rid)return json({error:'Göreve bağlı GitHub çalışması bulunamadı'},409);
 if(!githubConfigured(env))return json({error:'GitHub bağlantısı yok'},503);
 const proof=await gh(env,'/actions/runs/'+rid);
 if(!proof.ok)return json({error:'GitHub çalışma doğrulaması HTTP '+proof.status},502);
 const run=await proof.json();
 // A historical callback link alone does not authorize private archive delivery.
 if(String(run.id)!==rid||run.display_title!=='GDA | '+id||run.event!=='workflow_dispatch'||run.status!=='completed'||run.path!=='.github/workflows/develop.yml'||run.repository?.full_name!==repo)return json({error:'Görev ve kaynak çalışma kimliği kesin doğrulanamadı'},409);
 const attempt=Number(run.run_attempt);
 if(!Number.isSafeInteger(attempt)||attempt<1)return json({error:'GitHub çalışma denemesi doğrulanamadı'},409);
 const gate=await readGreenGate(env,rid,attempt,id),gateProof=jobGateProof(row,gate,attempt);
 if(!gateProof)return json({error:'Yeşil APK kapısı D1 SHA256 veya deneme kimliği doğrulanmadı'},409);
 const verify=await gh(env,'/actions/runs/'+rid+'/attempts/'+attempt+'/jobs?per_page=50');
 if(!verify.ok)return json({error:'GitHub test doğrulaması yapılamadı'},502);
 const steps=(await verify.json()).jobs||[];
 if(!steps.some(x=>x.name==='generate'&&x.conclusion==='success')||!steps.some(x=>x.name==='verify'&&x.conclusion==='success'&&x.steps?.some(s=>s.name==='Verify syntax and build'&&s.conclusion==='success'))||!steps.some(x=>x.name==='green-gate'&&x.conclusion==='success'&&x.steps?.some(s=>s.name==='Independently hash actual APK'&&s.conclusion==='success')))return json({error:'Üretim ve doğrulama başarıyla tamamlanmadı'},409);
 const result=await gh(env,'/actions/runs/'+rid+'/artifacts?per_page=100');
 if(!result.ok)return json({error:'GitHub arşiv listesi alınamadı'},502);
 const found=((await result.json()).artifacts||[]).filter(x=>x.name==='verified-game-build'&&x.expired===false&&runId.test(String(x.id))&&x.size_in_bytes>0&&(!x.expires_at||Date.parse(x.expires_at)>Date.now()));
 if(found.length!==1)return json({error:'Tek, süresi dolmamış doğrulanmış arşiv bulunamadı'},409);
 const aid=String(found[0].id);
 if(aid!==gate.artifact_id)return json({error:'D1 APK arşiv kimliği değişti'},409);
 const metadata=await gh(env,'/actions/artifacts/'+aid);
 if(!metadata.ok)return json({error:'GitHub arşiv bilgisi alınamadı'},502);
 const artifact=await metadata.json();
 if(String(artifact.id)!==aid||artifact.name!=='verified-game-build'||artifact.expired!==false||artifact.size_in_bytes!==found[0].size_in_bytes||String(artifact.workflow_run?.id)!==rid||artifact.workflow_run?.head_sha!==run.head_sha||artifact.expires_at&&!(Date.parse(artifact.expires_at)>Date.now()))return json({error:'Arşiv ve çalışma kimliği eşleşmedi'},409);
 if(!Number.isSafeInteger(artifact.size_in_bytes)||artifact.size_in_bytes<4||artifact.size_in_bytes>ARTIFACT_CAP)return json({error:'Arşiv 512 MiB indirme sınırını aşıyor veya boyutu geçersiz'},413);
 if(!/^sha256:[a-f0-9]{64}$/.test(artifact.digest||'')||artifact.digest!==found[0].digest)return json({error:'GitHub arşivi SHA256 doğrulanamadı'},409);
 const zip=await streamVerifiedArtifact(env,aid,artifact.size_in_bytes);
 if(!zip.ok)return zip;
 const headers=new Headers(zip.headers);headers.set('X-GDA-Artifact-Sha256',artifact.digest.slice(7));headers.set('X-GDA-APK-Sha256',gateProof.gate_apk_sha256);headers.set('X-GDA-APK-Bytes',String(gateProof.gate_apk_bytes));headers.set('X-GDA-Run-Attempt',String(attempt));
 return new Response(zip.body,{status:zip.status,headers});
}
// Two independently gated one-shot acceptance runs: fixed rebuild or explicit bounded AI continuation, never public publication.
async function e2eCheck(request,env,config){
 const {id,source:sourceRun,sourceJob,mode,idea,flag,verify}=config;
 if(env[flag]!=='1'||!isOidcEnabled(env))return json({error:'Uçtan uca denetim kapalı'},503);
 const auth=request.headers.get('Authorization')||'';
 if(!auth.startsWith('OIDC ')||auth.length>16005)return json({error:'OIDC kimliği gerekli'},401);
 let b;
 try{
  const reader=request.body?.getReader();if(!reader)return json({error:'Eksik istek'},400);
  const chunks=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>512){await reader.cancel();return json({error:'İstek çok uzun'},400);}chunks.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let pos=0;for(const c of chunks){bytes.set(c,pos);pos+=c.length;}b=JSON.parse(new TextDecoder().decode(bytes));
 }catch{return json({error:'Geçersiz istek'},400);}
 if(!b||Object.keys(b).length!==2||typeof b.run_id!=='string'||!runId.test(b.run_id)||!['start','status','artifact'].includes(b.action))return json({error:'Geçersiz istek'},400);
 if(!await verify(auth.slice(5),b.run_id))return json({error:'OIDC kimliği geçersiz'},401);
 let row=await env.DB.prepare('SELECT * FROM jobs WHERE id=? AND diagnostic=1').bind(id).first(), existing=!!row;
 if(!row&&b.action==='start'){
  if(!githubConfigured(env))return json({error:'GitHub bağlantısı yok'},503);
  if(mode==='continue'){
   const prior=await env.DB.prepare('SELECT * FROM jobs WHERE id=? AND diagnostic=1').bind(sourceJob).first();
   if(!prior||prior.status!=='verified'||decodeRun(prior.run_url)!==sourceRun||prior.diagnostic_report_auth!=='oidc')return json({error:'Önceki uçtan uca doğrulama kanıtı yok'},409);
  }
  const source=await sourceFromJob(env,{id:sourceJob,run_url:runBase+sourceRun},true);
  if(source.error)return json({error:'Sabit doğrulanmış kaynak çalışması erişilemedi'},source.status);
  // No new diagnostic build while another user build is active; never dispatch on a retry.
  const list=await gh(env,'/actions/workflows/develop.yml/runs?per_page=20');
  if(!list.ok)return json({error:'Aktif çalışma kontrolü başarısız'},502);
  if(((await list.json()).workflow_runs||[]).some(r=>r.status!=='completed'))return json({error:'Aktif geliştirme var; denetim başlatılmadı'},409);
  const claim=await env.DB.prepare("INSERT OR IGNORE INTO jobs(id,idea,engine,status,resume_run,resume_mode,diagnostic,parent_job_id,dispatch_phase) VALUES(?,?,'godot','dispatching',?,?,1,?,'ready')").bind(id,idea,sourceRun,mode,mode==='continue'?sourceJob:null).run();
  if(claim.meta.changes)await dispatch(env,id,{idea,engine:'godot',resume_run:sourceRun,resume_mode:mode,publish_apk:'false',push_branch:'false'});
  else existing=true;
  row=await env.DB.prepare('SELECT * FROM jobs WHERE id=? AND diagnostic=1').bind(id).first();
 }
 if(!row)return json({error:'Denetim görevi bulunamadı'},404);
 if(b.action==='artifact'){
  if(row.status!=='verified'||row.diagnostic_report_auth!=='oidc')return json({error:'Doğrulanmış denetim ve OIDC raporu henüz yok'},409);
  return jobArtifactDownload(env,id);
 }
 if(b.action==='status'||existing){
  await syncJob(env,id);
  row=await env.DB.prepare('SELECT * FROM jobs WHERE id=? AND diagnostic=1').bind(id).first();
 }
 const count=await env.DB.prepare('SELECT COUNT(*) AS count FROM job_events WHERE job_id=?').bind(id).first();
 return json({id:id,status:row.status,run_id:decodeRun(row.run_url),report_auth:row.diagnostic_report_auth,event_count:count.count,artifact_ready:false,dispatched:!['queued','dispatching'].includes(row.status),existing});
}
async function authorized(request,secret){
 if(!secret)return false;
 const raw=request.headers.get('Authorization')||'';
 const enc=new TextEncoder();
 const a=await crypto.subtle.digest('SHA-256',enc.encode(raw));
 const b=await crypto.subtle.digest('SHA-256',enc.encode('Bearer '+secret));
 let n=0;const aa=new Uint8Array(a),bb=new Uint8Array(b);for(let i=0;i<aa.length;i++)n|=aa[i]^bb[i];return n===0;
}
async function syncStarterAcceptance(env){
 if(Date.now()>=Date.parse('2026-12-24T20:00:00Z'))return;
 const prior=await env.DB.prepare("SELECT run_id FROM green_apk_gates WHERE job_id IS NULL AND json_extract(proof_json,'$.profile')='3d_starter' AND json_extract(proof_json,'$.template_version')=? LIMIT 1").bind(TEMPLATE_3D).first();
 if(!prior)await latestGreenAcceptance(env,true);
}
export default {async scheduled(_event,env,ctx){const config=requestBindings(env);ctx.waitUntil((async()=>{if(!await schemaReady(config))return;await Promise.allSettled([syncPending(config),syncQualityPending(config),pruneExpiredErrorMemory(config),processResumeRequest(config),syncStarterAcceptance(config),...(Date.now()<Date.parse("2026-12-24T13:30:00Z")?[latestGreenAcceptance(config)]:[])]);if(githubConfigured(config)&&(config.RUNNER_TOKEN||isOidcEnabled(config))){await processAutoResume(config,gh,resumeQuotaJob);await processAutoFailedGeneration(config,gh,resumeFailedGeneration);}})());},async fetch(request,bindings){
 const env=requestBindings(bindings);
 const path=new URL(request.url).pathname,method=request.method;
 if(path==='/'&&method==='GET')return new Response(panel,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
 if(path==='/health'&&method==='GET')return json({service:'game-dev-agent',display_name:'DemirGame',version:'0.6.0-pro.10',configured:!!env.PANEL_TOKEN,dispatch:!!githubConfigured(env),runner:!!env.RUNNER_TOKEN||isOidcEnabled(env),github_auth:env.GITHUB_AUTH_MODE==='app'?'app':'token',runner_oidc:isOidcEnabled(env),schema_ready:await schemaReady(env)});
 try{
   if(routeMayWrite(path,method)&&!await schemaReady(env))return json(SCHEMA_ERROR,503);
   if(path==='/api/runner/progress'&&method==='POST'){
     if(!await authorized(request,env.RUNNER_TOKEN))return json({error:'Yetkisiz'},401);
     const raw=await request.text();if(raw.length>2200)return json({error:'İlerleme raporu çok uzun'},413);
     let b;try{b=JSON.parse(raw)}catch{return json({error:'Geçersiz ilerleme raporu'},400);}
     const phaseNames=new Set(['planning','planned','coding','task_pass','split','paused','failed','review','review_correction','generation_done']);
     if(!b||Object.keys(b).length!==8||typeof b.id!=='string'||!uuid.test(b.id)||reservedDiagnostic(b.id)||typeof b.run_id!=='string'||!runId.test(b.run_id)||!Number.isInteger(b.seq)||b.seq<1||b.seq>512||!phaseNames.has(b.phase)||!Number.isInteger(b.planned)||!Number.isInteger(b.completed)||b.planned<0||b.planned>64||b.completed<0||b.completed>b.planned||typeof b.title!=='string'||b.title.length>100||!Number.isInteger(b.attempt)||b.attempt<0||b.attempt>3)return json({error:'Geçersiz ilerleme raporu'},400);
     const row=await env.DB.prepare('SELECT id,status,run_url,diagnostic,agent_progress_seq FROM jobs WHERE id=?').bind(b.id).first();
     if(!row||row.diagnostic)return json({error:'Görev bulunamadı'},404);
     if(row.run_url&&decodeRun(row.run_url)!==b.run_id)return json({error:'Çalışma kimliği uyuşmuyor'},409);
     if(!['queued','dispatching','dispatched','running'].includes(row.status)||row.agent_progress_seq>=b.seq)return json({updated:0});
     // First event proves exact canonical GitHub run. Later events are bound
     // to the same persisted job/run identity and monotonic sequence.
     if(!row.agent_progress_seq){
       const proof=await gh(env,'/actions/runs/'+b.run_id);
       if(!proof.ok)return json({error:'Çalışma doğrulaması başarısız'},502);
       const run=await proof.json();
       if(String(run.id)!==b.run_id||run.display_title!=='GDA | '+b.id||run.event!=='workflow_dispatch'||run.path!=='.github/workflows/develop.yml'||run.repository?.full_name!==repo||!['queued','in_progress'].includes(run.status))return json({error:'Çalışma kimliği doğrulanamadı'},409);
     }
     const progress={phase:b.phase,planned:b.planned,completed:b.completed,title:short(b.title,100),attempt:b.attempt,seq:b.seq,updated_at:new Date().toISOString()};
     const result=await env.DB.prepare("UPDATE jobs SET agent_progress_json=?,agent_progress_seq=?,status='running',run_url=COALESCE(run_url,?) WHERE id=? AND diagnostic=0 AND (run_url IS NULL OR run_url=?) AND status IN ('queued','dispatching','dispatched','running') AND agent_progress_seq<? AND NOT EXISTS(SELECT 1 FROM jobs other WHERE other.run_url=? AND other.id<>?)").bind(JSON.stringify(progress),b.seq,runBase+b.run_id,b.id,runBase+b.run_id,b.seq,runBase+b.run_id,b.id).run();
     if(result.meta.changes)await recordEvent(env,b.id,'running','AI: '+progress.phase+' · '+progress.completed+'/'+progress.planned+(progress.title?' · '+progress.title:''),progress);
     return json({updated:result.meta.changes});
   }
   if(path==='/api/runner/green-gate'&&method==='POST')return handleGreenGate(request,env,gh,json);
   if(path==='/api/runner/provider-readiness'&&method==='POST')return saveProviderReadiness(request,env);
   if(path==='/api/runner/e2e-check'&&method==='POST')return await e2eCheck(request,env,rebuildDiagnostic);
   if(path==='/api/runner/ai-e2e-check'&&method==='POST')return await e2eCheck(request,env,aiDiagnostic);
   if(path==='/api/runner/artifact-check'&&method==='POST')return handleArtifactProbe(request,env,gh);
   if(path==='/api/runner/oidc-check'&&method==='POST')return handleOidcDiagnostic(request,env,syncPending);
   if(path==='/api/runner/check'&&method==='GET'){
     if(!await authorized(request,env.RUNNER_TOKEN))return json({error:'Yetkisiz'},401);
     let github='not_configured';
     if(githubConfigured(env)){try{const result=await gh(env,'/actions/workflows/develop.yml');github=result.ok?'accepted':'HTTP '+result.status;}catch{github='unavailable';}}
     return json({runner:'accepted',github});
   }
   if(path==='/api/runner/error-fingerprint'&&method==='POST')return await runnerErrorFingerprint(request,env);
   if(path==='/api/runner/cancel-intent'&&method==='POST')return await runnerCancelIntent(request,env);
   if(path==='/api/report'&&method==='POST'){
     const header=request.headers.get('Authorization')||'';
     const oidc=header.startsWith('OIDC ')&&isOidcEnabled(env);
     if(!oidc&&!await authorized(request,env.RUNNER_TOKEN))return json({error:'Yetkisiz'},401);
     const raw=await request.text();if(raw.length>8000)return json({error:'Rapor çok uzun'},413);
     let b;try{b=JSON.parse(raw)}catch{return json({error:'Geçersiz JSON'},400);}
     if(!b||typeof b.id!=='string'||!['running','failed','static_pass','verified','waiting_quota','partial_blocked'].includes(b.status)||typeof b.detail!=='string'||b.detail.length>1000||typeof b.run_url!=='string'||!/^https:\/\/github\.com\/PataraKutere\/GAME-DEV-AGENT\/actions\/runs\/\d+$/.test(b.run_url))return json({error:'Geçersiz rapor'},400);
     if(!uuid.test(b.id))return json({error:'Geçersiz görev kimliği'},400);
     if(reservedDiagnostic(b.id)&&!oidc)return json({error:'Denetim yalnız OIDC raporunu kabul eder'},401);
     if(b.status==='verified'){
      const guarded=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(b.id).first();
      if(guarded?.green_gate_required)return await handleVerifiedReport(env,gh,json,b,guarded,oidc?header.slice(5):null);
     }
     if(b.run_attempt!==undefined||b.apk_sha256!==undefined)return json({error:'APK raporu için Yeşil Kapı gerekli'},400);
     const errorMemory=b.error_memory===undefined?null:validateErrorReceipt(b.error_memory);
     if(b.error_memory!==undefined&&(!errorMemory||!oidc||b.status!=='partial_blocked'||reservedDiagnostic(b.id)||errorMemory.job_id!==b.id||errorMemory.run_id!==decodeRun(b.run_url)))return json({error:'Geçersiz hata hafıza makbuzu'},400);
     let errorRun,errorRecords;
     const gameplay=b.gameplay===undefined?null:validateGameplaySummary(b.gameplay);
     if(b.gameplay!==undefined&&(!gameplay||!oidc||b.status!=='verified'||reservedDiagnostic(b.id)))return json({error:'Oyun denetimi yalnız geçerli OIDC doğrulama raporuyla alınır'},400);

     if(oidc){
       const rid=decodeRun(b.run_url);
       if(!await ((gameplay||errorMemory)?verifyRunnerAttemptOidc(header.slice(5),rid,(gameplay||errorMemory).run_attempt):verifyRunnerOidc(header.slice(5),rid)))return json({error:'OIDC kimliği geçersiz'},401);
       const result=await gh(env,'/actions/runs/'+rid);
       if(!result.ok)return json({error:'OIDC çalışma doğrulaması başarısız'},502);
       const run=await result.json();
       if(String(run.id)!==rid||run.event!=='workflow_dispatch'||run.display_title!=='GDA | '+b.id||(reservedDiagnostic(b.id)&&(run.path!=='.github/workflows/develop.yml'||run.repository?.full_name!==repo)))return json({error:'OIDC görev eşleşmesi başarısız'},409);
       if(errorMemory){
        if(run.path!=='.github/workflows/develop.yml'||run.repository?.full_name!==repo||Number(run.run_attempt)!==errorMemory.run_attempt)return json({error:'Hata makbuzu çalışma kimliği eşleşmedi'},409);
        const jobsReply=await gh(env,'/actions/runs/'+rid+'/jobs?per_page=50');if(!jobsReply.ok)return json({error:'Hata adımı doğrulanamadı'},502);
        errorRun=run;errorRecords=(await jobsReply.json()).jobs||[];
       }
       if(gameplay){
        if(run.path!=='.github/workflows/develop.yml'||run.repository?.full_name!==repo||Number(run.run_attempt)!==gameplay.run_attempt)return json({error:'Oyun denetimi çalışma denemesi eşleşmedi'},409);
        const verify=await gh(env,'/actions/runs/'+rid+'/jobs?per_page=50');
        if(!verify.ok)return json({error:'Oyun denetimi doğrulama adımları okunamadı'},502);
        const jobs=(await verify.json()).jobs||[];
        if(!jobs.some(j=>j.name==='generate'&&j.conclusion==='success')||!jobs.some(j=>j.name==='verify'&&j.conclusion==='success'&&j.steps?.some(x=>x.name==='Prepare gameplay result summary'&&x.conclusion==='success')))return json({error:'Gerçek oyun denetimi adımı doğrulanamadı'},409);
       }

     }
     if(oidc)await env.DB.prepare("UPDATE jobs SET run_url=COALESCE(run_url,?) WHERE id=? AND status='cancel_requested' AND (run_url IS NULL OR run_url=?) AND NOT EXISTS(SELECT 1 FROM jobs AS other WHERE other.run_url=? AND other.id<>?)").bind(b.run_url,b.id,b.run_url,b.run_url,b.id).run();
     const acceptable=Object.keys(stages).filter(x=>(!terminal.has(x)&&stages[x]<=stages[b.status])||(b.status==='waiting_quota'&&oidc&&x==='failed'));
     // Terminal/replayed reports must not undo progression or mix distinct runs.
     const placeholders=acceptable.map(()=>'?').join(',');
     const r=await env.DB.prepare('UPDATE jobs SET status=?,detail=?,run_url=?,quota_report_run=COALESCE(?,quota_report_run) WHERE id=? AND (run_url IS NULL OR run_url=?) AND status IN ('+placeholders+') AND NOT EXISTS (SELECT 1 FROM jobs AS other WHERE other.run_url=? AND other.id<>?)').bind(b.status,b.detail,b.run_url,oidc&&b.status==='waiting_quota'?decodeRun(b.run_url):null,b.id,b.run_url,...acceptable,b.run_url,b.id).run();
     if(oidc&&b.status==='waiting_quota'){
       await env.DB.prepare("UPDATE jobs SET quota_report_run=? WHERE id=? AND run_url=? AND status='waiting_quota'").bind(decodeRun(b.run_url),b.id,b.run_url).run();
       const current=await env.DB.prepare('SELECT run_url,status FROM jobs WHERE id=?').bind(b.id).first();
       if(current?.run_url===b.run_url&&current.status==='waiting_quota')await markWaitingQuota(env,b.id,quotaKind(b.quota_reason));
     }
     if(r.meta.changes)await recordEvent(env,b.id,b.status,b.detail,null);
     // Record actual authenticated final callback even if reconciliation already reached terminal state.
     if(oidc&&reservedDiagnostic(b.id)&&terminal.has(b.status)){
       await env.DB.prepare("UPDATE jobs SET diagnostic_report_auth='oidc' WHERE id=? AND diagnostic=1 AND run_url=? AND status=?").bind(b.id,b.run_url,b.status).run();
     }
     let error_result;
     if(errorMemory){const job=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(b.id).first();error_result=await storeErrorMemory(env,job,errorRun,errorRecords,errorMemory);}
     let gameplay_result;
     if(gameplay)gameplay_result=await storeGameplaySummary(env,b.id,b.run_url,gameplay);
     return json({updated:r.meta.changes,...(gameplay?{gameplay:gameplay_result}:{}),...(errorMemory?{error_memory:error_result}:{})});
   }
   if(!path.startsWith('/api/'))return json({error:'Bulunamadı'},404);
   if(!env.PANEL_TOKEN)return json({error:'Cloudflare üzerinden PANEL_TOKEN ayarlanmalı.'},503);
   if(path==='/api/session/login'&&method==='POST')return startPanelSession(request,env,authorized);
   if(path==='/api/session'&&method==='GET')return getPanelSession(request,env);
   if(path==='/api/session/logout'&&method==='POST')return endPanelSession(request,env);
   const bearer=request.headers.get('Authorization');
   if(bearer ? !await authorized(request,env.PANEL_TOKEN) : !await hasPanelSession(request,env))return json({error:'Giriş gerekli veya erişim anahtarı geçersiz'},401);
   if(path==='/api/acceptance-apks'&&method==='GET')return listAcceptanceApks(env,gh,json);
   const acceptanceDownload=path.match(/^\/api\/acceptance-apks\/([0-9]+)\/artifact-download$/);
   if(acceptanceDownload&&method==='GET')return downloadAcceptanceApk(env,gh,json,acceptanceDownload[1]);
   if(path==='/api/green/latest'&&method==='GET')return latestGreenAcceptance(env);
   if(path==='/api/green3d/latest'&&method==='GET')return latestGreenAcceptance(env,true);
   if(path==='/api/acceptance/latest'&&method==='GET')return latestAcceptance(env);
   if(path==='/api/provider-readiness'&&method==='GET')return getProviderReadiness(env);
   if(path==='/api/provider-readiness/check'&&method==='POST'){if(!githubConfigured(env))return json({error:'GitHub bağlantısı yok'},503);return requestProviderReadiness(env,gh);}
   if(path==='/api/quality-metrics'&&method==='GET'){
     if(!await schemaReady(env))return json(SCHEMA_ERROR,503);
     return json(await getQualityMetrics(env));
   }
   if(path==='/api/summary'&&method==='GET'){
     const panelView=new URL(request.url).searchParams.get('view')==='panel';
     const r=await env.DB.prepare(panelView?"SELECT CASE WHEN status='waiting_quota' AND recovered_by IS NOT NULL THEN 'continued' ELSE status END AS status, COUNT(*) AS count FROM jobs WHERE diagnostic=0 GROUP BY CASE WHEN status='waiting_quota' AND recovered_by IS NOT NULL THEN 'continued' ELSE status END":'SELECT status, COUNT(*) AS count FROM jobs WHERE diagnostic=0 GROUP BY status').all();
     return json({counts:r.results});
   }
   if(path==='/api/sync'&&method==='POST')return json(await syncPending(env));
   if(path==='/api/jobs'&&method==='GET'){
     if(new URL(request.url).searchParams.get('view')==='panel'){
       const [current,archive]=await Promise.all([
         env.DB.prepare("SELECT * FROM jobs WHERE diagnostic=0 AND status NOT IN ('failed','cancelled','cancel_requested','partial_blocked') AND NOT (status='waiting_quota' AND recovered_by IS NOT NULL) ORDER BY created DESC,rowid DESC LIMIT 50").all(),
         env.DB.prepare("SELECT * FROM jobs WHERE diagnostic=0 AND (status IN ('failed','cancelled','cancel_requested','partial_blocked') OR (status='waiting_quota' AND recovered_by IS NOT NULL)) ORDER BY created DESC,rowid DESC LIMIT 50").all()
       ]);
       return json({jobs:await decorateGateJobs(env,current.results),archive:await decorateGateJobs(env,archive.results)});
     }
     const r=await env.DB.prepare('SELECT * FROM jobs WHERE diagnostic=0 ORDER BY created DESC LIMIT 50').all();return json({jobs:await decorateGateJobs(env,r.results)});
   }
   if(path==='/api/jobs'&&method==='POST'){
     const raw=await request.text();if(raw.length>8000)return json({error:'Talimat çok uzun'},413);
     let b;try{b=JSON.parse(raw)}catch{return json({error:'Geçersiz JSON'},400);}
     if(!b||!engines.has(b.engine)||typeof b.idea!=='string'||b.idea.trim().length<10||b.idea.length>4000)return json({error:'Motor ve 10–4000 karakter talimat gerekli'},400);
     if(!githubConfigured(env)||(!env.RUNNER_TOKEN&&!isOidcEnabled(env)))return json({error:'GitHub ve Runner bağlantıları yapılandırılmalı; görev başlatılmadı.'},503);
     if(b.template_profile!==undefined&&(!['green2d','3d_starter','creator3d'].includes(b.template_profile)||b.engine!=='godot'||(['3d_starter','creator3d'].includes(b.template_profile)&&b.project_id)))return json({error:'3D modlar yalnız yeni Godot görevi için seçilebilir; mevcut projeler kendi kaynağını korur.'},400);
     if(b.project_id!==undefined&&(typeof b.project_id!=='string'||!projectId.test(b.project_id)))return json({error:'Proje kimliği geçersiz'},400);
     if(b.request_id!==undefined&&(typeof b.request_id!=='string'||!uuid.test(b.request_id)||reservedDiagnostic(b.request_id)))return json({error:'Geçerli istek kimliği gerekli'},400);
     if(b.use_repository_base!==undefined&&(typeof b.use_repository_base!=='boolean'||!b.project_id))return json({error:'Kaynak seçimi kayıtlı proje gerektirir'},400);
     if(b.auto_resume!==undefined&&typeof b.auto_resume!=='boolean')return json({error:'Otomatik devam tercihi geçersiz'},400);
     const id=b.request_id||crypto.randomUUID(),fingerprint=b.request_id?await jobFingerprint(b):null;
     if(b.request_id){const existing=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();if(existing)return sameCreatedJob(existing,fingerprint);}
     const inputs={idea:b.idea.trim(),engine:b.engine,publish_apk:b.engine==='godot'&&b.publish_apk===true?'true':'false',...(['3d_starter','creator3d'].includes(b.template_profile)?{template_profile:b.template_profile}:{})};
     let project=null,previous=null,parent=null;
     if(b.project_id){
      project=await env.DB.prepare('SELECT * FROM projects WHERE id=?').bind(b.project_id).first();if(!project)return json({error:'Proje bulunamadı'},404);if(!validSource(project.repository,project.branch))return json({error:'Proje kaynağı geçersiz'},400);
      if(!b.use_repository_base){
       const active=await env.DB.prepare("SELECT id FROM jobs WHERE diagnostic=0 AND project_id=? AND status IN ('queued','dispatching','dispatched','running','static_pass','cancel_requested') ORDER BY created DESC LIMIT 1").bind(project.id).first();
       if(active)return json({error:'Bu projede bir görev çalışıyor; son kaynak doğrulanmadan yeni devam başlatılmadı',active_job_id:active.id},409);
       previous=await env.DB.prepare("SELECT * FROM jobs WHERE diagnostic=0 AND project_id=? AND status='verified' ORDER BY created DESC,rowid DESC LIMIT 1").bind(project.id).first();
      }
      if(previous){
       if(previous.engine!==b.engine)return json({error:'Seçilen motor son doğrulanmış proje kaynağıyla uyuşmuyor'},409);
       if(!await projectLineageMatches(env,previous,project))return json({error:'Projenin depo/dal kökeni değişmiş veya eski kayıt doğrulanamıyor. GitHub kaynak seçimini açıkça kullanabilirsin.'},409);
       const source=await sourceFromJob(env,previous,true,true);if(source.error)return json({error:source.error+' GitHub kaynak seçimiyle yeni temel seçebilirsin.'},source.status);
       inputs.resume_run=source.rid;inputs.resume_mode='continue';inputs.require_verified_source='true';parent=previous.id;
      }else{inputs.repository=project.repository;inputs.branch=project.branch;}
      inputs.idea=projectContext(inputs.idea,project,previous);
     }
     const snapshot={...inputs,...(project?{project_repository:project.repository,project_branch:project.branch}:{}),...(fingerprint?{request_fingerprint:fingerprint}:{}),auto_resume:b.auto_resume===true};
     const insertArgs=[id,b.idea.trim(),b.engine,b.project_id||null,inputs.resume_run||null,parent,inputs.resume_mode||null,JSON.stringify(snapshot),...autoPreference(b.auto_resume)];
     const guarded=!!project&&!b.use_repository_base;
     // Atomic check+insert prevents two distinct simultaneous requests from
     // branching the same mutable project checkpoint unintentionally.
     const insert=guarded?"INSERT OR IGNORE INTO jobs(id,idea,engine,project_id,resume_run,parent_job_id,resume_mode,dispatch_inputs_json,dispatch_phase,auto_resume_budget,auto_resume_until) SELECT ?,?,?,?,?,?,?,?,'ready',?,? WHERE NOT EXISTS(SELECT 1 FROM jobs WHERE diagnostic=0 AND project_id=? AND status IN ('queued','dispatching','dispatched','running','static_pass','cancel_requested')) AND COALESCE((SELECT id FROM jobs WHERE diagnostic=0 AND project_id=? AND status='verified' ORDER BY created DESC,rowid DESC LIMIT 1),'')=?":'INSERT OR IGNORE INTO jobs(id,idea,engine,project_id,resume_run,parent_job_id,resume_mode,dispatch_inputs_json,dispatch_phase,auto_resume_budget,auto_resume_until) VALUES(?,?,?,?,?,?,?,?,\'ready\',?,?)';
     const created=await env.DB.prepare(insert).bind(...insertArgs,...(guarded?[project.id,project.id,previous?.id||'']:[])).run();
     if(!created.meta.changes){const existing=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();return existing&&fingerprint?sameCreatedJob(existing,fingerprint):json({error:guarded?'Bu projede başka görev başlatıldı; aynı kaynakla çakışan iş açılmadı':'Görev kimliği çakıştı'},409);}
     return dispatch(env,id,inputs);
   }

   if(path==='/api/projects'&&method==='GET'){const r=await env.DB.prepare("SELECT projects.*,(SELECT id FROM jobs WHERE diagnostic=0 AND project_id=projects.id AND status='verified' ORDER BY created DESC,rowid DESC LIMIT 1) AS last_verified_job,(SELECT run_url FROM jobs WHERE diagnostic=0 AND project_id=projects.id AND status='verified' ORDER BY created DESC,rowid DESC LIMIT 1) AS last_verified_run,(SELECT engine FROM jobs WHERE diagnostic=0 AND project_id=projects.id AND status='verified' ORDER BY created DESC,rowid DESC LIMIT 1) AS last_verified_engine FROM projects ORDER BY updated DESC LIMIT 50").all();return json({projects:r.results});}
   if(path==='/api/projects'&&method==='POST'){
     const b=await request.json();
     if(!b||typeof b.id!=='string'||!projectId.test(b.id)||!validSource(b.repository,b.branch)||typeof b.memory!=='string'||b.memory.length>4000)return json({error:'Proje, GitHub deposu, dal ve en çok 4000 karakter not gerekli'},400);
     await env.DB.prepare("INSERT INTO projects(id,repository,branch,memory) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET repository=excluded.repository,branch=excluded.branch,memory=excluded.memory,updated=datetime('now')").bind(b.id,b.repository,b.branch,b.memory).run();
     return json({saved:true});
   }
   const projectHistory=path.match(/^\/api\/projects\/([a-zA-Z0-9_-]+)\/jobs$/);
   if(projectHistory&&method==='GET'){
    const id=projectHistory[1];if(!projectId.test(id))return json({error:'Proje kimliği geçersiz'},400);
    const project=await env.DB.prepare('SELECT id FROM projects WHERE id=?').bind(id).first();
    if(!project)return json({error:'Proje bulunamadı'},404);
    const result=await env.DB.prepare('SELECT * FROM jobs WHERE diagnostic=0 AND project_id=? ORDER BY created DESC,rowid DESC LIMIT 50').bind(id).all();
    return json({jobs:await decorateGateJobs(env,result.results)});
   }
   const artifactDownload=path.match(/^\/api\/jobs\/([a-f0-9-]+)\/artifact-download$/i);
   if(artifactDownload&&method==='GET'){const id=artifactDownload[1];if(!uuid.test(id)||reservedDiagnostic(id))return json({error:'Geçersiz görev kimliği'},400);return jobArtifactDownload(env,id);}
   const jobAction=path.match(/^\/api\/jobs\/([a-f0-9-]+)\/(sync|recover|events|link|continue|resume-quota|rebuild-verified|repair-failed|resume-failed|cancel|auto-resume-stop)$/);
   if(jobAction&&jobAction[2]==='events'&&method==='GET'){const [,id]=jobAction;if(!uuid.test(id)||reservedDiagnostic(id))return json({error:'Geçersiz görev kimliği'},400);const rows=await env.DB.prepare('SELECT status,detail,progress_json,created_at FROM job_events WHERE job_id=? ORDER BY created_at DESC,rowid DESC LIMIT 30').bind(id).all();return json({events:rows.results});}
   if(jobAction&&jobAction[2]!=='events'&&method==='POST'){
    const [,id,action]=jobAction;if(!uuid.test(id)||reservedDiagnostic(id))return json({error:'Görev kimliği geçersiz'},400);
    if(action==='cancel')return await cancelJob(env,id);
    if(action==='auto-resume-stop'){
      const stopped=await env.DB.prepare("UPDATE jobs SET auto_resume_budget=0,auto_resume_due_at=NULL,auto_resume_detail='Kullanıcı otomatik devamı kapattı.' WHERE id=? AND diagnostic=0 AND recovered_by IS NULL AND cancel_requested_at IS NULL AND auto_resume_budget>0").bind(id).run();
      const row=await env.DB.prepare('SELECT id,auto_resume_budget,recovered_by,status FROM jobs WHERE id=? AND diagnostic=0').bind(id).first();
      if(!row)return json({error:'Görev bulunamadı'},404);
      if(row.recovered_by)return json({error:'Devam görevi açıldı; otomatik devamı yeni görevden durdurun.',id:row.recovered_by},409);
      if(stopped.meta.changes)await recordEvent(env,id,row.status,'Kullanıcı otomatik devamı kapattı; mevcut görev iptal edilmedi.',null);
      return json({stopped:row.auto_resume_budget===0});
    }
    if(action==='sync')return syncJob(env,id);
    if(action==='link'){const raw=await request.text();if(raw.length>300)return json({error:'İstek çok uzun'},413);let b;try{b=JSON.parse(raw);}catch{return json({error:'Geçersiz JSON'},400);}if(!b||typeof b.run_id!=='string'||!runId.test(b.run_id))return json({error:'Sayısal GitHub çalışma kimliği gerekli'},400);return syncJob(env,id,b.run_id);}
    if(!githubConfigured(env)||(!env.RUNNER_TOKEN&&!isOidcEnabled(env)))return json({error:'GitHub ve Runner bağlantısı gerekli'},503);
    const row=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
    if(action==='rebuild-verified'){const raw=await request.text();if(raw.length>300)return json({error:'İstek çok uzun'},413);let b;try{b=JSON.parse(raw);}catch{return json({error:'Geçersiz JSON'},400);}return rebuildVerifiedJob(env,row,b);}
    if(action==='repair-failed'){const raw=await request.text();if(raw.length>300)return json({error:'İstek çok uzun'},413);let b;try{b=JSON.parse(raw);}catch{return json({error:'Geçersiz JSON'},400);}return repairFailedJob(env,row,b);}
    if(action==='resume-failed'){const raw=await request.text();if(raw.length>300)return json({error:'İstek çok uzun'},413);let b;try{b=JSON.parse(raw);}catch{return json({error:'Geçersiz JSON'},400);}return resumeFailedGeneration(env,row,b);}
    if(action==='resume-quota'){const raw=await request.text();if(raw.length>300)return json({error:'İstek çok uzun'},413);let b;try{b=JSON.parse(raw);}catch{return json({error:'Geçersiz JSON'},400);}return resumeQuotaJob(env,row,b);}
    if(action==='continue'){const raw=await request.text();if(raw.length>8000)return json({error:'Talimat çok uzun'},413);let b;try{b=JSON.parse(raw);}catch{return json({error:'Geçersiz JSON'},400);}return continueJob(env,row,b);}
    if(!row||row.cancel_requested_at!=null||!['failed','cancelled'].includes(row.status))return json({error:'Sadece tamamlanmış başarısız görevden kaynak kurtarılabilir'},409);
    if(row.recovered_by)return json({error:'Bu görev için kurtarma zaten talep edildi',id:row.recovered_by},409);
    const source=await sourceFromJob(env,row);
    if(source.error)return json({error:source.error},source.status);
    const rid=source.rid;
    const next=crypto.randomUUID();
    const [claim]=await env.DB.batch([
        env.DB.prepare("UPDATE jobs SET recovered_by=? WHERE id=? AND recovered_by IS NULL").bind(next,id),
        env.DB.prepare('INSERT INTO jobs(id,idea,engine,project_id,resume_run,parent_job_id,resume_mode,dispatch_phase) SELECT ?,idea,engine,project_id,?,id,?,\'ready\' FROM jobs WHERE id=? AND recovered_by=?').bind(next,rid,'rebuild',id,next)
    ]);
    if(!claim.meta.changes)return json({error:'Bu görev için kurtarma zaten talep edildi'},409);
    return dispatch(env,next,{idea:row.idea,engine:row.engine,resume_run:rid,resume_mode:'rebuild',publish_apk:'false'});
   }
   return json({error:'Bulunamadı'},404);
 }catch{return json({error:'Sunucu işlemi başarısız'},500);}
}};
