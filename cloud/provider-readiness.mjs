import {verifyProviderReadinessOidc,isOidcEnabled} from './github-auth.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-GDA-Response':'1','X-Content-Type-Options':'nosniff'}});
const states=new Set(['known','counter_not_reported','not_configured','http_error','network_unavailable','invalid_metadata']);
function fields(value,keys){return value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));}
export function validateReadiness(data){
 if(!fields(data,['run_id','openrouter','alternatives'])||typeof data.run_id!=='string'||!/^\d{1,18}$/.test(data.run_id))return null;
 const q=data.openrouter;
 if(!q||!states.has(q.state))return null;
 if(q.state==='known'){if(!fields(q,['state','remaining'])||!Number.isInteger(q.remaining)||q.remaining<0||q.remaining>1000000000)return null;}
 else if(q.state==='http_error'){if(!fields(q,['state','status'])||!Number.isInteger(q.status)||q.status<400||q.status>599)return null;}
 else if(!fields(q,['state']))return null;
 if(!fields(data.alternatives,['gemini','nvidia']))return null;
 for(const alt of Object.values(data.alternatives)){
  if(!fields(alt,['credential_configured','models_configured','explicit_free_only','eligible_by_config'])||Object.values(alt).some(x=>typeof x!=='boolean')||alt.eligible_by_config!==(alt.credential_configured&&alt.models_configured&&alt.explicit_free_only))return null;
 }
 return {openrouter:q,alternatives:data.alternatives};
}
async function readSmall(request){
 const reader=request.body?.getReader();if(!reader)throw Error('empty');
 const chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048){await reader.cancel();throw Error('oversize');}chunks.push(value);}}finally{reader.releaseLock();}
 const all=new Uint8Array(size);let pos=0;for(const c of chunks){all.set(c,pos);pos+=c.byteLength;}
 return JSON.parse(new TextDecoder().decode(all));
}
export async function saveProviderReadiness(request,env,verify=verifyProviderReadinessOidc){
 if(!isOidcEnabled(env))return json({error:'OIDC kapalı'},503);
 const auth=request.headers.get('Authorization')||'';if(!auth.startsWith('OIDC ')||auth.length>16005)return json({error:'Yetkisiz'},401);
 let data;try{data=await readSmall(request);}catch{return json({error:'Geçersiz durum'},400);}
 const details=validateReadiness(data);if(!details)return json({error:'Geçersiz durum'},400);
 if(!await verify(auth.slice(5),data.run_id))return json({error:'Yetkisiz'},401);
 await env.DB.prepare("INSERT INTO provider_readiness(id,run_id,checked_at,details) VALUES(1,?,datetime('now'),?) ON CONFLICT(id) DO UPDATE SET run_id=excluded.run_id,checked_at=excluded.checked_at,details=excluded.details WHERE CAST(excluded.run_id AS INTEGER)>=CAST(provider_readiness.run_id AS INTEGER)").bind(data.run_id,JSON.stringify(details)).run();
 return json({saved:true});
}
export async function getProviderReadiness(env){
 const row=await env.DB.prepare('SELECT run_id,checked_at,details FROM provider_readiness WHERE id=1').first();
 if(!row)return json({available:false});
 return json({available:true,checked_at:row.checked_at,run_id:row.run_id,...JSON.parse(row.details)});
}

// Owner explicitly clicks the check. No cron or AI generation is attached to this endpoint.
export async function requestProviderReadiness(env,gh,minInterval=60000){
 const now=Date.now();
 const result=await env.DB.prepare('INSERT INTO provider_readiness_requests(id,requested_at) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET requested_at=excluded.requested_at WHERE requested_at<=?').bind(now,now-Math.max(60000,minInterval)).run();
 if(!result.meta?.changes)return json({requested:false,already_requested:true},202);
 try{
  const response=await gh(env,'/actions/workflows/quota-check.yml/dispatches',{method:'POST',body:JSON.stringify({ref:'main'})});
  if(!response.ok)return json({error:'Kota denetimi başlatılamadı',github_http:response.status},502);
  return json({requested:true},202);
 }catch{return json({error:'Kota denetimi bağlantısı doğrulanamadı'},502);}
}
