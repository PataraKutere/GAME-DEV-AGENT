import {isOidcEnabled,verifyArtifactProbeOidc} from './github-auth.mjs';
import {streamVerifiedArtifact} from './artifact-delivery.mjs';
const json=(error,status)=>Response.json({error},{status,headers:{'Cache-Control':'no-store','X-GDA-Response':'1'}});
const id=x=>/^\d{1,20}$/.test(String(x));
export async function handleArtifactProbe(request,env,gh,stream=streamVerifiedArtifact,verify=verifyArtifactProbeOidc){
 if(!isOidcEnabled(env))return json('OIDC kapalı',503);
 const raw=request.headers.get('Authorization')||'';
 if(!raw.startsWith('OIDC ')||raw.length>16005)return json('OIDC kimliği gerekli',401);
 // Small diagnostic body; never interpret a caller-controlled artifact ID or URL.
 let data;try{
  const reader=request.body?.getReader();if(!reader)return json('Eksik istek',400);
  let size=0,parts=[];try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>512){await reader.cancel();return json('İstek çok uzun',400);}parts.push(value);}}finally{reader.releaseLock();}
  const all=new Uint8Array(size);let n=0;for(const p of parts){all.set(p,n);n+=p.length;}data=JSON.parse(new TextDecoder().decode(all));
 }catch{return json('Geçersiz istek',400);}
 if(!data||Object.keys(data).length!==1||typeof data.run_id!=='string'||!id(data.run_id))return json('Geçersiz istek',400);
 if(!await verify(raw.slice(5),data.run_id))return json('OIDC kimliği geçersiz',401);
 try{
  // Only the fixed repository's previously recovered, verification-only build.
  const runs=await gh(env,'/actions/workflows/partial-android.yml/runs?status=success&per_page=10');
  if(!runs.ok)return json('Kurtarılmış doğrulama çalışması okunamadı',502);
  const records=(await runs.json()).workflow_runs||[];
  for(const run of records){
   if(!id(run.id)||run.status!=='completed'||run.conclusion!=='success'||run.path!=='.github/workflows/partial-android.yml')continue;
   const response=await gh(env,'/actions/runs/'+run.id+'/artifacts?per_page=100');
   if(!response.ok)continue;
   const artifacts=(await response.json()).artifacts||[];
   const candidates=artifacts.filter(a=>a.name==='recovered-native-apk'&&!a.expired&&id(a.id)&&Number.isSafeInteger(a.size_in_bytes)&&a.size_in_bytes>0&&a.size_in_bytes<=512*1024*1024&&/^sha256:[a-f0-9]{64}$/.test(a.digest||'')&&(!a.workflow_run||String(a.workflow_run.id)===String(run.id)));
   if(candidates.length!==1)continue;
   const a=candidates[0],zip=await stream(env,String(a.id),a.size_in_bytes);
   if(!zip.ok)return zip;
   const headers=new Headers(zip.headers);headers.set('X-GDA-Artifact-Sha256',a.digest.slice(7));
   return new Response(zip.body,{status:zip.status,headers});
  }
  return json('Canlı denetim için doğrulanmış arşiv bulunamadı',404);
 }catch{return json('Arşiv denetimi başarısız',502);}
}
