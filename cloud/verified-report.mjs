import {verifyRunnerOidc,verifyRunnerAttemptOidc} from './github-auth.mjs';
import {readGreenGate,reconcileGreenGate} from './green-gate.mjs';
import {jobGateProof} from './job-apk-integrity.mjs';
import {validateGameplaySummary,storeGameplaySummary} from './gameplay-summary.mjs';
const repo='PataraKutere/GAME-DEV-AGENT',base='https://github.com/'+repo+'/actions/runs/';
const validAttempt=n=>Number.isSafeInteger(n)&&n>=1&&n<=10000;
const validHash=h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h);
const same=(j,runUrl,sha,artifact)=>j?.status==='verified'&&j.run_url===runUrl&&j.apk_sha256===sha&&j.artifact_url===artifact&&j.cancel_requested_at==null;
const conflict=json=>json({code:'REPORT_CONFLICT',error:'Rapor kimliği veya APK özeti mevcut kayıtla uyuşmuyor.'},409);
const pending=json=>json({code:'GATE_PENDING',error:'Yeşil APK kanıtı henüz okunamadı; aynı rapor güvenle yeniden denenebilir.'},425);

// Schema 16 already holds the immutable receipt keyed by canonical run/attempt.
// The report key adds the job and actual APK SHA; don't create a new table or
// mark a report accepted until the exact signature-bound receipt is present.
export async function handleVerifiedReport(env,gh,json,b,row,token){
 if(!token)return json({error:'OIDC gerekli'},401);
 const rid=b.run_url.slice(base.length);
 const explicit=b.run_attempt!==undefined||b.apk_sha256!==undefined;
 if(explicit&&(!validAttempt(b.run_attempt)||!validHash(b.apk_sha256)))return json({error:'Geçersiz rapor denemesi veya SHA-256'},400);
 const gameplay=b.gameplay===undefined?null:validateGameplaySummary(b.gameplay);
 if(b.gameplay!==undefined&&!gameplay||b.error_memory!==undefined)return json({error:'Geçersiz doğrulama raporu'},400);
 let attempt=explicit?b.run_attempt:gameplay?.run_attempt;
 if(gameplay&&attempt!==gameplay.run_attempt)return conflict(json);
 // Authenticate an exact attempt for new callers. Older in-flight workflows
 // without a hash still must prove the current attempt using signed OIDC.
 if(!await (attempt!==undefined?verifyRunnerAttemptOidc(token,rid,attempt):verifyRunnerOidc(token,rid)))return json({error:'OIDC kimliği geçersiz'},401);
 const rr=await gh(env,'/actions/runs/'+rid);if(!rr.ok)return json({error:'OIDC çalışma doğrulaması başarısız'},502);
 const run=await rr.json();
 if(String(run.id)!==rid||run.event!=='workflow_dispatch'||run.display_title!=='GDA | '+b.id||run.path!=='.github/workflows/develop.yml'||run.repository?.full_name!==repo||!validAttempt(Number(run.run_attempt)))return conflict(json);
 if(attempt===undefined){attempt=Number(run.run_attempt);if(!await verifyRunnerAttemptOidc(token,rid,attempt))return json({error:'OIDC deneme kimliği geçersiz'},401);}
 if(Number(run.run_attempt)!==attempt)return conflict(json);
 if(row.run_url&&row.run_url!==b.run_url||row.diagnostic||row.engine!=='godot'||row.cancel_requested_at!=null)return conflict(json);
 let gate=await readGreenGate(env,rid,attempt,b.id),records=null;
 const readJobs=async()=>{if(records)return records;const reply=await gh(env,'/actions/runs/'+rid+'/jobs?per_page=50');if(!reply.ok)return null;return records=(await reply.json()).jobs||[];};
 if(!gate){
  const jobs=await readJobs();if(!jobs)return pending(json);
  // Report executes after the gate job but before the entire workflow closes.
  // Download the independently generated, digest-checked receipt now rather than
  // wrongly rejecting an authentic callback until cron sees `completed`.
  gate=await reconcileGreenGate(env,gh,run,jobs,b.id,{allowRunning:true,expectedHash:explicit?b.apk_sha256:null});
  if(!gate)return pending(json);
 }
 const sha=gate.apk_sha256,artifact=b.run_url+'/artifacts/'+gate.artifact_id;
 if(explicit&&b.apk_sha256!==sha||!jobGateProof({...row,status:'verified',run_url:b.run_url,artifact_url:artifact},gate,attempt))return conflict(json);
 const key=b.id+':'+attempt+':'+sha;
 const accepted=(updated,idempotent,gameplayResult)=>json({updated,idempotent,idempotency_key:key,apk_sha256:sha,...(gameplay?{gameplay:gameplayResult}:{})});
 // A replay after an ordinary callback or cron sync is a read-only success.
 // If an earlier sync won before gameplay evidence arrived, fill only the
 // missing optional evidence after independently verifying the actual step.
 const checkGameplay=async()=>{const jobs=await readJobs();return !!jobs&&jobs.some(j=>j.name==='generate'&&j.conclusion==='success')&&jobs.some(j=>j.name==='verify'&&j.conclusion==='success'&&j.steps?.some(x=>x.name==='Prepare gameplay result summary'&&x.conclusion==='success'));};
 if(same(row,b.run_url,sha,artifact)){
  let result;
  if(gameplay){
   if(row.gameplay_summary_attempt===attempt)result=row.gameplay_summary_json===JSON.stringify(gameplay)?'existing':'not_stored';
   else if(row.gameplay_summary_attempt==null&&await checkGameplay())result=await storeGameplaySummary(env,b.id,b.run_url,gameplay);
   else result='not_stored';
  }
  return accepted(0,true,result);
 }
 if(row.apk_sha256&&row.apk_sha256!==sha||row.artifact_url&&row.artifact_url!==artifact)return conflict(json);
 if(gameplay&&!await checkGameplay())return conflict(json);
 // Atomically bind the verified status, exact hash and private artifact. Never
 // overwrite existing verified records or a cancelled/different job, even when
 // cron and two callbacks race. The deterministic event key prevents duplicates.
 const [update]=await env.DB.batch([
  env.DB.prepare(`UPDATE jobs SET status='verified',detail=CASE WHEN status='verified' THEN detail ELSE ? END,run_url=?,apk_sha256=?,artifact_url=?,apk_url=NULL,stopped_step=NULL,repeated_error=NULL
   WHERE id=? AND diagnostic=0 AND green_gate_required=1 AND cancel_requested_at IS NULL AND (run_url IS NULL OR run_url=?) AND (apk_sha256 IS NULL OR apk_sha256=?) AND (artifact_url IS NULL OR artifact_url=?)
   AND (status IN ('queued','dispatching','dispatched','running','static_pass') OR (status='verified' AND (apk_sha256 IS NULL OR artifact_url IS NULL)) OR (status='partial_blocked' AND stopped_step='green_gate' AND first_error_fingerprint IS NULL AND detail LIKE 'Yeşil APK kapısı doğrulanmadı:%'))
   AND NOT EXISTS(SELECT 1 FROM jobs other WHERE other.run_url=? AND other.id<>?)`).bind(b.detail,b.run_url,sha,artifact,b.id,b.run_url,sha,artifact,b.run_url,b.id),
  env.DB.prepare("INSERT OR IGNORE INTO job_events(job_id,event_key,status,detail,progress_json) SELECT id,?,'verified',detail,'null' FROM jobs WHERE id=? AND status='verified' AND run_url=? AND apk_sha256=? AND artifact_url=? AND cancel_requested_at IS NULL AND changes()=1").bind('report:'+key,b.id,b.run_url,sha,artifact)
 ]);
 const current=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(b.id).first();
 if(!same(current,b.run_url,sha,artifact))return conflict(json);
 let result;
 if(gameplay){
  if(current.gameplay_summary_attempt===attempt)result=current.gameplay_summary_json===JSON.stringify(gameplay)?'existing':'not_stored';
  else if(current.gameplay_summary_attempt==null)result=await storeGameplaySummary(env,b.id,b.run_url,gameplay);
  else result='not_stored';
 }
 return accepted(update.meta.changes?1:0,!update.meta.changes,result);
}
