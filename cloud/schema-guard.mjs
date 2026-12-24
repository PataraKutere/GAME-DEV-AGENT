// Do not mutate user data or dispatch while the additive D1 contract is missing.
// The marker is installed only after its corresponding tables/columns exist.
export const REQUIRED_SCHEMA_VERSION=16;
export const SCHEMA_ERROR={code:'SCHEMA_MISMATCH',error:'SCHEMA_MISMATCH: Bakım kilidi etkin; görev ve otomatik devam durduruldu.'};
export async function schemaReady(env){
 try{
  // LIMIT 0 forces SQLite to resolve every required name but reads no user rows.
  const marker=await env.DB.prepare(`SELECT version FROM gda_schema_version WHERE id=1
    AND NOT EXISTS (SELECT id, diagnostic, dispatch_phase, cancel_requested_at, auto_resume_budget, first_error_fingerprint, error_run_attempt, apk_sha256, repeated_error, error_template_version, error_scope FROM jobs LIMIT 0)
    AND NOT EXISTS (SELECT run_id,run_attempt,job_id,apk_sha256,apk_bytes,artifact_id FROM green_apk_gates LIMIT 0)
    AND NOT EXISTS (SELECT engine,template_version,scope,fingerprint,first_job_id,first_run_id,first_run_attempt,stopped_step,error_kind,first_seen_at FROM build_error_memory_v2 LIMIT 0)
    AND NOT EXISTS (SELECT job_id,run_id,run_attempt,completed_at,first_pass,early_stop,repairs FROM job_quality_metrics LIMIT 0)`).first();
  return marker?.version===REQUIRED_SCHEMA_VERSION;
 }catch{return false;}
}
export function routeMayWrite(path,method){
 if(!path.startsWith('/api/'))return false;
 return !['GET','HEAD','OPTIONS'].includes(method)||['/api/session','/api/green/latest','/api/green3d/latest','/api/acceptance/latest'].includes(path);
}
