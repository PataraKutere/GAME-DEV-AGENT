import {panel} from './panel.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const engines=new Set(['canvas','three','godot']);
const repo='PataraKutere/GAME-DEV-AGENT';
const apiRoot='https://api.github.com/repos/'+repo;
const runBase='https://github.com/'+repo+'/actions/runs/';
const apkBase='https://github.com/'+repo+'/releases/download/';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const runId=/^\d{1,20}$/;
const projectId=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const branchPattern=/^[A-Za-z0-9][A-Za-z0-9_.\/-]{0,120}$/;
const terminal=new Set(['verified','failed','cancelled']);
const stages={queued:0,dispatching:0,dispatched:1,running:2,static_pass:3,verified:4,failed:4,cancelled:4};
const ghHeaders=env=>({Authorization:'Bearer '+env.GITHUB_TOKEN,'User-Agent':'GameDevAgent','Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'});
const gh=async(env,path,options={})=>fetch(apiRoot+path,{...options,headers:ghHeaders(env),redirect:'error',signal:AbortSignal.timeout(15000)});
const decodeRun=url=>typeof url==='string'&&url.startsWith(runBase)&&runId.test(url.slice(runBase.length))?url.slice(runBase.length):null;
const validSource=(repository,branch)=>typeof repository==='string'&&/^PataraKutere\/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(repository)&&repository!==repo&&typeof branch==='string'&&branchPattern.test(branch)&&!branch.includes('..')&&!branch.includes('//')&&!branch.endsWith('/')&&!branch.endsWith('.')&&!branch.endsWith('.lock');
async function dispatch(env,id,inputs){
 try{
  const r=await gh(env,'/actions/workflows/develop.yml/dispatches',{method:'POST',body:JSON.stringify({ref:'main',inputs:{job_id:id,...inputs}})});
  if(r.ok){await env.DB.prepare("UPDATE jobs SET status='dispatched' WHERE id=? AND status IN ('queued','dispatching')").bind(id).run();return json({id,dispatched:true},201);}
  await env.DB.prepare("UPDATE jobs SET detail=? WHERE id=? AND status IN ('queued','dispatching')").bind('GitHub HTTP '+r.status+' — '+(r.status===403?'Actions yazma iznini veya kota durumunu kontrol et.':'Bağlantıyı denetle.'),id).run();
 }catch{await env.DB.prepare("UPDATE jobs SET detail=? WHERE id=? AND status IN ('queued','dispatching')").bind('GitHub bağlantısı belirsiz; yeniden göndermeden önce çalışma durumunu eşitle.',id).run();}
 return json({id,dispatched:false,error:'Görev kaydedildi ancak GitHub başlatılması doğrulanamadı. Yeniden görev oluşturmadan önce eşitleyin.'},502);
}
async function syncJob(env,id){
 const row=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
 if(!row)return json({error:'Görev bulunamadı'},404);
 if(!env.GITHUB_TOKEN)return json({error:'GitHub bağlantısı yok'},503);
 const now=Date.now();
 // Claim a persistent 30-second lease to bound GitHub traffic across devices.
 const lease=await env.DB.prepare('UPDATE jobs SET synced_at=? WHERE id=? AND (synced_at IS NULL OR synced_at<=?)').bind(now,id,now-30000).run();
 if(!lease.meta.changes)return json({job:row,throttled:true});
 let run;
 const existing=decodeRun(row.run_url);
 if(existing){const r=await gh(env,'/actions/runs/'+existing);if(!r.ok)return json({error:'GitHub HTTP '+r.status+' (çalışma sorgusu)'},502);run=await r.json();}
 else {
  const r=await gh(env,'/actions/workflows/develop.yml/runs?event=workflow_dispatch&per_page=50');if(!r.ok)return json({error:'GitHub HTTP '+r.status+' (çalışma listesi)'},502);
  const runs=(await r.json()).workflow_runs||[];
  const matches=runs.filter(x=>x.display_title==='GDA | '+id);
  if(matches.length!==1)return json({job:row,found:false,ambiguous:matches.length>1});
  run=matches[0];
 }
 const rid=String(run.id);
 if(!runId.test(rid)||run.event!=='workflow_dispatch'||run.display_title!=='GDA | '+id&&existing!==rid)return json({error:'Çalışma kimliği eşleşmedi'},409);
 // Only fixed-repository canonical links are exposed.
 let state=run.status==='completed'?(run.conclusion==='cancelled'?'cancelled':'failed'):run.status==='in_progress'?'running':'dispatched';
 let detail='GitHub: '+run.status+(run.conclusion?' / '+run.conclusion:'');
 let apk=null,artifact=null;
 const jobs=await gh(env,'/actions/runs/'+rid+'/jobs?per_page=50');
 if(!jobs.ok&&run.status==='completed')return json({error:'GitHub HTTP '+jobs.status+' (doğrulama adımları okunamadı)'},502);
 if(jobs.ok){
  const records=(await jobs.json()).jobs||[];
  detail=records.slice(0,12).map(j=>j.name+': '+(j.conclusion||j.status)).join(' · ').slice(0,1000)||detail;
  const generate=records.find(j=>j.name==='generate'),verify=records.find(j=>j.name==='verify'),releaseJob=records.find(j=>j.name==='release');
  if(run.status==='completed'){
   // The report step can fail independently of the generated artifact. Only actual
   // successful generation + verification establish a verified build.
   if(generate?.conclusion==='success'&&verify?.conclusion==='success'){
    state='verified';
    if(releaseJob&&releaseJob.conclusion!=='success'&&releaseJob.conclusion!=='skipped')detail=('Yapı doğrulandı; herkese açık yayın tamamlanmadı · '+detail).slice(0,1000);
   }else if(generate?.conclusion==='cancelled'||verify?.conclusion==='cancelled'||run.conclusion==='cancelled')state='cancelled';
   else state='failed';
  }else if(state==='running'&&generate?.conclusion==='success')state='static_pass';
  if(row.engine==='godot'&&state==='verified'){
   const release=records.find(j=>j.name==='release'&&j.conclusion==='success');
   const attempt=String(run.run_attempt);
   if(records.some(j=>j.name==='verify'&&j.conclusion==='success')){
    const ar=await gh(env,'/actions/runs/'+rid+'/artifacts?per_page=100');
    if(ar.ok){const match=(await ar.json()).artifacts?.find(a=>a.name==='verified-game-build'&&!a.expired&&a.size_in_bytes>0&&runId.test(String(a.id)));if(match)artifact=runBase+rid+'/artifacts/'+match.id;}
   }
   if(release&&runId.test(attempt)){
    const response=await gh(env,'/releases/tags/game-'+rid+'-'+attempt);
    if(response.ok){const data=await response.json();const candidate=apkBase+'game-'+rid+'-'+attempt+'/game-arm64-debug.apk';if((data.assets||[]).some(a=>a.name==='game-arm64-debug.apk'&&a.browser_download_url===candidate&&a.state==='uploaded'&&a.size>0))apk=candidate;}
   }
  }
 }
 await env.DB.prepare('UPDATE jobs SET status=?,detail=?,run_url=?,apk_url=?,artifact_url=? WHERE id=? AND (run_url IS NULL OR run_url=?) AND (status NOT IN (\'verified\',\'failed\',\'cancelled\') OR ? IN (\'verified\',\'failed\',\'cancelled\'))').bind(state,detail,runBase+rid,apk,artifact,id,runBase+rid,state).run();
 return json({job:await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first(),found:true});
}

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
 if(path==='/health'&&method==='GET')return json({service:'game-dev-agent',version:'0.1.5',configured:!!env.PANEL_TOKEN,dispatch:!!env.GITHUB_TOKEN,runner:!!env.RUNNER_TOKEN});
 try{
   if(path==='/api/report'&&method==='POST'){
     if(!await authorized(request,env.RUNNER_TOKEN))return json({error:'Yetkisiz'},401);
     const b=await request.json();
     if(!b||typeof b.id!=='string'||!['running','failed','static_pass','verified'].includes(b.status)||typeof b.detail!=='string'||b.detail.length>1000||typeof b.run_url!=='string'||!/^https:\/\/github\.com\/PataraKutere\/GAME-DEV-AGENT\/actions\/runs\/\d+$/.test(b.run_url))return json({error:'Geçersiz rapor'},400);
     if(!uuid.test(b.id))return json({error:'Geçersiz görev kimliği'},400);
     const acceptable=Object.keys(stages).filter(x=>!terminal.has(x)&&stages[x]<=stages[b.status]);
     // Terminal/replayed reports must not undo progression or mix distinct runs.
     const placeholders=acceptable.map(()=>'?').join(',');
     const r=await env.DB.prepare('UPDATE jobs SET status=?,detail=?,run_url=? WHERE id=? AND (run_url IS NULL OR run_url=?) AND status IN ('+placeholders+')').bind(b.status,b.detail,b.run_url,b.id,b.run_url,...acceptable).run();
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
     if(!b||!engines.has(b.engine)||typeof b.idea!=='string'||b.idea.trim().length<10||b.idea.length>4000)return json({error:'Motor ve 10–4000 karakter talimat gerekli'},400);
     if(!env.GITHUB_TOKEN||!env.RUNNER_TOKEN)return json({error:'GitHub ve Runner bağlantıları yapılandırılmalı; görev başlatılmadı.'},503);
     if(b.project_id!==undefined&&(typeof b.project_id!=='string'||!projectId.test(b.project_id)))return json({error:'Proje kimliği geçersiz'},400);
     const inputs={idea:b.idea.trim(),engine:b.engine,publish_apk:b.engine==='godot'&&b.publish_apk===true?'true':'false'};
     if(b.project_id){const proj=await env.DB.prepare('SELECT * FROM projects WHERE id=?').bind(b.project_id).first();if(!proj)return json({error:'Proje bulunamadı'},404);if(!validSource(proj.repository,proj.branch))return json({error:'Proje kaynağı geçersiz'},400);inputs.repository=proj.repository;inputs.branch=proj.branch;if(proj.memory)inputs.idea+='\n\nKayıtlı proje notları:\n'+proj.memory;}
     const id=crypto.randomUUID();
     await env.DB.prepare('INSERT INTO jobs(id,idea,engine,project_id) VALUES(?,?,?,?)').bind(id,b.idea.trim(),b.engine,b.project_id||null).run();
     return dispatch(env,id,inputs);
   }

   if(path==='/api/projects'&&method==='GET'){const r=await env.DB.prepare('SELECT * FROM projects ORDER BY updated DESC LIMIT 50').all();return json({projects:r.results});}
   if(path==='/api/projects'&&method==='POST'){
     const b=await request.json();
     if(!b||typeof b.id!=='string'||!projectId.test(b.id)||!validSource(b.repository,b.branch)||typeof b.memory!=='string'||b.memory.length>4000)return json({error:'Proje, GitHub deposu, dal ve en çok 4000 karakter not gerekli'},400);
     await env.DB.prepare("INSERT INTO projects(id,repository,branch,memory) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET repository=excluded.repository,branch=excluded.branch,memory=excluded.memory,updated=datetime('now')").bind(b.id,b.repository,b.branch,b.memory).run();
     return json({saved:true});
   }
   const jobAction=path.match(/^\/api\/jobs\/([a-f0-9-]+)\/(sync|recover)$/i);
   if(jobAction&&method==='POST'){
    const [,id,action]=jobAction;if(!uuid.test(id))return json({error:'Görev kimliği geçersiz'},400);
    if(action==='sync')return syncJob(env,id);
    if(!env.GITHUB_TOKEN||!env.RUNNER_TOKEN)return json({error:'GitHub ve Runner bağlantısı gerekli'},503);
    const row=await env.DB.prepare('SELECT * FROM jobs WHERE id=?').bind(id).first();
    const rid=decodeRun(row?.run_url);
    if(!row||!rid||!terminal.has(row.status)||row.status==='verified')return json({error:'Sadece tamamlanmış başarısız görevden kaynak kurtarılabilir'},409);
    const r=await gh(env,'/actions/runs/'+rid+'/artifacts?per_page=100');
    if(!r.ok)return json({error:'GitHub HTTP '+r.status+' (kaynak arşivi)'},502);
    if(!(await r.json()).artifacts?.some(a=>a.name==='generated-source'&&!a.expired&&a.size_in_bytes>0))return json({error:'Kurtarılabilir kaynak arşivi bulunamadı veya süresi doldu'},409);
    const next=crypto.randomUUID();
    const [claim]=await env.DB.batch([
        env.DB.prepare("UPDATE jobs SET recovered_by=? WHERE id=? AND recovered_by IS NULL").bind(next,id),
        env.DB.prepare('INSERT INTO jobs(id,idea,engine,project_id,resume_run) SELECT ?,idea,engine,project_id,? FROM jobs WHERE id=? AND recovered_by=?').bind(next,rid,id,next)
    ]);
    if(!claim.meta.changes)return json({error:'Bu görev için kurtarma zaten talep edildi'},409);
    return dispatch(env,next,{idea:row.idea,engine:row.engine,resume_run:rid,publish_apk:'false'});
   }
   return json({error:'Bulunamadı'},404);
 }catch{return json({error:'Sunucu işlemi başarısız'},500);}
}};
