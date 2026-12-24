import {isOidcEnabled,verifyDiagnosticOidc} from './github-auth.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-GDA-Response':'1'}});
async function smallBody(request){
 const reader=request.body?.getReader();
 if(!reader)throw Error('Body missing');
 const chunks=[];let size=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>512){await reader.cancel();throw Error('Body too large');}chunks.push(value);}
 }finally{reader.releaseLock();}
 const all=new Uint8Array(size);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.byteLength;}
 return JSON.parse(new TextDecoder().decode(all));
}
export async function handleOidcDiagnostic(request,env,sync,verify=verifyDiagnosticOidc){
 if(!isOidcEnabled(env))return json({error:'OIDC kapalı'},503);
 const raw=request.headers.get('Authorization')||'';
 if(!raw.startsWith('OIDC ')||raw.length>16005)return json({error:'OIDC kimliği gerekli'},401);
 let body;try{body=await smallBody(request);}catch{return json({error:'Geçersiz denetim isteği'},400);}
 if(!body||Object.keys(body).length!==1||typeof body.run_id!=='string'||!/^\d{1,20}$/.test(body.run_id))return json({error:'Geçersiz denetim isteği'},400);
 if(!await verify(raw.slice(5),body.run_id))return json({error:'OIDC kimliği geçersiz'},401);
 // No dispatch, no new task, no private task data. Only existing bounded reconciliation.
 try{
  const result=await sync(env),counts={};
  for(const key of ['checked','failed','matched','unmatched']){const n=result[key]??0;if(!Number.isInteger(n)||n<0||n>2)return json({error:'Denetim sınırı aşıldı'},500);counts[key]=n;}
  return json({oidc:'accepted',sync:counts});
 }catch{return json({error:'Eşitleme denetimi başarısız'},502);}
}
