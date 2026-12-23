import {panel} from './panel.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const engines=new Set(['canvas','three','godot']);
async function authorized(request,secret){
 if(!secret)return false;
 const raw=request.headers.get('Authorization')||'';
 const enc=new TextEncoder();
 const a=await crypto.subtle.digest('SHA-256',enc.encode(raw));
 const b=await crypto.subtle.digest('SHA-256',enc.encode('Bearer '+secret));
 let n=0;const aa=new Uint8Array(a),bb=new Uint8Array(b);for(let i=0;i<aa.length;i++)n|=aa[i]^bb[i];return n===0;
}
export default {async fetch(request,env){
 const path=new URL(request.url).pathname,method=request.method;
 if(path==='/'&&method==='GET')return new Response(panel,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
 if(path==='/health'&&method==='GET')return json({service:'game-dev-agent',version:'0.1.4',configured:!!env.PANEL_TOKEN,dispatch:!!env.GITHUB_TOKEN,runner:!!env.RUNNER_TOKEN});
 try{
   if(path==='/api/report'&&method==='POST'){
     if(!await authorized(request,env.RUNNER_TOKEN))return json({error:'Yetkisiz'},401);
     const b=await request.json();
     if(typeof b.id!=='string'||!['running','failed','static_pass','verified'].includes(b.status)||typeof b.detail!=='string'||b.detail.length>1000||typeof b.run_url!=='string'||!/^https:\/\/github\.com\/PataraKutere\/GAME-DEV-AGENT\/actions\/runs\/\d+$/.test(b.run_url))return json({error:'Geçersiz rapor'},400);
     const r=await env.DB.prepare('UPDATE jobs SET status=?,detail=?,run_url=? WHERE id=?').bind(b.status,b.detail,b.run_url,b.id).run();
     return json({updated:r.meta.changes});
   }
   if(!path.startsWith('/api/'))return json({error:'Bulunamadı'},404);
   if(!env.PANEL_TOKEN)return json({error:'Cloudflare üzerinden PANEL_TOKEN ayarlanmalı.'},503);
   if(!await authorized(request,env.PANEL_TOKEN))return json({error:'Geçersiz anahtar'},401);
   if(path==='/api/summary'&&method==='GET'){
     const r=await env.DB.prepare('SELECT status, COUNT(*) AS count FROM jobs GROUP BY status').all();
     return json({counts:r.results});
   }
   if(path==='/api/jobs'&&method==='GET'){const r=await env.DB.prepare('SELECT * FROM jobs ORDER BY created DESC LIMIT 50').all();return json({jobs:r.results});}
   if(path==='/api/jobs'&&method==='POST'){
     const raw=await request.text();if(raw.length>8000)return json({error:'Talimat çok uzun'},413);
     let b;try{b=JSON.parse(raw)}catch{return json({error:'Geçersiz JSON'},400);}
     if(!engines.has(b.engine)||typeof b.idea!=='string'||b.idea.trim().length<10||b.idea.length>4000)return json({error:'Motor ve 10–4000 karakter talimat gerekli'},400);
     if(!env.GITHUB_TOKEN||!env.RUNNER_TOKEN)return json({error:'GitHub ve Runner bağlantıları yapılandırılmalı; görev başlatılmadı.'},503);
     const id=crypto.randomUUID();
     await env.DB.prepare('INSERT INTO jobs(id,idea,engine) VALUES(?,?,?)').bind(id,b.idea.trim(),b.engine).run();
     if(env.GITHUB_TOKEN){
       const r=await fetch('https://api.github.com/repos/PataraKutere/GAME-DEV-AGENT/actions/workflows/develop.yml/dispatches',{method:'POST',headers:{Authorization:'Bearer '+env.GITHUB_TOKEN,'User-Agent':'GameDevAgent','Accept':'application/vnd.github+json','Content-Type':'application/json'},body:JSON.stringify({ref:'main',inputs:{job_id:id,idea:b.idea.trim(),engine:b.engine}})});
       if(r.ok){await env.DB.prepare("UPDATE jobs SET status='dispatched' WHERE id=? AND status='queued'").bind(id).run();return json({id,dispatched:true},201);}
       await env.DB.prepare('UPDATE jobs SET detail=? WHERE id=?').bind('GitHub HTTP '+r.status,id).run();
     }
     return json({id,dispatched:false,error:'Görev kaydedildi ancak GitHub başlatılamadı.'},502);
   }
   return json({error:'Bulunamadı'},404);
 }catch{return json({error:'Sunucu işlemi başarısız'},500);}
}};
