// Persistent, revocable owner sessions. Raw panel key is never stored in the browser or D1.
const NAME='__Host-gda_session';
const AGE=30*24*60*60;
const RENEW=7*24*60*60*1000;
const enc=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const valid=/^[a-f0-9]{64}$/;
function cookie(token='',age=0){return NAME+'='+token+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Strict';}
const result=(body,status=200,setCookie)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-GDA-Response':'1',...(setCookie?{'Set-Cookie':setCookie}:{})}});
export function samePanelOrigin(request){
 const origin=request.headers.get('Origin');
 if(!origin)return false;
 return origin===new URL(request.url).origin||origin==='https://game-dev-agent.pages.dev';
}
function getToken(request){
 const header=request.headers.get('Cookie')||'';
 if(header.length>8192)return null;
 const parts=header.split(';').map(v=>v.trim()).filter(v=>v.startsWith(NAME+'='));
 if(parts.length!==1)return null;
 const token=parts[0].slice(NAME.length+1);
 return valid.test(token)?token:null;
}
async function lookupKey(secret,token){
 // HMAC binds all sessions to the active panel credential; key rotation invalidates old cookies.
 const k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await crypto.subtle.sign('HMAC',k,enc.encode('gda-panel-session-v1:'+token)));
}
async function lookup(request,env,now){
 const token=getToken(request);if(!token||!env.PANEL_TOKEN)return null;
 const id=await lookupKey(env.PANEL_TOKEN,token);
 const row=await env.DB.prepare('SELECT expires_at FROM panel_sessions WHERE id_hash=? AND expires_at>?').bind(id,now).first();
 return row?{id,token,expires:row.expires_at}:null;
}
export async function hasPanelSession(request,env,now=Date.now()){
 if(!['GET','HEAD'].includes(request.method)&&!samePanelOrigin(request))return false;
 return !!await lookup(request,env,now);
}
export async function startPanelSession(request,env,authorized,now=Date.now()){
 if(!samePanelOrigin(request))return result({error:'Giriş kaynağı doğrulanamadı'},403);
 if(/; wv\)\s/i.test(request.headers.get('User-Agent')||''))return result({error:'Android uygulamasında güvenli saklama seçeneğiyle giriş yapın'},409);
 if(!await authorized(request,env.PANEL_TOKEN))return result({error:'Geçersiz erişim anahtarı'},401);
 const token=hex(crypto.getRandomValues(new Uint8Array(32))),id=await lookupKey(env.PANEL_TOKEN,token);
 const previous=await lookup(request,env,now);
 const statements=[
  env.DB.prepare('DELETE FROM panel_sessions WHERE expires_at<=?').bind(now),
  ...(previous?[env.DB.prepare('DELETE FROM panel_sessions WHERE id_hash=?').bind(previous.id)]:[]),
  env.DB.prepare('INSERT INTO panel_sessions(id_hash,created_at,expires_at) VALUES(?,?,?)').bind(id,now,now+AGE*1000)
 ];
 await env.DB.batch(statements);
 return result({authenticated:true,remembered:true},200,cookie(token,AGE));
}
export async function getPanelSession(request,env,now=Date.now()){
 const session=await lookup(request,env,now);
 if(!session)return result({authenticated:false},401,getToken(request)?cookie():undefined);
 // A returning active user renews near expiry only, not on every API request.
 if(session.expires-now<RENEW){
  const updated=await env.DB.prepare('UPDATE panel_sessions SET expires_at=? WHERE id_hash=? AND expires_at>?').bind(now+AGE*1000,session.id,now).run();
  if(!updated.meta?.changes)return result({authenticated:false},401,cookie());
  return result({authenticated:true,remembered:true},200,cookie(session.token,AGE));
 }
 return result({authenticated:true,remembered:true});
}
export async function endPanelSession(request,env,now=Date.now()){
 if(!samePanelOrigin(request))return result({error:'Çıkış kaynağı doğrulanamadı'},403);
 const session=await lookup(request,env,now);
 if(session)await env.DB.prepare('DELETE FROM panel_sessions WHERE id_hash=?').bind(session.id).run();
 return result({authenticated:false},200,cookie());
}
