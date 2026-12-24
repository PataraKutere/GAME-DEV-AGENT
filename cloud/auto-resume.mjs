// Only explicitly opted-in new missions may resume in the background.
// No paid provider, no automatic restart of an old/failed/cancelled job,
// no duplicate dispatch after an ambiguous response.
import {requestProviderReadiness} from './provider-readiness.mjs';
import {TEMPLATE_CREATOR_3D} from './template-profile.mjs';
export const AUTO_BUDGET=2;
export const AUTO_WINDOW_MS=24*60*60*1000;
export const AUTO_PAUSE_MS=15*60*1000;
export const LOCAL_CHECKPOINT_PAUSE_MS=60*1000;
export const resumeDelay=reason=>reason==='local_cpu_budget'?LOCAL_CHECKPOINT_PAUSE_MS:AUTO_PAUSE_MS;
const PROBE_INTERVAL_MS=2*60*60*1000;
const REMOTE_FRESH_MS=30*60*1000;
const kinds=new Set(['local_cpu_budget','free_model_budget','remote_quota','unknown']);
export function quotaKind(s){return kinds.has(s)?s:'unknown';}
export function autoPreference(enabled,now=Date.now()){return enabled===true?[AUTO_BUDGET,now+AUTO_WINDOW_MS]:[0,null];}
export async function markWaitingQuota(env,id,reason,now=Date.now()){
 // Signed late callbacks may improve an earlier sync-only unknown reason,
 // but never reset the existing deadline or extend original opt-in.
 await env.DB.prepare("UPDATE jobs SET quota_reason=CASE WHEN ?='unknown' THEN COALESCE(quota_reason,'unknown') ELSE ? END,quota_deferred_at=COALESCE(quota_deferred_at,?),auto_resume_due_at=CASE WHEN auto_resume_budget>0 AND auto_resume_until>? THEN COALESCE(auto_resume_due_at,?) ELSE auto_resume_due_at END WHERE id=? AND status='waiting_quota' AND cancel_requested_at IS NULL").bind(quotaKind(reason),quotaKind(reason),now,now,now+resumeDelay(quotaKind(reason)),id).run();
}
async function note(env,row,detail,due,budget=null){
 await env.DB.prepare("UPDATE jobs SET auto_resume_detail=?,auto_resume_due_at=?,auto_resume_budget=COALESCE(?,auto_resume_budget) WHERE id=? AND status='waiting_quota' AND cancel_requested_at IS NULL AND recovered_by IS NULL").bind(detail,due,budget,row.id).run();
}
function positiveFresh(row,readiness,now){
 if(!readiness)return false;
 let data;try{data=JSON.parse(readiness.details)}catch{return false;}
 const checked=Date.parse(String(readiness.checked_at).replace(' ','T')+'Z');
 return Number.isFinite(checked)&&checked>=row.quota_deferred_at&&checked<=now&&now-checked<=REMOTE_FRESH_MS&&data.openrouter?.state==='known'&&Number.isInteger(data.openrouter.remaining)&&data.openrouter.remaining>=2;
}
async function githubIdle(env,gh){
 for(const status of ['queued','in_progress']){
  const r=await gh(env,'/actions/workflows/develop.yml/runs?event=workflow_dispatch&status='+status+'&per_page=1');
  if(!r.ok)return false;
  const body=await r.json();
  if(!Number.isSafeInteger(body.total_count)||body.total_count!==0||!Array.isArray(body.workflow_runs)||body.workflow_runs.length!==0)return false;
 }
 return true;
}
export async function processAutoResume(env,gh,resume,now=Date.now()){
 const row=await env.DB.prepare("SELECT * FROM jobs WHERE diagnostic=0 AND status='waiting_quota' AND auto_resume_budget>0 AND auto_resume_until>? AND auto_resume_due_at<=? AND recovered_by IS NULL AND cancel_requested_at IS NULL AND quota_deferred_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM job_resume_requests r WHERE r.job_id=jobs.id) ORDER BY auto_resume_due_at,created LIMIT 1").bind(now,now).first();
 if(!row)return {state:'none'};
 const delay=now+AUTO_PAUSE_MS;
 // Atomic due-time lease. Concurrent cron and manual requests cannot create
 // a second continuation; resumeQuotaJob also claims recovered_by atomically.
 const leased=await env.DB.prepare("UPDATE jobs SET auto_resume_due_at=? WHERE id=? AND status='waiting_quota' AND auto_resume_budget>0 AND auto_resume_until>? AND auto_resume_due_at<=? AND recovered_by IS NULL AND cancel_requested_at IS NULL").bind(delay,row.id,now,now).run();
 if(!leased.meta.changes)return {state:'leased'};
 try{
  if(row.quota_reason!=='local_cpu_budget'){
   const readiness=await env.DB.prepare('SELECT checked_at,details FROM provider_readiness WHERE id=1').first();
   if(!positiveFresh(row,readiness,now)){
    await note(env,row,'Ücretsiz uzak kota henüz doğrulanmadı; yeni üretim başlatılmadı.',now+30*60*1000);
    await requestProviderReadiness(env,gh,PROBE_INTERVAL_MS);
    return {state:'waiting_free_budget'};
   }
  }
  // Avoid replacing a user's pending Actions run in the single concurrency group.
  // Unknown provider/Actions state is not permission to start more work.
  const active=await env.DB.prepare("SELECT id FROM jobs WHERE diagnostic=0 AND status IN ('queued','dispatching','dispatched','running','static_pass','cancel_requested') AND dispatch_phase IN ('ready','sending','sent') AND created>=datetime('now','-7 hours') LIMIT 1").first();
  if(active||!await githubIdle(env,gh)){
   await note(env,row,'GitHub başka bir görev çalıştırıyor veya durumu doğrulanamıyor; bekleniyor.',now+resumeDelay(row.quota_reason));
   return {state:'busy'};
  }
  const fresh=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(row.id).first();
  if(!fresh||fresh.cancel_requested_at!=null||fresh.status!=='waiting_quota'||fresh.recovered_by||fresh.auto_resume_budget<1||fresh.auto_resume_until<=now)return {state:'changed'};
  const id=crypto.randomUUID();
  const result=await resume(env,fresh,{request_id:id},true);
  const body=await result.json();
  if(result.ok&&body.dispatched===true)return {state:'resumed',id};
  const current=await env.DB.prepare('SELECT recovered_by FROM jobs WHERE id=?').bind(row.id).first();
  if(current?.recovered_by)return {state:'dispatch_uncertain',id:current.recovered_by};
  if(body.busy===true){await note(env,row,'Bir kullanıcı görevi başlatıldı; otomatik devam sırada kalıyor.',now+resumeDelay(row.quota_reason));return {state:'busy'};}
  if(result.status===409||result.status===400){
   await note(env,row,'Otomatik devam için kesin kaynak veya durum doğrulanamadı; otomatik deneme durduruldu.',null,0);
   return {state:'blocked'};
  }
  await note(env,row,'Devam isteği bağlantısı doğrulanamadı; daha sonra tekrar denetlenecek.',now+30*60*1000);
  return {state:'retry_later'};
 }catch{
  await note(env,row,'Devam denetimi geçici olarak başarısız; yeni çalışma durumu belirsiz.',now+30*60*1000);
  return {state:'retry_later'};
 }
}

// Only new, explicitly opted-in Creator3D generation failures may consume the
// same bounded continuation budget. Exact code/mission proof is performed by
// resumeFailedGeneration and the trusted workflow before requesting a model.
export function creatorRecoveryEligible(row){
 if(!row||row.diagnostic!==0||row.engine!=='godot'||row.status!=='partial_blocked'||row.stopped_step!=='generate'||row.cancel_requested_at!=null||row.quota_report_run!=null||Number(row.repeated_error)===1||row.recovered_by||!['runtime','unknown','gdscript_parse','missing_resource','toolchain','network','timeout',null,undefined].includes(row.error_kind)||row.error_template_version!==TEMPLATE_CREATOR_3D||!(/^[a-f0-9]{64}$/).test(row.error_scope||''))return false;
 let s;try{s=JSON.parse(row.dispatch_inputs_json||'null')}catch{return false;}
 return s?.engine==='godot'&&s.template_profile==='creator3d'&&s.template_version===TEMPLATE_CREATOR_3D&&typeof s.idea==='string'&&!!s.idea.trim()&&!/lost\s+station/i.test(row.idea||'')&&!/lost\s+station/i.test(s.idea);
}
const creatorPredicate="diagnostic=0 AND engine='godot' AND status='partial_blocked' AND stopped_step='generate' AND error_template_version=? AND length(error_scope)=64 AND COALESCE(repeated_error,0)=0 AND (error_kind IS NULL OR error_kind IN ('runtime','unknown','gdscript_parse','missing_resource','toolchain','network','timeout')) AND quota_report_run IS NULL AND recovered_by IS NULL AND cancel_requested_at IS NULL AND auto_resume_budget>0 AND auto_resume_until>? AND COALESCE(auto_resume_due_at,0)<=?";
async function creatorNote(env,row,detail,due,budget=null){
 await env.DB.prepare("UPDATE jobs SET auto_resume_detail=?,auto_resume_due_at=?,auto_resume_budget=COALESCE(?,auto_resume_budget) WHERE id=? AND status='partial_blocked' AND error_template_version=? AND cancel_requested_at IS NULL AND recovered_by IS NULL").bind(detail,due,budget,row.id,TEMPLATE_CREATOR_3D).run();
}
export async function processAutoFailedGeneration(env,gh,resume,now=Date.now()){
 const row=await env.DB.prepare("SELECT * FROM jobs WHERE "+creatorPredicate+" AND NOT EXISTS(SELECT 1 FROM job_resume_requests r WHERE r.job_id=jobs.id) ORDER BY COALESCE(auto_resume_due_at,0),created LIMIT 1").bind(TEMPLATE_CREATOR_3D,now,now).first();
 if(!row)return {state:'none'};
 if(!creatorRecoveryEligible(row)){await creatorNote(env,row,'Otomatik kod devamı için özgün Creator3D kapsamı doğrulanmadı.',null,0);return {state:'blocked'};}
 const delay=now+AUTO_PAUSE_MS;
 const leased=await env.DB.prepare("UPDATE jobs SET auto_resume_due_at=? WHERE id=? AND "+creatorPredicate).bind(delay,row.id,TEMPLATE_CREATOR_3D,now,now).run();
 if(!leased.meta.changes)return {state:'leased'};
 try{
  // Check current Actions and D1 activity before consuming the retry budget.
  const active=await env.DB.prepare("SELECT id FROM jobs WHERE diagnostic=0 AND status IN ('queued','dispatching','dispatched','running','static_pass','cancel_requested') AND dispatch_phase IN ('ready','sending','sent') AND created>=datetime('now','-7 hours') LIMIT 1").first();
  if(active||!await githubIdle(env,gh)){await creatorNote(env,row,'Başka görev çalışıyor veya GitHub boşluğu doğrulanamıyor; bekleniyor.',delay);return {state:'busy'};}
  const fresh=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(row.id).first();
  if(!creatorRecoveryEligible(fresh)||fresh.auto_resume_budget<1||fresh.auto_resume_until<=now||fresh.auto_resume_due_at!==delay)return {state:'changed'};
  const id=crypto.randomUUID(),result=await resume(env,fresh,{request_id:id},true),body=await result.json();
  if(result.ok&&body.dispatched===true)return {state:'resumed',id};
  const current=await env.DB.prepare('SELECT recovered_by FROM jobs WHERE id=?').bind(row.id).first();
  if(current?.recovered_by)return {state:'dispatch_uncertain',id:current.recovered_by};
  if(body.busy===true){await creatorNote(env,row,'Başka kullanıcı işi başladı; otomatik kod devamı bekliyor.',delay);return {state:'busy'};}
  if(result.status===409||result.status===400){
   await creatorNote(env,row,'Kesin güvenli kod kaynağı veya durum doğrulanmadı; otomatik devam durduruldu.',null,0);return {state:'blocked'};
  }
  await creatorNote(env,row,'Kesin kaynak denetimi geçici olarak erişilemiyor; daha sonra denetlenecek.',now+30*60*1000);return {state:'retry_later'};
 }catch{
  const current=await env.DB.prepare('SELECT recovered_by FROM jobs WHERE id=?').bind(row.id).first();
  if(current?.recovered_by)return {state:'dispatch_uncertain',id:current.recovered_by};
  await creatorNote(env,row,'Otomatik kod devamı denetimi geçici olarak başarısız.',now+30*60*1000);return {state:'retry_later'};
 }
}


// The archived report is trusted only after ZIP identity/scope verification.
// Match the exact pre-planning checkpoint, never discard earlier code receipts.
export function creatorPlannerCheckpoint(pending,mission,report){
 const batch=pending?.batch,completed=pending?.completed;
 const count=typeof mission?.exact==='string'?mission.exact.split(/\r\n|\n|\r/).filter(line=>/^\s*(?:[-*•]|[0-9]+[.)])\s+/.test(line)).length:-1;
 const total=count<0||count>32?0:count<=6?1:Math.ceil(count/4);
 if(pending?.schema!==2||!Array.isArray(pending.tasks)||pending.tasks.length||!Array.isArray(pending.depths)||pending.depths.length||!Array.isArray(completed)||completed.length>64||completed.some(r=>!['static_pass','split','pipeline_pending'].includes(r?.status))||
    !Number.isInteger(pending.split_budget)||pending.split_budget<0||pending.split_budget>5||pending.compact_first||
    !batch||Object.keys(batch).length!==3||batch.needs_plan!==true||!Number.isInteger(batch.index)||batch.index<0||batch.index>=total||batch.total!==total)return false;
 if(report===null)return !completed.length&&batch.index===0&&pending.split_budget===5&&!(pending.dependency_moves?.length)&&pending.tree===mission.initial_tree;
 const last=Array.isArray(report)?report.at(-1):null;
 return last?.stage==='planner'&&last.status==='failed'&&last.batch===batch.index+1&&typeof last.error==='string'&&last.error.length>0&&JSON.stringify(report.slice(0,-1))===JSON.stringify(completed);
}


// Only verified additional static source commits renew continuation capacity.
// A replay, zero progress or missing parent observation spends one retry.
export function progressResumePolicy(row,parent,currentCompleted,now=Date.now()){
 const budget=Number(row?.auto_resume_budget),until=Number(row?.auto_resume_until);
 let prior=0;
 if(row?.parent_job_id){
  if(!parent||parent.id!==row.parent_job_id||parent.recovered_by!==row.id||!['resume_tasks','resume_failed'].includes(row.resume_mode))return {budget:Math.max(0,budget-1),until,progress:false};
  try{prior=JSON.parse(parent.agent_progress_json||'null')?.completed;}catch{return {budget:Math.max(0,budget-1),until,progress:false};}
 }
 const progress=Number.isInteger(currentCompleted)&&currentCompleted>=1&&currentCompleted<=64&&Number.isInteger(prior)&&prior>=0&&prior<currentCompleted&&budget>0&&until>now;
 return progress?{budget:AUTO_BUDGET,until:now+AUTO_WINDOW_MS,progress:true}:{budget:Math.max(0,budget-1),until,progress:false};
}
