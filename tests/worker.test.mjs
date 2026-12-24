import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cloud/worker.mjs';
const rows=[];
const DB={prepare(sql){return {args:[],bind(...x){this.args=x;return this;},async run(){if(sql.startsWith('INSERT'))rows.push({id:this.args[0],idea:this.args[1],engine:this.args[2],status:'queued'});return {meta:{changes:1}}},async all(){return {results:rows}},async first(){return sql.includes('gda_schema_version')?{version:16}:null}}}};
const env={DB,PANEL_TOKEN:'test'};
const req=(path,method='GET',body,auth='test')=>new Request('https://unit.test'+path,{method,headers:{Authorization:'Bearer '+auth},...(body?{body:JSON.stringify(body)}:{})});
test('health and UI',async()=>{assert.equal((await worker.fetch(req('/health'),env)).status,200);assert.match(await (await worker.fetch(req('/'),env)).text(),/DemirGame/);});
test('locked if no secret',async()=>assert.equal((await worker.fetch(req('/api/jobs'),{DB})).status,503));
test('unauthorized',async()=>assert.equal((await worker.fetch(req('/api/jobs','GET',null,'wrong'),env)).status,401));
test('missing runner or github rejects without inserting',async()=>{const r=await worker.fetch(req('/api/jobs','POST',{idea:'Build an original game',engine:'canvas'}),env);assert.equal(r.status,503);assert.equal(rows.length,0);});
test('configured dispatch then list',async(t)=>{t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:204}));const r=await worker.fetch(req('/api/jobs','POST',{idea:'Build an original game',engine:'canvas'}),{...env,GITHUB_TOKEN:'fake',RUNNER_TOKEN:'fake-runner'});assert.equal(r.status,201);assert.equal((await r.json()).dispatched,true);assert.equal((await (await worker.fetch(req('/api/jobs'),env)).json()).jobs.length,1);});
test('invalid engine',async()=>assert.equal((await worker.fetch(req('/api/jobs','POST',{idea:'Build an original game',engine:'bad'}),env)).status,400));
test('callback requires independent secret',async()=>assert.equal((await worker.fetch(req('/api/report','POST',{}),env)).status,401));

// In-memory SQLite emulates the D1 statement/batch interface on actual SQL.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
const ghRepo='https://api.github.com/repos/PataraKutere/GAME-DEV-AGENT';
const uiRun='https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/';
function withoutErrorContext(inputs){
 const {known_error_fingerprints,...rest}=inputs;
 const ctx=JSON.parse(known_error_fingerprints);
 assert.equal(ctx.schema,2);assert.match(ctx.template_version,/^[a-f0-9]{64}$/);assert.match(ctx.scope,/^[a-f0-9]{64}$/);assert.ok(Array.isArray(ctx.entries));
 return rest;
}
function realistic(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../cloud/schema.sql',import.meta.url),'utf8'));
 const DB={prepare(statement){let args=[];return {bind(...v){args=v;return this},async run(){return {meta:{changes:sql.prepare(statement).run(...args).changes}}},async all(){return {results:sql.prepare(statement).all(...args)}},async first(){return sql.prepare(statement).get(...args)??null}}},async batch(statements){sql.exec('BEGIN');try{const result=[];for(const statement of statements)result.push(await statement.run());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 return {sql,env:{PANEL_TOKEN:'test',GITHUB_TOKEN:'fake-gh',RUNNER_TOKEN:'runner',DB}};
}
test('migration upgrades existing jobs without deleting data',()=>{const sql=new DatabaseSync(':memory:');sql.exec("CREATE TABLE jobs(id TEXT PRIMARY KEY,idea TEXT,engine TEXT,status TEXT,created TEXT,run_url TEXT,detail TEXT); INSERT INTO jobs(id,idea,engine,status) VALUES('saved','original','godot','verified')");sql.exec(readFileSync(new URL('../cloud/migrations/0002-job-progress.sql',import.meta.url),'utf8'));const row=sql.prepare('SELECT * FROM jobs').get();assert.equal(row.status,'verified');assert.equal(row.idea,'original');assert.equal(row.artifact_url,null);assert.ok(sql.prepare("SELECT name FROM sqlite_master WHERE name='projects'").get());});
test('authenticated project memory supplies source without public release by default',async(t)=>{
 const {env,sql}=realistic();
 const store=await worker.fetch(req('/api/projects','POST',{id:'iron',repository:'PataraKutere/IRON-KINGDOM',branch:'main',memory:'Preserve offline Vulkan and save data.'}),env);assert.equal(store.status,200);
 let input;t.mock.method(globalThis,'fetch',async(url,o)=>{assert.equal(url,ghRepo+'/actions/workflows/develop.yml/dispatches');input=JSON.parse(o.body).inputs;return new Response(null,{status:204})});
 const result=await worker.fetch(req('/api/jobs','POST',{engine:'godot',idea:'Improve a real existing game',project_id:'iron'}),env);assert.equal(result.status,201);assert.equal(input.publish_apk,'false');assert.equal(input.repository,'PataraKutere/IRON-KINGDOM');assert.match(input.idea,/Preserve offline/);assert.equal(sql.prepare('SELECT project_id FROM jobs').get().project_id,'iron');assert.equal((await worker.fetch(req('/api/projects','GET',null,'wrong'),env)).status,401);
});
test('failed 403 dispatch is retained without inventing success; reconciliation blocks missing green receipt',async(t)=>{
 const {env,sql}=realistic();
 let mode='dispatch',id;let calls=0;
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  calls++;assert.ok(url.startsWith(ghRepo));
  if(mode==='dispatch')return new Response('{}',{status:403});
  if(url.includes('/workflows/develop.yml/runs'))return Response.json({workflow_runs:[{id:123,display_title:'GDA | '+id,event:'workflow_dispatch',status:'completed',conclusion:'success',run_attempt:1}]});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success'},{name:'release',conclusion:'skipped'}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[{id:456,name:'verified-game-build',expired:false,size_in_bytes:500}]});
  throw Error('unexpected '+url);
 });
 const r=await worker.fetch(req('/api/jobs','POST',{engine:'godot',idea:'Build a game for me'}),env);assert.equal(r.status,502);id=(await r.json()).id;assert.match(sql.prepare('SELECT detail FROM jobs').get().detail,/403/);
 mode='sync';const s=await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env);assert.equal(s.status,200);const job=(await s.json()).job;assert.equal(job.status,'partial_blocked');assert.equal(job.artifact_url,null);assert.equal(job.apk_url,null);const previous=calls;assert.equal((await (await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env)).json()).throttled,true);assert.equal(calls,previous);
});
test('runner callback cannot roll back completed job, or overwrite another run',async()=>{
 const {env,sql}=realistic();const id=crypto.randomUUID();sql.prepare('INSERT INTO jobs(id,idea,engine) VALUES(?,?,?)').run(id,'test project task','godot');
 const report=(status,run=123)=>worker.fetch(req('/api/report','POST',{id,status,detail:'test',run_url:uiRun+run},'runner'),env);
 assert.equal((await (await report('running')).json()).updated,1);assert.equal((await (await report('verified',777)).json()).updated,0);assert.equal((await (await report('verified')).json()).updated,1);assert.equal((await (await report('running')).json()).updated,0);assert.equal(sql.prepare('SELECT status FROM jobs').get().status,'verified');
});
test('explicit source recovery validates artifact and avoids duplicate dispatch',async(t)=>{
 const {env,sql}=realistic();const id=crypto.randomUUID();sql.prepare('INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,?,?,?)').run(id,'original game task','godot','failed',uiRun+'123');
 let input;let count=0;t.mock.method(globalThis,'fetch',async(url,o)=>{if(url.endsWith('/runs/123'))return Response.json({id:123,event:'workflow_dispatch',status:'completed',display_title:'GDA | '+id});if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[{name:'generated-source',size_in_bytes:50,expired:false}]});count++;input=JSON.parse(o.body).inputs;return new Response(null,{status:204})});
 const recover=await worker.fetch(req('/api/jobs/'+id+'/recover','POST'),env);assert.equal(recover.status,201);assert.equal(input.resume_run,'123');assert.equal(input.publish_apk,'false');assert.equal(sql.prepare('SELECT COUNT(*) AS total FROM jobs').get().total,2);assert.equal((await worker.fetch(req('/api/jobs/'+id+'/recover','POST'),env)).status,409);assert.equal(count,1);
});
test('report callback 403 does not invalidate verified build, but a skipped verify cannot verify',async(t)=>{
 const {env,sql}=realistic();const id=crypto.randomUUID(),rid='127';sql.prepare('INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,?,?,?)').run(id,'test game task','godot','running',uiRun+rid);
 let jobs=[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success'},{name:'release',conclusion:'skipped'},{name:'report',conclusion:'failure'}],artifacts=0,runStatus='completed';
 t.mock.method(globalThis,'fetch',async(url)=>{
  if(url.endsWith('/runs/'+rid))return Response.json({id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+id,status:runStatus,conclusion:'failure',run_attempt:1});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs});
  if(url.endsWith('/artifacts?per_page=100')){artifacts++;return Response.json({artifacts:[{id:999,name:'verified-game-build',expired:false,size_in_bytes:500}]})}
  throw Error('unexpected '+url);
 });
 const sync=async()=>{sql.prepare('UPDATE jobs SET synced_at=NULL WHERE id=?').run(id);const r=await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env);assert.equal(r.status,200);return (await r.json()).job;};
 const first=await sync();assert.equal(first.status,'verified');assert.equal(first.artifact_url,null);assert.equal(first.gate_verified,false);assert.equal(sql.prepare('SELECT artifact_url FROM jobs WHERE id=?').get(id).artifact_url,uiRun+rid+'/artifacts/999');assert.equal(artifacts,1);
 jobs=[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'skipped'},{name:'report',conclusion:'failure'}];
 const second=await sync();assert.equal(second.status,'failed');assert.equal(second.artifact_url,null);assert.equal(artifacts,2);
 sql.prepare("UPDATE jobs SET status='running' WHERE id=?").run(id);runStatus='in_progress';
 const third=await sync();assert.equal(third.status,'static_pass');assert.equal(artifacts,2);
 runStatus='completed';jobs=[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success'},{name:'release',conclusion:'failure'},{name:'report',conclusion:'failure'}];
 const fourth=await sync();assert.equal(fourth.status,'verified');assert.match(fourth.detail,/yayın tamamlanmadı/);assert.equal(fourth.apk_url,null);assert.equal(fourth.artifact_url,null);assert.ok(sql.prepare('SELECT artifact_url FROM jobs WHERE id=?').get(id).artifact_url);
});
test('0003 retains old progress and adds bounded timeline columns',()=>{
 const sql=new DatabaseSync(':memory:');sql.exec("CREATE TABLE jobs(id TEXT PRIMARY KEY,idea TEXT,engine TEXT,status TEXT,created TEXT,run_url TEXT,detail TEXT); INSERT INTO jobs(id,idea,engine,status) VALUES('saved','original','godot','verified')");
 sql.exec(readFileSync(new URL('../cloud/migrations/0002-job-progress.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('../cloud/migrations/0003-progress-events.sql',import.meta.url),'utf8'));
 const row=sql.prepare('SELECT * FROM jobs').get();assert.equal(row.status,'verified');assert.equal(row.progress_json,null);assert.equal(row.diagnostics_url,null);
 assert.ok(sql.prepare("SELECT name FROM sqlite_master WHERE name='job_events'").get());
});
test('real step progress persisted; failure diagnostics linked, event history authorized and deduplicated',async(t)=>{
 const {env,sql}=realistic();const id=crypto.randomUUID(),rid='699';sql.prepare('INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,?,?,?)').run(id,'test game task','godot','running',uiRun+rid);
 let finished=false;
 t.mock.method(globalThis,'fetch',async(url)=>{
  if(url.endsWith('/runs/'+rid))return Response.json({id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+id,status:finished?'completed':'in_progress',conclusion:finished?'failure':null,run_attempt:1});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'success',steps:[{name:'plan',conclusion:'success'},{name:'write code',conclusion:'success'}]},{name:'verify',status:'in_progress',conclusion:finished?'failure':null,steps:[{name:'build ARM64',status:'in_progress',conclusion:finished?'failure':null}]}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[{id:101,name:'build-diagnostics',expired:false,size_in_bytes:50}]});
  throw Error('unexpected '+url);
 });
 const sync=async()=>{sql.prepare('UPDATE jobs SET synced_at=NULL').run();const r=await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env);assert.equal(r.status,200);return (await r.json()).job;};
 let job=await sync();assert.deepEqual([JSON.parse(job.progress_json).completed,JSON.parse(job.progress_json).total],[2,3]);assert.equal(job.status,'static_pass');
 await sync();assert.equal(sql.prepare('SELECT COUNT(*) n FROM job_events').get().n,1);
 finished=true;job=await sync();assert.equal(job.status,'failed');assert.equal(job.diagnostics_url,uiRun+rid+'/artifacts/101');assert.deepEqual(JSON.parse(job.progress_json).failed,['verify / build ARM64']);
 assert.equal((await worker.fetch(req('/api/jobs/'+id+'/events','GET',null,'bad'),env)).status,401);
 const events=await(await worker.fetch(req('/api/jobs/'+id+'/events'),env)).json();assert.equal(events.events.length,2);assert.equal(events.events[0].status,'failed');
});
test('automatic bounded sync uses no dispatch and records denied GitHub status without false failure',async(t)=>{
 const {env,sql}=realistic();for(let ix=0;ix<3;ix++)sql.prepare('INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,?,?,?)').run(crypto.randomUUID(),'test game task','godot','running',uiRun+(700+ix));
 let calls=0;t.mock.method(globalThis,'fetch',async(url,o)=>{calls++;assert.match(url,/\/actions\/runs\/70\d$/);assert.equal(o.method,undefined);return new Response('{}',{status:403});});
 const result=await worker.fetch(req('/api/sync','POST'),env);assert.deepEqual(await result.json(),{checked:2,failed:2,matched:0,unmatched:0});assert.equal(calls,2);assert.equal(sql.prepare("SELECT COUNT(*) n FROM jobs WHERE status='running'").get().n,3);assert.equal(sql.prepare('SELECT COUNT(*) n FROM job_events WHERE detail LIKE ?').get('%403%').n,2);
 const next=await worker.fetch(req('/api/sync','POST'),env);assert.equal((await next.json()).checked,1);assert.equal(calls,3);
 const empty=await worker.fetch(req('/api/sync','POST'),env);assert.equal((await empty.json()).checked,0);assert.equal(calls,3);
});
test('runner read-only check distinguishes worker authorization from GitHub access',async(t)=>{
 const {env,sql}=realistic();
 let calls=0;
 t.mock.method(globalThis,'fetch',async(url)=>{assert.equal(url,ghRepo+'/actions/workflows/develop.yml');calls++;return new Response(null,{status:200});});
 const deny=await worker.fetch(req('/api/runner/check','GET',null,'test'),env);
 assert.equal(deny.status,401);assert.equal(deny.headers.get('X-GDA-Response'),'1');assert.equal(calls,0);
 const good=await worker.fetch(req('/api/runner/check','GET',null,'runner'),env);
 assert.deepEqual(await good.json(),{runner:'accepted',github:'accepted'});
 assert.equal(calls,1);assert.equal(sql.prepare('SELECT COUNT(*) n FROM jobs').get().n,0);
});
test('OIDC mode rejects unsigned tokens without a side effect',async()=>{
 const {env,sql}=realistic();
 const bad=new Request('https://unit.test/api/report',{method:'POST',headers:{Authorization:'OIDC x.y.z'},body:JSON.stringify({id:'12345678-1234-1234-1234-123456789abc',status:'verified',detail:'test',run_url:uiRun+'123'})});
 assert.equal((await worker.fetch(bad,{...env,RUNNER_OIDC_ENABLED:'1'})).status,401);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM jobs').get().n,0);
});
test('historic configured release is retained but no download appears without Green APK gate',async(t)=>{
 const {env,sql}=realistic(),id='12345678-1234-1234-1234-123456789abc';
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,?,?,?)").run(id,'test','godot','running',uiRun+'123');
 const base='https://github.com/PataraKutere/GAME-DEV-AGENT/releases/download/game-123-1/';
 t.mock.method(globalThis,'fetch',async(url)=>{
  if(url.endsWith('/actions/runs/123'))return Response.json({id:123,event:'workflow_dispatch',display_title:'GDA | '+id,status:'completed',run_attempt:1,conclusion:'success'});
  if(url.includes('/jobs?'))return Response.json({jobs:['generate','verify','release'].map(name=>({name,conclusion:'success'}))});
  if(url.includes('/artifacts?'))return Response.json({artifacts:[]});
  if(url.endsWith('/releases/tags/game-123-1'))return Response.json({assets:['game-arm64-debug.apk','game-arm64-release.apk'].map(name=>({name,browser_download_url:base+name,state:'uploaded',size:100}))});
  throw Error('Unexpected URL');
 });
 const result=await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env);
 assert.equal((await result.json()).job.apk_url,null);assert.equal(sql.prepare('SELECT apk_url FROM jobs WHERE id=?').get(id).apk_url,base+'game-arm64-release.apk');
});
test('0004 preserves legacy jobs and adds nullable continuation lineage',()=>{
 const sql=new DatabaseSync(':memory:');sql.exec("CREATE TABLE jobs(id TEXT PRIMARY KEY,idea TEXT,engine TEXT,status TEXT,created TEXT,run_url TEXT,detail TEXT); INSERT INTO jobs(id,idea,engine,status) VALUES('old','keep source','godot','verified')");
 for(const file of ['0002-job-progress.sql','0003-progress-events.sql','0004-job-lineage.sql'])sql.exec(readFileSync(new URL('../cloud/migrations/'+file,import.meta.url),'utf8'));
 const old=sql.prepare('SELECT * FROM jobs').get();assert.equal(old.status,'verified');assert.equal(old.idea,'keep source');assert.equal(old.parent_job_id,null);assert.equal(old.resume_mode,null);
});
test('unlinked legacy jobs cannot be guessed; explicit run requires canonical title and same numeric ID',async(t)=>{
 const {env,sql}=realistic();const id=crypto.randomUUID(),other=crypto.randomUUID();sql.prepare('INSERT INTO jobs(id,idea,engine,status) VALUES(?,?,?,?)').run(id,'old task source','godot','queued');
 let title='Oyun geliştir',returned='123',jobsCalls=0;
 t.mock.method(globalThis,'fetch',async(url)=>{
  if(url.includes('/workflows/develop.yml/runs'))return Response.json({workflow_runs:[{id:123,display_title:title,event:'workflow_dispatch'}]});
  if(url.endsWith('/runs/123'))return Response.json({id:Number(returned),display_title:title,path:'.github/workflows/develop.yml',event:'workflow_dispatch',status:'in_progress'});
  if(url.endsWith('/jobs?per_page=50')){jobsCalls++;return Response.json({jobs:[]});}
  throw Error('unexpected '+url);
 });
 const request=async(path,body)=>{sql.prepare('UPDATE jobs SET synced_at=NULL WHERE id=?').run(id);return worker.fetch(req('/api/jobs/'+id+'/'+path,'POST',body),env);};
 const auto=await request('sync');assert.equal((await auto.json()).found,false);assert.equal(sql.prepare('SELECT run_url FROM jobs WHERE id=?').get(id).run_url,null);assert.match(sql.prepare('SELECT detail FROM jobs WHERE id=?').get(id).detail,/kesin eşleşmedi/);assert.equal(sql.prepare('SELECT COUNT(*) n FROM job_events WHERE job_id=?').get(id).n,1);
 assert.equal((await request('link',{run_id:'123'})).status,409);
 title='GDA | '+other;assert.equal((await request('link',{run_id:'123'})).status,409);
 title='GDA | '+id;returned='999';assert.equal((await request('link',{run_id:'123'})).status,409);
 returned='123';sql.prepare('INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,?,?,?)').run(other,'other task','godot','running',uiRun+'123');
 assert.equal((await request('link',{run_id:'123'})).status,409);assert.equal(jobsCalls,0);
 // Different task is not altered, testing new proof with a cleared fixture only.
 sql.prepare('DELETE FROM jobs WHERE id=?').run(other);
 const linked=await request('link',{run_id:'123'});assert.equal(linked.status,200);assert.equal((await linked.json()).found,true);assert.equal(sql.prepare('SELECT run_url FROM jobs WHERE id=?').get(id).run_url,uiRun+'123');assert.equal(jobsCalls,1);
});
test('explicit continuation uses verified source, project context and idempotent request identity, no default publish',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),next=crypto.randomUUID();
 sql.prepare('INSERT INTO projects(id,repository,branch,memory) VALUES(?,?,?,?)').run('iron','PataraKutere/IRON-KINGDOM','main','Keep offline Vulkan');
 sql.prepare('INSERT INTO jobs(id,idea,engine,status,run_url,project_id) VALUES(?,?,?,?,?,?)').run(id,'original task','godot','verified',uiRun+'123','iron');
 let calls=0,inputs;
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(url.endsWith('/runs/123'))return Response.json({id:123,event:'workflow_dispatch',display_title:'GDA | '+id,status:'completed'});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success'}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[{name:'generated-source',expired:true,size_in_bytes:100},{name:'verified-game-build',expired:false,size_in_bytes:200},{name:'repair-checkpoint',expired:false,size_in_bytes:20}]});
  if(url.endsWith('/dispatches')){calls++;inputs=JSON.parse(o.body).inputs;return new Response(null,{status:204});}throw Error('unexpected '+url);
 });
 const b={request_id:next,idea:'Add polished menu and persist camera'};
 const first=await worker.fetch(req('/api/jobs/'+id+'/continue','POST',b),env);assert.equal(first.status,201);assert.equal(inputs.resume_mode,'continue');assert.equal(inputs.resume_run,'123');assert.match(inputs.idea,/Keep offline Vulkan/);assert.equal(inputs.publish_apk,'false');assert.equal(inputs.repository,undefined);
 let task=sql.prepare('SELECT * FROM jobs WHERE id=?').get(next);assert.equal(task.parent_job_id,id);assert.equal(task.resume_mode,'continue');assert.equal(task.idea,b.idea);assert.equal(task.project_id,'iron');
 assert.equal((await worker.fetch(req('/api/jobs/'+id+'/continue','POST',b),env)).status,200);assert.equal(calls,1);
 assert.equal((await worker.fetch(req('/api/jobs/'+id+'/continue','POST',{...b,idea:'Different valid instruction'}),env)).status,409);
 assert.equal((await worker.fetch(req('/api/jobs/'+id+'/continue','POST',{...b,publish_apk:true}),env)).status,409);
 assert.equal((await worker.fetch(req('/api/jobs/'+id+'/continue','POST',{...b,request_id:crypto.randomUUID()}),env)).status,409);assert.equal(calls,1);
 const history=await (await worker.fetch(req('/api/projects/iron/jobs'),env)).json();assert.equal(history.jobs.length,2);
 assert.equal((await worker.fetch(req('/api/projects/iron/jobs','GET',null,'bad'),env)).status,401);
});
test('continuation rejects expired source and skipped verification without dispatch or new row',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID();sql.prepare('INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,?,?,?)').run(id,'old task','godot','verified',uiRun+'123');let pass=false;
 t.mock.method(globalThis,'fetch',async(url)=>{
  if(url.endsWith('/runs/123'))return Response.json({id:123,event:'workflow_dispatch',display_title:'GDA | '+id,status:'completed'});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:pass?'success':'skipped'}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[{name:'repair-checkpoint',size_in_bytes:100,expired:false},{name:'generated-source',size_in_bytes:50,expired:true}]});
  throw Error('dispatch should not happen');
 });
 const body={request_id:crypto.randomUUID(),idea:'Continue with updated graphics'};
 assert.equal((await worker.fetch(req('/api/jobs/'+id+'/continue','POST',body),env)).status,409);pass=true;
 assert.equal((await worker.fetch(req('/api/jobs/'+id+'/continue','POST',body),env)).status,409);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM jobs').get().n,1);
});

import {streamVerifiedArtifact,ARTIFACT_CAP} from '../cloud/artifact-delivery.mjs';
const archiveBytes=Uint8Array.of(0x50,0x4b,3,4,1,2,3,4,5,6,7,8); // fixture header/length, not an installable APK
const signedBlob='https://productionresultssa30.blob.core.windows.net/actions-results/fixture.zip?sig=fixture-only';
const redirectTo=(location=signedBlob)=>new Response(null,{status:302,headers:{Location:location}});
test('private archive stream uses one credentialed GitHub request and unauthenticated exact blob host',async()=>{
 const {env}=realistic();const calls=[];
 const fake=async(url,options)=>{calls.push({url,options});if(calls.length===1)return redirectTo();return new Response(new ReadableStream({start(c){c.enqueue(archiveBytes.subarray(0,2));c.enqueue(archiveBytes.subarray(2,6));c.enqueue(archiveBytes.subarray(6));c.close()}}),{headers:{'Content-Type':'application/octet-stream','Content-Length':String(archiveBytes.length)}})};
 const out=await streamVerifiedArtifact(env,'579',archiveBytes.length,fake);assert.equal(out.status,200);assert.equal(out.headers.get('Access-Control-Allow-Origin'),null);assert.equal(out.headers.get('Location'),null);assert.equal(out.headers.get('X-GDA-Artifact-Bytes'),String(archiveBytes.length));assert.match(out.headers.get('Content-Disposition'),/gda-verified-579\.zip/);
 assert.deepEqual(new Uint8Array(await out.arrayBuffer()),archiveBytes);
 assert.equal(calls.length,2);assert.equal(calls[0].url,ghRepo+'/actions/artifacts/579/zip');assert.equal(calls[0].options.headers.Authorization,'Bearer fake-gh');assert.equal(calls[0].options.redirect,'manual');
 assert.equal(calls[1].url,signedBlob);assert.equal(calls[1].options.headers.Authorization,undefined);assert.equal(calls[1].options.headers.Cookie,undefined);assert.equal(calls[1].options.redirect,'manual');
});
test('untrusted or undocumented redirect targets rejected without leaking signed URL or requesting destination',async()=>{
 const {env}=realistic();
 for(const target of ['https://evil.example/fixture?sig=secret','https://productionresultssa30.blob.core.windows.net.evil.example/a?sig=secret','http://productionresultssa30.blob.core.windows.net/a?sig=secret','https://productionresultssa30.blob.core.windows.net:444/a?sig=secret','https://productionresultssa20.blob.core.windows.net/a?sig=secret','https://otherstorage.blob.core.windows.net/a?sig=secret','https://user:pass@productionresultssa30.blob.core.windows.net/a?sig=secret']){
  let calls=0;const result=await streamVerifiedArtifact(env,'579',archiveBytes.length,async()=>{calls++;return redirectTo(target)});assert.equal(result.status,502);assert.equal(calls,1);assert.doesNotMatch(await result.text(),/secret|evil|blob\.core/);
 }
 let calls=0;const cap=await streamVerifiedArtifact(env,'579',ARTIFACT_CAP+1,async()=>{calls++;throw Error('unexpected')});assert.equal(cap.status,413);assert.equal(calls,0);
});
test('archive body is bounded and rejects wrong content, second redirects, short and excessive streams',async()=>{
 const {env}=realistic();
 const response=(bytes,headers={})=>new Response(bytes,{headers:{'Content-Type':'application/zip',...headers}});
 const stream=(r)=>{let first=true;return streamVerifiedArtifact(env,'579',archiveBytes.length,async()=>{if(first){first=false;return redirectTo()}return r})};
 assert.equal((await stream(redirectTo('https://evil.example/second?sig=secret'))).status,502);
 assert.equal((await stream(response(archiveBytes,{'Content-Length':'100'}))).status,502);
 assert.equal((await stream(response(Uint8Array.of(88,89,90,91,1,2,3,4,5,6,7,8)))).status,502);
 const short=new ReadableStream({start(c){c.enqueue(archiveBytes.subarray(0,6));c.close();}});
 const truncated=await stream(response(short));assert.equal(truncated.status,200);await assert.rejects(truncated.arrayBuffer());
 const long=new ReadableStream({start(c){c.enqueue(archiveBytes.subarray(0,6));c.enqueue(archiveBytes);c.close();}});
 const oversized=await stream(response(long));assert.equal(oversized.status,200);await assert.rejects(oversized.arrayBuffer());
});
test('private job archive requires panel auth, exact verified run identity, unexpired matching artifact and no public release',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),rid='912';
 const attempt=2,sha='a'.repeat(64),apkSha='b'.repeat(64),zipDigest='sha256:'+'c'.repeat(64),proof={schema:1,apk_sha256:apkSha,apk_bytes:123,syntax:true,smoke:true,arm64_sign:true};
 sql.prepare('INSERT INTO jobs(id,idea,engine,status,run_url,artifact_url,green_gate_required) VALUES(?,?,?,?,?,?,1)').run(id,'test source','godot','verified',uiRun+rid,uiRun+rid+'/artifacts/579');
 sql.prepare('INSERT INTO green_apk_gates(run_id,run_attempt,job_id,apk_sha256,apk_bytes,artifact_id,proof_json) VALUES(?,?,?,?,?,?,?)').run(rid,attempt,id,apkSha,123,'579',JSON.stringify(proof));
 let title='GDA | '+id,verification='success',expiry=false,metadataRun=rid,canonicalAttempt=attempt,digest=zipDigest,calls=[];
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  calls.push({url,o});
  if(url.endsWith('/runs/'+rid))return Response.json({id:Number(rid),display_title:title,path:'.github/workflows/develop.yml',event:'workflow_dispatch',status:'completed',run_attempt:canonicalAttempt,head_sha:sha,repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
  if(url.endsWith('/attempts/'+attempt+'/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:verification,steps:[{name:'Verify syntax and build',conclusion:'success'}]},{name:'green-gate',conclusion:'success',steps:[{name:'Independently hash actual APK',conclusion:'success'}]},{name:'release',conclusion:'skipped'}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[{id:579,name:'verified-game-build',expired:expiry,size_in_bytes:archiveBytes.length,digest:zipDigest}]});
  if(url.endsWith('/artifacts/579'))return Response.json({id:579,name:'verified-game-build',expired:expiry,size_in_bytes:archiveBytes.length,workflow_run:{id:Number(metadataRun),head_sha:sha},digest});
  if(url.endsWith('/artifacts/579/zip'))return redirectTo();
  if(url===signedBlob)return new Response(archiveBytes,{headers:{'Content-Type':'application/zip','Content-Length':String(archiveBytes.length)}});
  throw Error('unexpected');
 });
 const get=(auth='test')=>worker.fetch(req('/api/jobs/'+id+'/artifact-download','GET',null,auth),env);
 assert.equal((await get('wrong')).status,401);assert.equal(calls.length,0);
 sql.prepare("UPDATE jobs SET status='running' WHERE id=?").run(id);assert.equal((await get()).status,409);assert.equal(calls.length,0);
 sql.prepare("UPDATE jobs SET status='verified' WHERE id=?").run(id);title='Oyun geliştir';assert.equal((await get()).status,409);title='GDA | '+id;
 canonicalAttempt=3;assert.equal((await get()).status,409);canonicalAttempt=attempt;
 verification='skipped';assert.equal((await get()).status,409);verification='success';
 expiry=true;assert.equal((await get()).status,409);expiry=false;
 metadataRun='999';assert.equal((await get()).status,409);metadataRun=rid;
 digest='sha256:'+'d'.repeat(64);assert.equal((await get()).status,409);digest=zipDigest;
 const result=await get();assert.equal(result.status,200);assert.equal(result.headers.get('X-GDA-APK-Sha256'),apkSha);assert.equal(result.headers.get('X-GDA-APK-Bytes'),'123');assert.equal(result.headers.get('X-GDA-Run-Attempt'),'2');assert.deepEqual(new Uint8Array(await result.arrayBuffer()),archiveBytes);
 assert.ok(calls.every(x=>x.o.method!=='POST'));assert.equal(calls.at(-1).o.headers.Authorization,undefined);
});
test('0005 preserves normal historical jobs and marks only new diagnostic explicitly',()=>{
 const sql=new DatabaseSync(':memory:');sql.exec("CREATE TABLE jobs(id TEXT PRIMARY KEY,idea TEXT); INSERT INTO jobs VALUES('saved','unchanged')");
 sql.exec(readFileSync(new URL('../cloud/migrations/0005-diagnostic-jobs.sql',import.meta.url),'utf8'));
 assert.deepEqual({...sql.prepare('SELECT * FROM jobs').get()},{id:'saved',idea:'unchanged',diagnostic:0,diagnostic_report_auth:null});
});
for(const ai of [false,true])test('one-shot OIDC diagnostic '+(ai?'AI continuation':'rebuild')+' is isolated, fixed, idempotent and proves late callback',async(t)=>{
 const flag=ai?'RUNNER_AI_E2E_ENABLED':'RUNNER_E2E_ENABLED',mode=ai?'continue':'rebuild';
 const {env,sql}=realistic();Object.assign(env,{[flag]:'1',RUNNER_OIDC_ENABLED:'1'});
 const priorId='51523132-2930-4000-8000-000000000005';
 const id=ai?'51541173-2920-4000-8000-000000000006':priorId,source=ai?'51541173292':'51523132293',rid='86999',control='98765';
 const idea=ai?'Improve existing Crystal Run HUD: during play show Crystals: <collected>/8 | Time: <seconds>, on all 8 collected show YOU WIN | Score: 8/8, on timeout before 8 show TIME UP | Score: <n>/8. Modify only src/main.gd; preserve all other gameplay.':'One-shot verified rebuild acceptance';
 const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const jwk=await crypto.subtle.exportKey('jwk',pair.publicKey);
 const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const now=Math.floor(Date.now()/1000);
 async function sign(workflow,actionRun,aud){
  const prefix=b64({alg:'RS256',kid:'e2e'})+'.'+b64({iss:'https://token.actions.githubusercontent.com',aud,repository:'PataraKutere/GAME-DEV-AGENT',repository_id:'1509208619',repository_owner_id:'349989376',ref:'refs/heads/main',event_name:'workflow_dispatch',workflow_ref:'PataraKutere/GAME-DEV-AGENT/.github/workflows/'+workflow+'@refs/heads/main',run_id:actionRun,iat:now-5,nbf:now-5,exp:now+240});
  return 'OIDC '+prefix+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,Buffer.from(prefix))).toString('base64url');
 }
 const endpoint=ai?'/api/runner/ai-e2e-check':'/api/runner/e2e-check',origin='https://game-dev-agent.28berat28.workers.dev';
 const diagnostic=await sign(ai?'ai-e2e.yml':'e2e-recovered.yml',control,origin+endpoint),wrongScope=await sign(ai?'e2e-recovered.yml':'ai-e2e.yml',control,origin+endpoint),report=await sign('develop.yml',rid,origin+'/api/report');
 const call=(action,auth=diagnostic,extra={},settings=env)=>worker.fetch(new Request('https://unit.test'+endpoint,{method:'POST',headers:{Authorization:auth},body:JSON.stringify({run_id:control,action,...extra})}),settings);
 const original=crypto.randomUUID();sql.prepare("INSERT INTO jobs(id,idea,engine,status) VALUES(?,?,?,'verified')").run(original,'user saved task','godot');
 let nDispatch=0,blocking=true,completed=false;
 const buildRun={id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+id,path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'},status:'completed',conclusion:'success',run_attempt:1};
 const sourceRun={...buildRun,id:Number(source),display_title:ai?'GDA | '+priorId:'Oyun geliştir'};
 const stages={jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success'},{name:'report',conclusion:'success'},{name:'release',conclusion:'skipped'}]};
 const archive={id:4321,name:'verified-game-build',expired:false,size_in_bytes:6,workflow_run:{id:Number(rid)},digest:'sha256:'+'a'.repeat(64)};
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  if(url.endsWith('/.well-known/jwks'))return Response.json({keys:[{...jwk,kid:'e2e',alg:'RS256'}]});
  if(url===ghRepo+'/actions/runs/'+source)return Response.json(sourceRun);
  if(url===ghRepo+'/actions/runs/'+source+'/jobs?per_page=50')return Response.json(stages);
  if(url===ghRepo+'/actions/runs/'+source+'/artifacts?per_page=100')return Response.json({artifacts:[{name:'verified-game-build',expired:false,size_in_bytes:6}]});
  if(url===ghRepo+'/actions/workflows/develop.yml/runs?per_page=20')return Response.json({workflow_runs:blocking?[{status:'in_progress'}]:[]});
  if(url.endsWith('/dispatches')){nDispatch++;assert.deepEqual(JSON.parse(opts.body).inputs,{job_id:id,idea,engine:'godot',resume_run:source,resume_mode:mode,publish_apk:'false',push_branch:'false'});return new Response(null,{status:204});}
  if(url===ghRepo+'/actions/workflows/develop.yml/runs?event=workflow_dispatch&per_page=50')return Response.json({workflow_runs:completed?[buildRun]:[]});
  if(url===ghRepo+'/actions/runs/'+rid)return Response.json(buildRun);
  if(url===ghRepo+'/actions/runs/'+rid+'/jobs?per_page=50')return Response.json(stages);
  if(url===ghRepo+'/actions/runs/'+rid+'/artifacts?per_page=100')return Response.json({artifacts:[archive]});
  if(url===ghRepo+'/actions/artifacts/4321')return Response.json(archive);
  if(url===ghRepo+'/actions/artifacts/4321/zip')return new Response(null,{status:302,headers:{Location:'https://productionresultssa0.blob.core.windows.net/artifacts/fixture.zip?sig=fake'}});
  if(url.startsWith('https://productionresultssa0.blob.core.windows.net/'))return new Response(Uint8Array.of(80,75,3,4,0,0),{headers:{'Content-Type':'application/zip','Content-Length':'6'}});
  throw Error('unexpected '+url);
 });
 assert.equal((await call('start',diagnostic,{}, {...env,[flag]:'0'})).status,503);
 assert.equal((await call('start','Bearer test')).status,401);
 assert.equal((await call('start',diagnostic,{artifact_id:'1'})).status,400);
 assert.equal((await call('start',report)).status,401);
 assert.equal((await call('start',wrongScope)).status,401);
 if(ai){
  assert.equal((await call('start')).status,409);assert.equal(nDispatch,0);
  sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,diagnostic,diagnostic_report_auth) VALUES(?,?,'godot','verified',?,1,'oidc')").run(priorId,'Previously verified acceptance',uiRun+source);
 }
 assert.equal((await call('start')).status,409);assert.equal(nDispatch,0);blocking=false;
 const start=await call('start');assert.equal(start.status,200);assert.equal((await start.json()).dispatched,true);
 assert.equal((await call('start')).status,200);assert.equal(nDispatch,1);
 assert.deepEqual((await(await worker.fetch(req('/api/jobs'),env)).json()).jobs.map(r=>r.id),[original]);
 assert.deepEqual(await(await worker.fetch(req('/api/summary'),env)).json(),{counts:[{status:'verified',count:1}]});
 assert.equal((await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env)).status,400);
 assert.equal((await worker.fetch(req('/api/jobs/'+id+'/artifact-download'),env)).status,400);
 completed=true;sql.prepare('UPDATE jobs SET synced_at=NULL WHERE id=?').run(id);
 const state=await(await call('status')).json();assert.equal(state.status,'verified');assert.equal(state.report_auth,null);assert.equal(state.artifact_ready,false);assert.equal(state.run_id,rid);
 assert.equal((await call('artifact')).status,409);
 const reportBody={id,status:'verified',detail:'verified; private artifact only',run_url:uiRun+rid};
 assert.equal((await worker.fetch(req('/api/report','POST',reportBody,'runner'),env)).status,401);
 const actualReport=await worker.fetch(new Request('https://unit.test/api/report',{method:'POST',headers:{Authorization:report},body:JSON.stringify(reportBody)}),env);
 assert.deepEqual(await actualReport.json(),{updated:0});
 const accepted=await(await call('status')).json();assert.equal(accepted.report_auth,'oidc');assert.equal(accepted.artifact_ready,false);assert.ok(accepted.event_count>0);
 const result=await call('artifact');assert.equal(result.status,409);
 assert.equal(sql.prepare('SELECT idea FROM jobs WHERE id=?').get(original).idea,'user saved task');assert.equal(nDispatch,1);
 if(ai){assert.equal(sql.prepare('SELECT parent_job_id FROM jobs WHERE id=?').get(id).parent_job_id,priorId);assert.equal(sql.prepare('SELECT idea FROM jobs WHERE id=?').get(priorId).idea,'Previously verified acceptance');}
});
test('0006 adds immutable mission snapshot and quota report run without touching old rows',()=>{
 const sql=new DatabaseSync(':memory:');sql.exec("CREATE TABLE jobs(id TEXT PRIMARY KEY,idea TEXT); INSERT INTO jobs VALUES('saved','unchanged')");
 sql.exec(readFileSync(new URL('../cloud/migrations/0006-quota-resume.sql',import.meta.url),'utf8'));
 assert.deepEqual({...sql.prepare('SELECT * FROM jobs').get()},{id:'saved',idea:'unchanged',dispatch_inputs_json:null,quota_report_run:null});
});
test('quota requires trusted successful deferred step; cron does not retry; explicit resume retains original mission and is idempotent',async(t)=>{
 const {env,sql}=realistic();let dispatches=[],id,rid='9966',marker='failure',verifyDeferred=false,archive='generated-source';
 const run=()=>({id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+id,status:'completed',conclusion:'failure',run_attempt:1,path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(url.endsWith('/dispatches')){dispatches.push(JSON.parse(o.body).inputs);return new Response(null,{status:204});}
  if(url===ghRepo+'/actions/runs/'+rid)return Response.json(run());
  if(url===ghRepo+'/actions/runs/'+rid+'/jobs?per_page=50')return Response.json({jobs:[{name:'generate',conclusion:verifyDeferred?'success':'failure',steps:verifyDeferred?[]:[{name:'Record quota deferred',conclusion:marker}]},{name:'verify',conclusion:verifyDeferred?'failure':'skipped',steps:verifyDeferred?[{name:'Record quota deferred',conclusion:marker}]:[]}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[{id:123,name:archive,expired:false,size_in_bytes:50,workflow_run:{id:Number(rid)}}]});
  throw Error('unexpected '+url);
 });
 await worker.fetch(req('/api/projects','POST',{id:'alpha',repository:'PataraKutere/IRON-KINGDOM',branch:'main',memory:'old exact memory'}),env);
 const start=await worker.fetch(req('/api/jobs','POST',{engine:'godot',idea:'Improve test game project',project_id:'alpha',publish_apk:true}),env);assert.equal(start.status,201);id=(await start.json()).id;
 const initial=JSON.parse(sql.prepare('SELECT dispatch_inputs_json FROM jobs WHERE id=?').get(id).dispatch_inputs_json);assert.equal(initial.idea,'Improve test game project\n\nKayıtlı proje notları:\nold exact memory');
 sql.prepare('UPDATE jobs SET run_url=? WHERE id=?').run(uiRun+rid,id);
 const sync=async()=>{sql.prepare('UPDATE jobs SET synced_at=NULL WHERE id=?').run(id);return (await(await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env)).json()).job;};
 assert.equal((await sync()).status,'partial_blocked'); // quota word alone, and unsuccessful marker, are not evidence
 marker='success';assert.equal((await sync()).status,'waiting_quota');
 sql.prepare('UPDATE jobs SET synced_at=NULL WHERE id=?').run(id);assert.equal((await(await worker.fetch(req('/api/sync','POST'),env)).json()).checked,0);assert.equal(dispatches.length,1);
 assert.equal((await worker.fetch(req('/api/jobs/'+id+'/recover','POST'),env)).status,409);
 await worker.fetch(req('/api/projects','POST',{id:'alpha',repository:'PataraKutere/IRON-KINGDOM',branch:'main',memory:'new memory must not alter original mission'}),env);
 const next=crypto.randomUUID(),resume=(request_id=next)=>worker.fetch(req('/api/jobs/'+id+'/resume-quota','POST',{request_id}),env);
 archive='wrong';assert.equal((await resume()).status,409);assert.equal(dispatches.length,1);
 verifyDeferred=true;archive='generated-source';assert.equal((await resume()).status,409);assert.equal(dispatches.length,1);
 archive='quota-checkpoint';const result=await resume();assert.equal(result.status,201);assert.equal((await result.json()).id,next);
 assert.deepEqual(withoutErrorContext(dispatches[1]),{job_id:next,idea:initial.idea,engine:'godot',resume_run:rid,resume_mode:'resume_tasks',publish_apk:'false',push_branch:'false'});
 assert.equal((await resume()).status,200);assert.equal((await resume(crypto.randomUUID())).status,409);assert.equal(dispatches.length,2);
 const parent=sql.prepare('SELECT status,recovered_by FROM jobs WHERE id=?').get(id),child=sql.prepare('SELECT project_id,parent_job_id,resume_mode FROM jobs WHERE id=?').get(next);
 assert.deepEqual({...parent},{status:'waiting_quota',recovered_by:next});
 assert.deepEqual({...child},{project_id:'alpha',parent_job_id:id,resume_mode:'resume_tasks'});
});
test('signed OIDC quota report persists exact run and legacy callback alone cannot fake final quota inference',async(t)=>{
 const {env,sql}=realistic();env.RUNNER_OIDC_ENABLED='1';
 const id=crypto.randomUUID(),legacyId=crypto.randomUUID(),rid='9867',legacyRid='9868';
 for(const [key,r] of [[id,rid],[legacyId,legacyRid]])sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,?,'running',?)").run(key,'real task','godot',uiRun+r);
 sql.prepare('UPDATE jobs SET auto_resume_budget=2,auto_resume_until=? WHERE id=?').run(Date.now()+3600000,id);
 const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),jwk=await crypto.subtle.exportKey('jwk',pair.publicKey),now=Math.floor(Date.now()/1000);
 const prefix=b64({alg:'RS256',kid:'quota'})+'.'+b64({iss:'https://token.actions.githubusercontent.com',aud:'https://game-dev-agent.28berat28.workers.dev/api/report',repository:'PataraKutere/GAME-DEV-AGENT',repository_id:'1509208619',repository_owner_id:'349989376',ref:'refs/heads/main',event_name:'workflow_dispatch',workflow_ref:'PataraKutere/GAME-DEV-AGENT/.github/workflows/develop.yml@refs/heads/main',run_id:rid,iat:now-5,nbf:now-5,exp:now+240});
 const auth='OIDC '+prefix+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,Buffer.from(prefix))).toString('base64url');
 t.mock.method(globalThis,'fetch',async(url)=>{
  if(url.endsWith('/.well-known/jwks'))return Response.json({keys:[{...jwk,kid:'quota',alg:'RS256'}]});
  for(const [key,r] of [[id,rid],[legacyId,legacyRid]])if(url===ghRepo+'/actions/runs/'+r)return Response.json({id:Number(r),event:'workflow_dispatch',display_title:'GDA | '+key,status:'completed',conclusion:'failure',path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'failure'},{name:'verify',conclusion:'skipped'}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[]});
  throw Error('unexpected '+url);
 });
 const body=(key,r)=>({id:key,status:'waiting_quota',detail:'free quota deferred',run_url:uiRun+r,quota_reason:'local_cpu_budget'});
 const sync=async(key)=>{sql.prepare('UPDATE jobs SET synced_at=NULL WHERE id=?').run(key);return (await(await worker.fetch(req('/api/jobs/'+key+'/sync','POST'),env)).json()).job;};
 assert.equal((await sync(id)).status,'failed');
 const actual=await worker.fetch(new Request('https://unit.test/api/report',{method:'POST',headers:{Authorization:auth},body:JSON.stringify(body(id,rid))}),env);
 assert.equal((await actual.json()).updated,1);
 assert.equal((await sync(id)).status,'waiting_quota');assert.equal(sql.prepare('SELECT quota_report_run FROM jobs WHERE id=?').get(id).quota_report_run,rid);
 const typed=sql.prepare('SELECT quota_reason,quota_deferred_at,auto_resume_due_at FROM jobs WHERE id=?').get(id);assert.equal(typed.quota_reason,'local_cpu_budget');assert.ok(typed.auto_resume_due_at>typed.quota_deferred_at);
 assert.equal((await(await worker.fetch(req('/api/report','POST',body(legacyId,legacyRid),'runner'),env)).json()).updated,1);
 assert.equal((await sync(legacyId)).status,'failed');assert.equal(sql.prepare('SELECT quota_report_run FROM jobs WHERE id=?').get(legacyId).quota_report_run,null);
});

test('provider readiness is private and unavailable until a verified snapshot exists',async()=>{
 const {env}=realistic();
 assert.equal((await worker.fetch(req('/api/provider-readiness','GET',null,'wrong'),env)).status,401);
 const res=await worker.fetch(req('/api/provider-readiness'),env);
 assert.equal(res.status,200);assert.deepEqual(await res.json(),{available:false});
 assert.equal((await worker.fetch(req('/api/runner/provider-readiness','POST',{}),{...env,RUNNER_OIDC_ENABLED:'1'})).status,401);
});
test('verified APK repackage creates only one private no-AI rebuild and preserves original',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),next=crypto.randomUUID();
 sql.prepare('INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,?,?,?)').run(id,'Original game','godot','verified',uiRun+'123');
 let dispatches=0,inputs,expired=false;
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(url.endsWith('/runs/123'))return Response.json({id:123,event:'workflow_dispatch',display_title:'GDA | '+id,status:'completed'});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success'}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[{name:'verified-game-build',size_in_bytes:100,expired},{name:'generated-source',size_in_bytes:100,expired:false}]});
  dispatches++;inputs=JSON.parse(o.body).inputs;return new Response(null,{status:204});
 });
 const request=(request_id=next,token='test')=>worker.fetch(req('/api/jobs/'+id+'/rebuild-verified','POST',{request_id},token),env);
 assert.equal((await request(next,'wrong')).status,401);
 expired=true;assert.equal((await request()).status,409);assert.equal(dispatches,0);
 expired=false;const result=await request();assert.equal(result.status,201);assert.deepEqual(withoutErrorContext(inputs),{job_id:next,idea:'Original game',engine:'godot',resume_run:'123',resume_mode:'rebuild',require_verified_source:'true',publish_apk:'false',push_branch:'false'});
 assert.equal((await request()).status,200);assert.equal((await request(crypto.randomUUID())).status,200);assert.equal(dispatches,1);
 const parent=sql.prepare('SELECT * FROM jobs WHERE id=?').get(id),child=sql.prepare('SELECT * FROM jobs WHERE id=?').get(next);
 assert.equal(parent.status,'verified');assert.equal(parent.recovered_by,next);assert.equal(child.resume_mode,'rebuild');assert.equal(child.status,'dispatched');
});
test('persistent panel cookie: one login, secure attributes, reload, CSRF rejection and revocation',async(t)=>{
 const {env,sql}=realistic(),origin='https://unit.test';
 const call=(path,method='GET',headers={},body)=>worker.fetch(new Request(origin+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})}),env);
 assert.equal((await call('/api/session/login','POST',{Authorization:'Bearer test'})).status,403);
 assert.equal((await call('/api/session/login','POST',{Origin:origin,Authorization:'Bearer wrong'})).status,401);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM panel_sessions').get().n,0);
 const login=await call('/api/session/login','POST',{Origin:origin,Authorization:'Bearer test'});
 assert.equal(login.status,200);assert.deepEqual(await login.json(),{authenticated:true,remembered:true});
 const set=login.headers.get('Set-Cookie');
 assert.match(set,/^__Host-gda_session=[0-9a-f]{64}; Path=\/; Max-Age=2592000; Secure; HttpOnly; SameSite=Strict$/);
 const cookie=set.split(';')[0];
 assert.notEqual(sql.prepare('SELECT id_hash FROM panel_sessions').get().id_hash,cookie.split('=')[1]);
 assert.equal((await call('/api/session','GET',{Cookie:cookie})).status,200);
 assert.equal((await call('/api/jobs','GET',{Cookie:cookie})).status,200);
 assert.equal((await call('/api/jobs','POST',{Cookie:cookie,Origin:'https://evil.test'},{engine:'godot',idea:'malicious job creation'})).status,401);
 assert.equal((await call('/api/session/logout','POST',{Cookie:cookie,Origin:'https://evil.test'})).status,403);
 t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:204}));
 assert.equal((await call('/api/jobs','POST',{Cookie:cookie,Origin:origin},{engine:'godot',idea:'real owner request'})).status,201);
 const logout=await call('/api/session/logout','POST',{Cookie:cookie,Origin:origin});
 assert.equal(logout.status,200);assert.match(logout.headers.get('Set-Cookie'),/Max-Age=0/);
 assert.equal((await call('/api/jobs','GET',{Cookie:cookie})).status,401);
});
test('session renewal, key rotation invalidation, expired and duplicate cookies',async()=>{
 const {env,sql}=realistic(),origin='https://unit.test';
 const login=await worker.fetch(new Request(origin+'/api/session/login',{method:'POST',headers:{Origin:origin,Authorization:'Bearer test'}}),env);
 const cookie=login.headers.get('Set-Cookie').split(';')[0];
 const get=(cookieValue=cookie,envOverride=env)=>worker.fetch(new Request(origin+'/api/session',{headers:{Cookie:cookieValue}}),envOverride);
 assert.equal((await get(cookie,{...env,PANEL_TOKEN:'rotated'})).status,401);
 assert.equal((await get(cookie+'; '+cookie)).status,401);
 sql.prepare('UPDATE panel_sessions SET expires_at=?').run(Date.now()+86400000);
 const renewed=await get();assert.equal(renewed.status,200);assert.match(renewed.headers.get('Set-Cookie'),/Max-Age=2592000/);
 assert.ok(sql.prepare('SELECT expires_at FROM panel_sessions').get().expires_at>Date.now()+29*86400000);
 sql.prepare('UPDATE panel_sessions SET expires_at=?').run(Date.now()-1);
 assert.equal((await get()).status,401);
});
test('legacy Android bearer login remains working; a WebView cannot create a cookie that native logout would miss',async()=>{
 const {env,sql}=realistic(),origin='https://unit.test';
 const login=await worker.fetch(new Request(origin+'/api/session/login',{method:'POST',headers:{Origin:origin,Authorization:'Bearer test','User-Agent':'Mozilla/5.0 (Linux; Android 16; Phone; wv) AppleWebKit/537.36'}}),env);
 assert.equal(login.status,409);assert.equal(sql.prepare('SELECT COUNT(*) n FROM panel_sessions').get().n,0);
 assert.equal((await worker.fetch(req('/api/jobs'),env)).status,200);
});
test('explicit durable resume request is processed by cron just once without spending on unrelated jobs',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),other=crypto.randomUUID(),next=crypto.randomUUID(),rid='9968';
 for(const key of [id,other])sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,dispatch_inputs_json) VALUES(?,?,'godot','waiting_quota',?,?)").run(key,'A real user game request',uiRun+rid,JSON.stringify({idea:'A real user game request',engine:'godot'}));
 sql.prepare('INSERT INTO job_resume_requests(job_id,request_id) VALUES(?,?)').run(id,next);
 let dispatches=0;
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  // Cron may also sync the new child, but cannot dispatch a different job.
  if(url.endsWith('/dispatches')){dispatches++;const body=JSON.parse(o.body);assert.equal(body.inputs.job_id,next);assert.equal(body.inputs.resume_mode,'resume_tasks');assert.equal(body.inputs.publish_apk,'false');return new Response(null,{status:204});}
  if(url.endsWith('/runs/'+rid))return Response.json({id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+id,status:'completed',conclusion:'failure',path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'failure',steps:[{name:'Record quota deferred',conclusion:'success'}]}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[{id:123,name:'generated-source',expired:false,size_in_bytes:50,workflow_run:{id:Number(rid)}}]});
  if(url.includes('/workflows/develop.yml/runs'))return Response.json({workflow_runs:[]});
  throw Error('unexpected '+url);
 });
 const run=()=>{let pending;worker.scheduled({},env,{waitUntil(p){pending=p}});return pending;};
 await Promise.all([run(),run()]);await run();
 assert.equal(dispatches,1);assert.equal(sql.prepare('SELECT state FROM job_resume_requests WHERE job_id=?').get(id).state,'sent');
 assert.equal(sql.prepare('SELECT recovered_by FROM jobs WHERE id=?').get(id).recovered_by,next);
 assert.equal(sql.prepare('SELECT recovered_by FROM jobs WHERE id=?').get(other).recovered_by,null);
});
test('failed Godot repair uses real failure, exact prior artifacts and immutable user mission once',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),next=crypto.randomUUID(),rid='9969';
 const idea="User's exact game request";
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,dispatch_inputs_json) VALUES(?,?,'godot','failed',?,?)").run(id,"Original display idea",uiRun+rid,JSON.stringify({engine:'godot',idea}));
 let wrongTitle=false,missing=false,generate='success',count=0;
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(url.endsWith('/dispatches')){count++;const b=JSON.parse(o.body);assert.deepEqual(withoutErrorContext(b.inputs),{job_id:next,idea,engine:'godot',resume_run:rid,resume_mode:'repair_failed',publish_apk:'false',push_branch:'false'});return new Response(null,{status:204});}
  if(url.endsWith('/runs/'+rid))return Response.json({id:Number(rid),display_title:'GDA | '+(wrongTitle?'wrong':id),event:'workflow_dispatch',status:'completed',conclusion:'failure',path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:generate},{name:'verify',conclusion:'failure',steps:[{name:'Verify syntax and build',conclusion:'failure'}]}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:['generated-source','repair-checkpoint',...(missing?[]:['build-diagnostics'])].map((name,i)=>({id:i+1,name,expired:false,size_in_bytes:100,workflow_run:{id:Number(rid)}}))});
  throw Error(url);
 });
 const invoke=(auth='test',request_id=next)=>worker.fetch(req('/api/jobs/'+id+'/repair-failed','POST',{request_id},auth),env);
 assert.equal((await invoke('wrong')).status,401);
 wrongTitle=true;assert.equal((await invoke()).status,409);wrongTitle=false;
 generate='failure';assert.equal((await invoke()).status,409);generate='success';
 missing=true;assert.equal((await invoke()).status,409);missing=false;
 assert.equal(count,0);
 assert.equal((await invoke()).status,201);assert.equal((await invoke()).status,200);
 assert.equal((await invoke('test',crypto.randomUUID())).status,409);assert.equal(count,1);
 assert.equal(sql.prepare('SELECT resume_mode FROM jobs WHERE id=?').get(next).resume_mode,'repair_failed');
 assert.equal(sql.prepare('SELECT status FROM jobs WHERE id=?').get(id).status,'failed');
});
test('failed generation resumes retained mission privately once, rejects quota/build/cancel',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),next=crypto.randomUUID(),rid='9981';
 const idea="User's exact game request";
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,dispatch_inputs_json) VALUES(?,?,'godot','failed',?,?)").run(id,"Original display idea",uiRun+rid,JSON.stringify({engine:'godot',idea}));
 let wrongTitle=false,missing=false,generate='failure',verify='skipped',quota=false,count=0;
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(url.endsWith('/dispatches')){count++;const b=JSON.parse(o.body);assert.deepEqual(withoutErrorContext(b.inputs),{job_id:next,idea,engine:'godot',resume_run:rid,resume_mode:'resume_failed',publish_apk:'false',push_branch:'false'});return new Response(null,{status:204});}
  if(url.endsWith('/runs/'+rid))return Response.json({id:Number(rid),display_title:'GDA | '+(wrongTitle?'wrong':id),event:'workflow_dispatch',status:'completed',conclusion:'failure',path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:generate,steps:[{name:'Generate scoped patches',conclusion:'failure'},...quota?[{name:'Record quota deferred',conclusion:'success'}]:[]]},{name:'verify',conclusion:verify}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:(missing?[]:['generated-source']).map((name,i)=>({id:i+1,name,expired:false,size_in_bytes:100,workflow_run:{id:Number(rid)}}))});
  throw Error(url);
 });
 const invoke=(auth='test',request_id=next)=>worker.fetch(req('/api/jobs/'+id+'/resume-failed','POST',{request_id},auth),env);
 assert.equal((await invoke('wrong')).status,401);
 wrongTitle=true;assert.equal((await invoke()).status,409);wrongTitle=false;
 generate='success';assert.equal((await invoke()).status,409);generate='failure';
 missing=true;assert.equal((await invoke()).status,409);missing=false;
 verify='failure';assert.equal((await invoke()).status,409);verify='skipped';
 quota=true;assert.equal((await invoke()).status,409);quota=false;
 sql.prepare('UPDATE jobs SET cancel_requested_at=1 WHERE id=?').run(id);assert.equal((await invoke()).status,409);sql.prepare('UPDATE jobs SET cancel_requested_at=NULL WHERE id=?').run(id);
 assert.equal(count,0);
 assert.equal((await invoke()).status,201);assert.equal((await invoke()).status,200);
 assert.equal((await invoke('test',crypto.randomUUID())).status,409);assert.equal(count,1);
 assert.equal(sql.prepare('SELECT resume_mode FROM jobs WHERE id=?').get(next) .resume_mode,'resume_failed');
 assert.equal(sql.prepare('SELECT status FROM jobs WHERE id=?').get(id).status,'failed');
});
test('project task automatically uses exact last verified source, preserves manual memory and deduplicates request',async(t)=>{
 const {env,sql}=realistic(),old=crypto.randomUUID(),next=crypto.randomUUID(),rid='19001';
 sql.prepare('INSERT INTO projects(id,repository,branch,memory) VALUES(?,?,?,?)').run('iron','PataraKutere/IRON-KINGDOM','main','Keep offline Vulkan');
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,project_id,dispatch_inputs_json) VALUES(?,?,'godot','verified',?,?,?)").run(old,'Previous task outcome',uiRun+rid,'iron',JSON.stringify({repository:'PataraKutere/IRON-KINGDOM',branch:'main'}));
 let count=0,inputs,expired=false;
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(url.endsWith('/dispatches')){count++;inputs=JSON.parse(o.body).inputs;return new Response(null,{status:204});}
  if(url.endsWith('/runs/'+rid))return Response.json({id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+old,status:'completed',path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success'}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[{id:100,name:'verified-game-build',expired,size_in_bytes:123,workflow_run:{id:Number(rid)}}]});
  throw Error(url);
 });
 const body={request_id:next,idea:'Add a polished menu',engine:'godot',project_id:'iron'};
 const start=()=>worker.fetch(req('/api/jobs','POST',body),env);
 expired=true;assert.equal((await start()).status,409);assert.equal(count,0);expired=false;
 const res=await start();assert.equal(res.status,201);assert.equal((await res.json()).id,next);
 assert.equal(inputs.resume_mode,'continue');assert.equal(inputs.require_verified_source,'true');assert.equal(inputs.resume_run,rid);assert.equal(inputs.repository,undefined);
 assert.match(inputs.idea,/Keep offline Vulkan/);assert.match(inputs.idea,/Previous task outcome/);
 const saved=sql.prepare('SELECT * FROM jobs WHERE id=?').get(next);
 assert.equal(saved.parent_job_id,old);assert.equal(saved.project_id,'iron');assert.equal(JSON.parse(saved.dispatch_inputs_json).project_repository,'PataraKutere/IRON-KINGDOM');
 const again=await start();assert.equal(again.status,200);assert.equal((await again.json()).existing,true);assert.equal(count,1);
 assert.equal((await worker.fetch(req('/api/jobs','POST',{...body,idea:'A different instruction'}),env)).status,409);
 const active=await worker.fetch(req('/api/jobs','POST',{...body,request_id:crypto.randomUUID(),idea:'Next task in project'}),env);assert.equal(active.status,409);assert.equal(count,1);
});
test('project branch change cannot silently use old verified checkpoint; explicit GitHub baseline is separate',async(t)=>{
 const {env,sql}=realistic(),old=crypto.randomUUID(),rid='19002';
 sql.prepare('INSERT INTO projects(id,repository,branch,memory) VALUES(?,?,?,?)').run('iron','PataraKutere/IRON-KINGDOM','newbranch','Keep settings');
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,project_id,dispatch_inputs_json) VALUES(?,?,'godot','verified',?,?,?)").run(old,'Previous task outcome',uiRun+rid,'iron',JSON.stringify({repository:'PataraKutere/IRON-KINGDOM',branch:'oldbranch'}));
 let inputs,count=0;t.mock.method(globalThis,'fetch',async(url,o)=>{assert.ok(url.endsWith('/dispatches'));count++;inputs=JSON.parse(o.body).inputs;return new Response(null,{status:204});});
 const payload={engine:'godot',idea:'Use the newly selected project',project_id:'iron',request_id:crypto.randomUUID()};
 assert.equal((await worker.fetch(req('/api/jobs','POST',payload),env)).status,409);assert.equal(count,0);
 assert.equal((await worker.fetch(req('/api/jobs','POST',{...payload,use_repository_base:true}),env)).status,201);assert.equal(count,1);assert.equal(inputs.branch,'newbranch');assert.equal(inputs.resume_run,undefined);
});
test('new-task idempotency retains uncertain dispatch without submitting twice',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID();let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('simulated uncertain response');});
 const b={request_id:id,engine:'godot',idea:'Create a bounded task'};
 assert.equal((await worker.fetch(req('/api/jobs','POST',b),env)).status,502);assert.equal(calls,1);
 const again=await worker.fetch(req('/api/jobs','POST',b),env);assert.equal(again.status,200);const body=await again.json();assert.equal(body.existing,true);assert.equal(body.dispatched,false);assert.equal(calls,1);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM jobs').get().n,1);
});
test('simultaneous distinct requests cannot create two continuations for one project',async(t)=>{
 const {env,sql}=realistic();
 sql.prepare('INSERT INTO projects(id,repository,branch,memory) VALUES(?,?,?,?)').run('parallel','PataraKutere/IRON-KINGDOM','main','');
 let count=0;t.mock.method(globalThis,'fetch',async()=>{count++;return new Response(null,{status:204})});
 const payload={engine:'godot',idea:'Continue the same selected project',project_id:'parallel'};
 const [a,b]=await Promise.all([worker.fetch(req('/api/jobs','POST',{...payload,request_id:crypto.randomUUID()}),env),worker.fetch(req('/api/jobs','POST',{...payload,request_id:crypto.randomUUID()}),env)]);
 assert.deepEqual([a.status,b.status].sort(),[201,409]);assert.equal(count,1);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM jobs WHERE project_id='parallel'").get().n,1);
});
test('verified project checkpoint changing during proof blocks stale continuation',async(t)=>{
 const {env,sql}=realistic(),old=crypto.randomUUID(),newer=crypto.randomUUID(),rid='19003';
 sql.prepare('INSERT INTO projects(id,repository,branch,memory) VALUES(?,?,?,?)').run('race','PataraKutere/IRON-KINGDOM','main','');
 const insert=sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,project_id,dispatch_inputs_json,created) VALUES(?,?,'godot','verified',?,?,?,?)");
 const snapshot=JSON.stringify({repository:'PataraKutere/IRON-KINGDOM',branch:'main'});
 insert.run(old,'Earlier verified job',uiRun+rid,'race',snapshot,'2026-12-24 00:00:01');
 let calls=0;t.mock.method(globalThis,'fetch',async(url)=>{
  if(url.endsWith('/runs/'+rid))return Response.json({id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+old,status:'completed',path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success'}]});
  if(url.endsWith('/artifacts?per_page=100')){insert.run(newer,'Newer verified job',uiRun+'19004','race',snapshot,'2026-12-24 00:00:02');return Response.json({artifacts:[{id:1,name:'verified-game-build',expired:false,size_in_bytes:10,workflow_run:{id:Number(rid)}}]});}
  calls++;return new Response(null,{status:204});
 });
 const r=await worker.fetch(req('/api/jobs','POST',{request_id:crypto.randomUUID(),idea:'Add one new feature',engine:'godot',project_id:'race'}),env);
 assert.equal(r.status,409);assert.equal(calls,0);assert.equal(sql.prepare('SELECT COUNT(*) n FROM jobs').get().n,2);
});
test('runner live AI progress is authenticated, exact-run bound, sequence monotonic and terminal safe',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),rid='19901',run=uiRun+rid;
 sql.prepare("INSERT INTO jobs(id,idea,engine,status) VALUES(?,?,'godot','dispatched')").run(id,'User task');
 let proof=0,wrong=false;
 t.mock.method(globalThis,'fetch',async(url)=>{assert.equal(url,ghRepo+'/actions/runs/'+rid);proof++;return Response.json({id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+(wrong?'wrong':id),status:'in_progress',path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}})});
 const b={id,run_id:rid,seq:1,phase:'coding',planned:4,completed:1,title:'Actual task',attempt:1};
 const call=(data=b,auth='runner')=>worker.fetch(req('/api/runner/progress','POST',data,auth),env);
 assert.equal((await call(b,'wrong')).status,401);assert.equal((await call({...b,completed:6})).status,400);
 wrong=true;assert.equal((await call()).status,409);wrong=false;
 const r=await call();assert.equal(r.status,200);assert.equal((await r.json()).updated,1);
 let row=sql.prepare('SELECT * FROM jobs WHERE id=?').get(id);assert.equal(row.run_url,run);assert.equal(row.status,'running');assert.deepEqual(JSON.parse(row.agent_progress_json).planned,4);
 const next=await call({...b,seq:2,phase:'task_pass',completed:2});assert.equal((await next.json()).updated,1);assert.equal(proof,2);
 assert.equal((await(await call()).json()).updated,0);assert.equal((await call({...b,seq:3,run_id:'19902'})).status,409);
 sql.prepare("UPDATE jobs SET status='verified' WHERE id=?").run(id);
 assert.equal((await(await call({...b,seq:3})).json()).updated,0);
 row=sql.prepare('SELECT * FROM jobs WHERE id=?').get(id);assert.equal(row.agent_progress_seq,2);assert.equal(row.status,'verified');
});
test('agent progress migration is additive and preserves prior user rows',()=>{
 const sql=new DatabaseSync(':memory:');sql.exec("CREATE TABLE jobs(id TEXT PRIMARY KEY,idea TEXT); INSERT INTO jobs VALUES('old','Do not change')");
 sql.exec(readFileSync(new URL('../cloud/migrations/0010-agent-progress.sql',import.meta.url),'utf8'));
 assert.deepEqual({...sql.prepare('SELECT * FROM jobs').get()},{id:'old',idea:'Do not change',agent_progress_json:null,agent_progress_seq:0});
});
test('0011 cancellation migration preserves old ambiguous dispatch rows',()=>{
 const sql=new DatabaseSync(':memory:');sql.exec("CREATE TABLE jobs(id TEXT PRIMARY KEY,idea TEXT);INSERT INTO jobs VALUES('old','preserved')");
 sql.exec(readFileSync(new URL('../cloud/migrations/0011-job-cancellation.sql',import.meta.url),'utf8'));
 assert.deepEqual({...sql.prepare("SELECT * FROM jobs").get()},{id:'old',idea:'preserved',cancel_requested_at:null,cancel_sent_at:null,dispatch_phase:null});
});
test('real cancellation intent is durable and only matching GitHub cancellation is confirmed',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),rid='91231';sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,?,'running',?)").run(id,'real test job','godot',uiRun+rid);
 let completed=false,cancels=0,calls=0;
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  calls++;
  if(url===ghRepo+'/actions/runs/'+rid)return Response.json({id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+id,path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'},status:completed?'completed':'in_progress',conclusion:completed?'cancelled':null});
  if(url===ghRepo+'/actions/runs/'+rid+'/cancel'){assert.equal(o.method,'POST');cancels++;return new Response(null,{status:202});}
  throw Error('unexpected '+url);
 });
 const cancel=(auth='test')=>worker.fetch(req('/api/jobs/'+id+'/cancel','POST',null,auth),env);
 assert.equal((await cancel('wrong')).status,401);assert.equal(calls,0);
 const result=await cancel();assert.equal(result.status,202);assert.equal((await result.json()).status,'cancel_requested');assert.equal(cancels,1);
 assert.equal((await cancel()).status,202);assert.equal(cancels,1);
 const report=await worker.fetch(req('/api/report','POST',{id,status:'verified',detail:'late',run_url:uiRun+rid},'runner'),env);assert.equal((await report.json()).updated,0);
 sql.prepare('UPDATE jobs SET synced_at=NULL WHERE id=?').run(id);completed=true;
 const sync=await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env);assert.equal((await sync.json()).job.status,'cancelled');assert.equal(cancels,1);
 const prior=calls;sql.prepare('UPDATE jobs SET synced_at=NULL WHERE id=?').run(id);
 assert.equal((await(await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env)).json()).job.status,'cancelled');assert.equal(calls,prior);
 assert.equal((await worker.fetch(req('/api/jobs/'+id+'/recover','POST'),env)).status,409);
 assert.equal((await(await cancel()).json()).status,'cancelled');
});
test('unlinked uncertain cancellation remains pending until a unique exact run is available; forged identity not cancelled',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),rid='91232';sql.prepare("INSERT INTO jobs(id,idea,engine,status) VALUES(?,?,?,'dispatched')").run(id,'existing job','godot');
 let mode='none',calls=0;const run={id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+id,path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'},status:'in_progress'};
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(url.includes('/workflows/develop.yml/runs'))return Response.json({workflow_runs:mode==='none'?[]:[{...run,path:mode==='bad'?'.github/workflows/other.yml':run.path}]});
  if(url.endsWith('/cancel')){calls++;return new Response(null,{status:202});}
  throw Error('unexpected '+url);
 });
 assert.equal((await worker.fetch(req('/api/jobs/'+id+'/cancel','POST'),env)).status,202);assert.equal(calls,0);assert.equal(sql.prepare('SELECT status FROM jobs WHERE id=?').get(id).status,'cancel_requested');
 const sync=async()=>{sql.prepare('UPDATE jobs SET synced_at=NULL WHERE id=?').run(id);return worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env);};
 mode='bad';assert.equal((await sync()).status,409);assert.equal(calls,0);
 mode='good';assert.equal((await sync()).status,200);assert.equal(calls,1);assert.equal(sql.prepare('SELECT run_url FROM jobs WHERE id=?').get(id).run_url,uiRun+rid);
});
test('fresh unsent and locally deferred tasks cancel without GitHub dispatch or automatic resume',async()=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),quota=crypto.randomUUID();
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,dispatch_phase) VALUES(?,?,?,'queued','ready')").run(id,'fresh job','godot');
 sql.prepare("INSERT INTO jobs(id,idea,engine,status) VALUES(?,?,?,'waiting_quota')").run(quota,'deferred job','godot');
 sql.prepare("INSERT INTO job_resume_requests(job_id,request_id,state) VALUES(?,?,'pending')").run(quota,crypto.randomUUID());
 for(const key of [id,quota])assert.equal((await(await worker.fetch(req('/api/jobs/'+key+'/cancel','POST'),env)).json()).status,'cancelled');
 assert.equal(sql.prepare('SELECT state FROM job_resume_requests WHERE job_id=?').get(quota).state,'blocked');
});
test('cancellation concurrent with dispatch acknowledgment cannot resurrect task',async(t)=>{
 const {env,sql}=realistic();let id;let unblock,entered;const enteredPromise=new Promise(r=>entered=r),wait=new Promise(r=>unblock=r);
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(url.endsWith('/dispatches')){id=JSON.parse(o.body).inputs.job_id;entered();await wait;return new Response(null,{status:204});}
  if(url.includes('/workflows/develop.yml/runs'))return Response.json({workflow_runs:[]});
  throw Error('unexpected '+url);
 });
 const starting=worker.fetch(req('/api/jobs','POST',{engine:'godot',idea:'Concurrent dispatch test'}),env);
 await enteredPromise;assert.equal(sql.prepare('SELECT dispatch_phase FROM jobs WHERE id=?').get(id).dispatch_phase,'sending');
 assert.equal((await worker.fetch(req('/api/jobs/'+id+'/cancel','POST'),env)).status,202);
 unblock();await starting;
 const row=sql.prepare('SELECT status,dispatch_phase FROM jobs WHERE id=?').get(id);assert.equal(row.status,'cancel_requested');assert.equal(row.dispatch_phase,'sent');
});
test('runner preflight is read-only, authenticated and bound to exact job and run',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),rid='91234';
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,?,'running',?)").run(id,'real test job','godot',uiRun+rid);
 let calls=0,forged=false;
 t.mock.method(globalThis,'fetch',async(url,o)=>{calls++;assert.equal(o.method,undefined);assert.equal(url,ghRepo+'/actions/runs/'+rid);return Response.json({id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+id,path:forged?'.github/workflows/other.yml':'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});});
 const check=(body={job_id:id,run_id:rid},auth='runner')=>worker.fetch(req('/api/runner/cancel-intent','POST',body,auth),env);
 assert.equal((await check(undefined,'test')).status,401);assert.equal(calls,0);
 assert.equal((await check({job_id:crypto.randomUUID(),run_id:rid})).status,404);assert.equal(calls,0);
 assert.equal((await check({job_id:id,run_id:'987'})).status,409);assert.equal(calls,0);
 forged=true;assert.equal((await check()).status,409);forged=false;
 assert.deepEqual(await(await check()).json(),{cancel_requested:false});
 sql.prepare("UPDATE jobs SET cancel_requested_at=1,status='cancel_requested' WHERE id=?").run(id);
 assert.deepEqual(await(await check()).json(),{cancel_requested:true});
 assert.equal(sql.prepare('SELECT status FROM jobs WHERE id=?').get(id).status,'cancel_requested');
});
test('already completed GitHub run remains real result rather than invented cancellation',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),rid='91235';
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,?,'running',?)").run(id,'already completed job','godot',uiRun+rid);
 let posts=0;
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(o.method==='POST')posts++;
  if(url===ghRepo+'/actions/runs/'+rid)return Response.json({id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+id,path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'},status:'completed',conclusion:'success'});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success'},{name:'release',conclusion:'skipped'}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[]});
  throw Error('unexpected '+url);
 });
 const result=await worker.fetch(req('/api/jobs/'+id+'/cancel','POST'),env);assert.equal(result.status,200);assert.equal((await result.json()).status,'verified');assert.equal(posts,0);
 const row=sql.prepare("SELECT status,detail,cancel_requested_at FROM jobs WHERE id=?").get(id);assert.equal(row.status,'verified');assert.match(row.detail,/İptal talebinden önce/);assert.ok(row.cancel_requested_at>0);
});

test('OIDC gameplay summary accepts only exact successful verify attempt, persists across sync and refuses legacy/replay/cancellation',async(t)=>{
 const {env,sql}=realistic();env.RUNNER_OIDC_ENABLED='1';
 const id=crypto.randomUUID(),rid='76321';
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,'godot','running',?)").run(id,'verified test game',uiRun+rid);
 const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),jwk=await crypto.subtle.exportKey('jwk',pair.publicKey),now=Math.floor(Date.now()/1000);
 const auth=async attempt=>{const prefix=b64({alg:'RS256',kid:'gameplay'})+'.'+b64({iss:'https://token.actions.githubusercontent.com',aud:'https://game-dev-agent.28berat28.workers.dev/api/report',repository:'PataraKutere/GAME-DEV-AGENT',repository_id:'1509208619',repository_owner_id:'349989376',ref:'refs/heads/main',event_name:'workflow_dispatch',workflow_ref:'PataraKutere/GAME-DEV-AGENT/.github/workflows/develop.yml@refs/heads/main',run_id:rid,run_attempt:String(attempt),iat:now-5,nbf:now-5,exp:now+240});return 'OIDC '+prefix+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,Buffer.from(prefix))).toString('base64url');};
 let attempt=1,verifiedStep=false;
 t.mock.method(globalThis,'fetch',async(url)=>{
  if(url.endsWith('/.well-known/jwks'))return Response.json({keys:[{...jwk,kid:'gameplay',alg:'RS256'}]});
  if(url===ghRepo+'/actions/runs/'+rid)return Response.json({id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+id,status:'completed',conclusion:'success',run_attempt:attempt,path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success',steps:[{name:'Prepare gameplay result summary',conclusion:verifiedStep?'success':'skipped'}]}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[]});
  throw Error('unexpected '+url);
 });
 const summary={schema:1,run_attempt:1,scope:'bounded_cases_only',candidate_sha256:'a'.repeat(64),evidence_sha256:'b'.repeat(64),cases:[{name:'Collect item',result:'passed',before:0,after:1}],repair:{state:'accepted',baseline:{passed:0,failed:1,unverified:0}}};
 const report=async (s,token)=>worker.fetch(new Request('https://unit.test/api/report',{method:'POST',headers:{Authorization:token},body:JSON.stringify({id,status:'verified',detail:'build passed',run_url:uiRun+rid,gameplay:s})}),env);
 const firstAuth=await auth(1);
 assert.equal((await report(summary,'Bearer runner')).status,400);
 assert.equal((await report(summary,firstAuth)).status,409);
 assert.equal(sql.prepare('SELECT gameplay_summary_json FROM jobs WHERE id=?').get(id).gameplay_summary_json,null);
 verifiedStep=true;
 assert.equal((await(await report(summary,firstAuth)).json()).gameplay,'stored');
 assert.equal((await(await report(summary,firstAuth)).json()).gameplay,'existing');
 const conflict={...summary,evidence_sha256:'c'.repeat(64)};
 assert.equal((await(await report(conflict,firstAuth)).json()).gameplay,'not_stored');
 assert.equal(JSON.parse(sql.prepare('SELECT gameplay_summary_json FROM jobs WHERE id=?').get(id).gameplay_summary_json).evidence_sha256,summary.evidence_sha256);
 sql.prepare('UPDATE jobs SET synced_at=NULL WHERE id=?').run(id);
 await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env);
 assert.equal(sql.prepare('SELECT gameplay_summary_attempt FROM jobs WHERE id=?').get(id).gameplay_summary_attempt,1);
 attempt=2;
 assert.equal((await report({...summary,run_attempt:2},firstAuth)).status,401);
 assert.equal((await report(summary,firstAuth)).status,409);
 const secondAuth=await auth(2),second={...summary,run_attempt:2,evidence_sha256:'d'.repeat(64)};
 assert.equal((await(await report(second,secondAuth)).json()).gameplay,'stored');
 sql.prepare("UPDATE jobs SET cancel_requested_at=1,status='cancelled' WHERE id=?").run(id);attempt=3;
 assert.equal((await(await report({...summary,run_attempt:3},await auth(3))).json()).gameplay,'not_stored');
 assert.equal(sql.prepare('SELECT gameplay_summary_attempt FROM jobs WHERE id=?').get(id).gameplay_summary_attempt,2);
});

test('new auto-resume preference is explicit, idempotent, and stop does not cancel current job',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),old=crypto.randomUUID();let dispatches=[];
 t.mock.method(globalThis,'fetch',async(url,o)=>{if(url.endsWith('/dispatches')){dispatches.push(JSON.parse(o.body).inputs);return new Response(null,{status:204});}throw Error('unexpected '+url);});
 const b={request_id:id,idea:'Build a real Android puzzle game',engine:'godot',auto_resume:true};
 assert.equal((await worker.fetch(req('/api/jobs','POST',b),env)).status,201);
 assert.equal(sql.prepare('SELECT auto_resume_budget FROM jobs WHERE id=?').get(id).auto_resume_budget,2);
 assert.equal(dispatches[0].auto_resume,undefined);
 assert.equal((await worker.fetch(req('/api/jobs','POST',{...b,auto_resume:false}),env)).status,409);
 assert.equal((await worker.fetch(req('/api/jobs','POST',{request_id:old,idea:'Build another game with old client',engine:'godot'}),env)).status,201);
 assert.equal(sql.prepare('SELECT auto_resume_budget FROM jobs WHERE id=?').get(old).auto_resume_budget,0);
 assert.equal((await(await worker.fetch(req('/api/jobs/'+id+'/auto-resume-stop','POST'),env)).json()).stopped,true);
 const stopped=sql.prepare('SELECT status,auto_resume_budget FROM jobs WHERE id=?').get(id);assert.equal(stopped.status,'dispatched');assert.equal(stopped.auto_resume_budget,0);assert.equal(dispatches.length,2);
});

test('local-budget automatic resume preserves exact mission, spends at most two retry rights and does not touch legacy or cancelled jobs',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),old=crypto.randomUUID(),now=Date.now(),rid='78123';
 const baseIdea='Build a complete adventure; preserve existing source';
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,dispatch_inputs_json,auto_resume_budget,auto_resume_until,auto_resume_due_at,quota_reason,quota_deferred_at) VALUES(?,?,'godot','waiting_quota',?,?,2,?,?,?,?)").run(id,baseIdea,uiRun+rid,JSON.stringify({idea:baseIdea,engine:'godot',publish_apk:'true'}),now+3600000,now-1,'local_cpu_budget',now-60000);
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,'godot','waiting_quota',?)").run(old,'Legacy task',uiRun+'78124');
 let dispatched=[],sourceId=id,sourceRid=rid,busy=false;
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(url.includes('/workflows/develop.yml/runs?event=workflow_dispatch&status='))return Response.json({total_count:busy?1:0,workflow_runs:busy?[{id:999}]:[]});
  if(url.endsWith('/actions/runs/'+sourceRid))return Response.json({id:Number(sourceRid),event:'workflow_dispatch',display_title:'GDA | '+sourceId,status:'completed',conclusion:'failure',path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'failure',steps:[{name:'Record quota deferred',conclusion:'success'}]}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[{name:'generated-source',expired:false,size_in_bytes:123}]});
  if(url.endsWith('/dispatches')){dispatched.push(JSON.parse(o.body).inputs);return new Response(null,{status:204});}
  throw Error('unexpected '+url);
 });
 const cron=()=>{let pending;worker.scheduled({},env,{waitUntil(p){pending=p}});return pending;};
 busy=true;await cron();assert.equal(dispatched.length,0);
 busy=false;sql.prepare('UPDATE jobs SET auto_resume_due_at=? WHERE id=?').run(Date.now()-1,id);
 await Promise.all([cron(),cron()]);assert.equal(dispatched.length,1);
 const child=dispatched[0].job_id;
 assert.equal(dispatched[0].resume_run,rid);assert.equal(dispatched[0].idea,baseIdea);assert.equal(dispatched[0].resume_mode,'resume_tasks');assert.equal(dispatched[0].publish_apk,'false');
 const row=sql.prepare('SELECT auto_resume_budget,auto_resume_until,parent_job_id FROM jobs WHERE id=?').get(child);
 assert.equal(row.auto_resume_budget,1);assert.equal(row.parent_job_id,id);assert.equal(row.auto_resume_until,now+3600000);
 sourceId=child;sourceRid='78125';sql.prepare("UPDATE jobs SET status='waiting_quota',run_url=?,quota_reason='local_cpu_budget',quota_deferred_at=?,auto_resume_due_at=? WHERE id=?").run(uiRun+sourceRid,Date.now()-60000,Date.now()-1,child);
 await cron();assert.equal(dispatched.length,2);const grand=dispatched[1].job_id;
 assert.equal(sql.prepare('SELECT auto_resume_budget FROM jobs WHERE id=?').get(grand).auto_resume_budget,0);
 sql.prepare("UPDATE jobs SET status='waiting_quota',quota_reason='local_cpu_budget',quota_deferred_at=?,auto_resume_due_at=? WHERE id=?").run(Date.now()-60000,Date.now()-1,grand);
 await cron();assert.equal(dispatched.length,2);assert.equal(sql.prepare('SELECT recovered_by FROM jobs WHERE id=?').get(old).recovered_by,null);
});

test('remote free quota resumes only with a fresh positive measured quota and never if cancelled',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),rid='72123',now=Date.now();let probes=0,dispatches=0;
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,dispatch_inputs_json,auto_resume_budget,auto_resume_until,auto_resume_due_at,quota_reason,quota_deferred_at) VALUES(?,?,'godot','waiting_quota',?,?,2,?,?,?,?)").run(id,'Original game mission',uiRun+rid,JSON.stringify({idea:'Original game mission',engine:'godot'}),now+3600000,now-1,'remote_quota',now-60000);
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(url.endsWith('/workflows/quota-check.yml/dispatches')){probes++;return new Response(null,{status:204});}
  if(url.includes('/workflows/develop.yml/runs?event=workflow_dispatch&status='))return Response.json({total_count:0,workflow_runs:[]});
  if(url.endsWith('/actions/runs/'+rid))return Response.json({id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+id,status:'completed',conclusion:'failure',path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'failure',steps:[{name:'Record quota deferred',conclusion:'success'}]}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[{name:'generated-source',expired:false,size_in_bytes:123}]});
  if(url.endsWith('/dispatches')){dispatches++;return new Response(null,{status:204});}
  throw Error('unexpected '+url);
 });
 const cron=()=>{let pending;worker.scheduled({},env,{waitUntil(p){pending=p}});return pending;};
 await cron();assert.equal(probes,1);assert.equal(dispatches,0);
 sql.prepare('UPDATE jobs SET auto_resume_due_at=? WHERE id=?').run(Date.now()-1,id);
 await cron();assert.equal(probes,1);assert.equal(dispatches,0);
 sql.prepare("INSERT INTO provider_readiness(id,run_id,checked_at,details) VALUES(1,'99',datetime('now'),?)").run(JSON.stringify({openrouter:{state:'known',remaining:3}}));
 sql.prepare('UPDATE jobs SET auto_resume_due_at=? WHERE id=?').run(Date.now()-1,id);
 await cron();assert.equal(dispatches,1);
 const child=sql.prepare('SELECT recovered_by FROM jobs WHERE id=?').get(id).recovered_by;
 sql.prepare("UPDATE jobs SET status='waiting_quota',cancel_requested_at=?,auto_resume_due_at=?,quota_deferred_at=?,quota_reason='local_cpu_budget' WHERE id=?").run(Date.now(),Date.now()-1,Date.now()-60000,child);
 await cron();assert.equal(dispatches,1);
});
test('panel separates terminal archive from working tasks with independent limits and protects both',async()=>{
 const {env,sql}=realistic();
 const put=sql.prepare('INSERT INTO jobs(id,idea,engine,status,created,diagnostic) VALUES(?,?,?,?,?,?)');
 put.run('active','Old active','godot','running','2026-12-01 00:00:00',0);
 put.run('verified','Old successful','godot','verified','2026-12-01 00:00:01',0);
 put.run('cancel-pending','Unconfirmed cancellation','godot','cancel_requested','2026-12-24 00:00:56',0);
 for(let i=0;i<55;i++)put.run('past-'+i,'Archived','godot',i%2?'failed':'cancelled','2026-12-24 00:00:'+String(i).padStart(2,'0'),0);
 put.run('diagnostic','Private diagnostic','godot','failed','2026-12-25 00:00:00',1);
 const r=await worker.fetch(req('/api/jobs?view=panel'),env);assert.equal(r.status,200);
 const data=await r.json();assert.deepEqual(data.jobs.map(j=>j.id),['verified','active']);assert.equal(data.archive.length,50);
 assert.ok(data.archive.every(j=>['failed','cancelled','cancel_requested'].includes(j.status)&&!j.diagnostic));
 assert.equal(data.archive[0].id,'cancel-pending');assert.equal(data.archive[0].status,'cancel_requested');assert.equal(sql.prepare('SELECT COUNT(*) n FROM jobs').get().n,59);
 assert.equal((await worker.fetch(req('/api/jobs?view=panel','GET',null,'wrong'),env)).status,401);
 const legacy=await(await worker.fetch(req('/api/jobs'),env)).json();assert.equal(legacy.jobs.length,50);assert.equal(legacy.archive,undefined);
});
test('old unlinked cancellation gets an honest archive marker, stops polling and keeps manual sync',async(t)=>{
 const {env,sql}=realistic();
 const id=crypto.randomUUID(),fresh=crypto.randomUUID();
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,created,synced_at,cancel_requested_at) VALUES(?,?,'godot','cancel_requested',datetime('now','-5 hours'),?,?)").run(id,'Legacy unlinked',Date.now()-120000,Date.now()-14400000);
 sql.prepare("INSERT INTO jobs(id,idea,engine,status) VALUES(?,?,'godot','running')").run(fresh,'Current active');
 let calls=0;
 t.mock.method(globalThis,'fetch',async(url,o)=>{assert.ok(!o?.method||o.method==='GET');calls++;return Response.json({total_count:0,workflow_runs:[]});});
 const r=await worker.fetch(req('/api/sync','POST'),env);assert.equal(r.status,200);assert.equal((await r.json()).checked,1);assert.equal(calls,1);
 assert.equal(sql.prepare('SELECT status FROM jobs WHERE id=?').get(id).status,'cancel_requested');
 const manual=await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env);assert.equal(manual.status,200);const body=await manual.json();assert.equal(body.found,false);assert.equal(body.cancellation_unresolved,true);assert.equal(calls,3);
 const old=sql.prepare('SELECT status,detail,run_url FROM jobs WHERE id=?').get(id);assert.equal(old.status,'cancel_requested');assert.equal(old.run_url,null);assert.match(old.detail,/İptal doğrulanamadı \(arşiv\)/);
 sql.prepare('UPDATE jobs SET synced_at=0 WHERE id=?').run(id);
 assert.equal((await(await worker.fetch(req('/api/sync','POST'),env)).json()).checked,0);assert.equal(calls,3);
});
test('old cancellation finds historical exact terminal run independent of recent page, never posts cancellation',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),rid='912395';
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,created,cancel_requested_at) VALUES(?,?,'godot','cancel_requested',datetime('now','-5 hours'),?)").run(id,'Legacy exact proof',Date.now()-14400000);
 const run={id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+id,path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'},status:'completed',conclusion:'cancelled'};
 let exact=0;let query='';
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  assert.ok(!o?.method||o.method==='GET');
  if(url.includes('per_page=100&created=')){query=decodeURIComponent(url);return Response.json({total_count:1,workflow_runs:[run]});}
  if(url.includes('/workflows/develop.yml/runs'))return Response.json({workflow_runs:[]});
  if(url.endsWith('/actions/runs/'+rid)){exact++;return Response.json(run);}
  throw Error('unexpected '+url);
 });
 const reply=await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env);assert.equal(reply.status,200);assert.equal((await reply.json()).job.status,'cancelled');assert.equal(exact,1);assert.match(query,/created=.*Z\.\.\d{4}-/);assert.equal(sql.prepare('SELECT run_url FROM jobs WHERE id=?').get(id).run_url,uiRun+rid);
});
test('old cancellation never links legacy title or incomplete historical evidence',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID(),rid='912396';
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,created,cancel_requested_at) VALUES(?,?,'godot','cancel_requested',datetime('now','-5 hours'),?)").run(id,'Legacy ambiguous title',Date.now()-14400000);
 const run={id:Number(rid),event:'workflow_dispatch',display_title:'Oyun geliştir',path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'},status:'completed',conclusion:'cancelled'};
 let historyComplete=true;
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  assert.ok(!o?.method||o.method==='GET');
  if(url.includes('per_page=100&created='))return Response.json({total_count:historyComplete?1:101,workflow_runs:[historyComplete?run:{...run,display_title:'GDA | '+id}]});
  if(url.includes('/workflows/develop.yml/runs'))return Response.json({workflow_runs:[]});
  if(url.endsWith('/actions/runs/'+rid))return Response.json(run);
  throw Error('unexpected '+url);
 });
 const sync=async()=>{sql.prepare('UPDATE jobs SET synced_at=NULL WHERE id=?').run(id);return worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env);};
 assert.equal((await(await sync()).json()).cancellation_unresolved,true);historyComplete=false;
 assert.equal((await(await sync()).json()).cancellation_unresolved,true);
 sql.prepare('UPDATE jobs SET synced_at=NULL WHERE id=?').run(id);
 assert.equal((await worker.fetch(req('/api/jobs/'+id+'/link','POST',{run_id:rid}),env)).status,409);
 const row=sql.prepare('SELECT status,run_url FROM jobs WHERE id=?').get(id);assert.equal(row.status,'cancel_requested');assert.equal(row.run_url,null);
});
test('cancel_requested with durable ready and no dispatch claim can resolve locally; NULL never can',async(t)=>{
 const {env,sql}=realistic(),id=crypto.randomUUID();
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,dispatch_phase,cancel_requested_at) VALUES(?,?,'godot','cancel_requested','ready',?)").run(id,'Never dispatched before cancellation',Date.now());
 t.mock.method(globalThis,'fetch',async()=>{throw Error('never query GitHub for proved never claimed');});
 const r=await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env);assert.equal(r.status,200);
 const body=await r.json();assert.equal(body.job.status,'cancelled');assert.equal(body.found,false);assert.equal(sql.prepare('SELECT run_url FROM jobs WHERE id=?').get(id).run_url,null);
});
test('superseded quota history is archived and excluded from active quota summary',async()=>{
 const {env,sql}=realistic();
 const insert=sql.prepare("INSERT INTO jobs(id,idea,engine,status,recovered_by) VALUES(?,?,'godot',?,?)");
 insert.run('old','Old quota parent','waiting_quota','child');
 insert.run('child','Current successor','failed',null);
 insert.run('fresh','Current quota','waiting_quota',null);
 const a=await(await worker.fetch(req('/api/jobs?view=panel'),env)).json();
 assert.deepEqual(a.jobs.map(j=>j.id),['fresh']);
 assert.deepEqual(new Set(a.archive.map(j=>j.id)),new Set(['old','child']));
 const summary=await(await worker.fetch(req('/api/summary?view=panel'),env)).json();
 assert.deepEqual(Object.fromEntries(summary.counts.map(x=>[x.status,x.count])),{continued:1,failed:1,waiting_quota:1});
 const legacy=await(await worker.fetch(req('/api/summary'),env)).json();
 assert.equal(legacy.counts.find(x=>x.status==='waiting_quota').count,2);
 assert.equal(sql.prepare('SELECT status FROM jobs WHERE id=?').get('old').status,'waiting_quota');
});
test('exact separate acceptance appears read-only, cannot assert APK before actual successful export',async(t)=>{
 const {env,sql}=realistic();let mode='running',calls=0;
 const path='.github/workflows/one-shot-lost-station-acceptance.yml',sha='2e5ed73e88b162364d114160d4bf93ad44d370d6';
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  calls++;assert.ok(!o.method||o.method==='GET');
  if(url.endsWith('/runs/51582383510'))return Response.json({id:51582383510,head_sha:mode==='forged'?'f'.repeat(40):sha,path,event:'push',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'},status:mode==='running'?'in_progress':'completed',conclusion:mode==='running'?null:'success'});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:mode==='running'?[{name:'generate',status:'in_progress',steps:[]}]:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success',steps:[{name:'Real isolated Godot import, runtime verification and signed Android APK export',conclusion:'success'}]}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:mode==='verified'?[{name:'existing-lost-station-verification',id:1234,expired:false,size_in_bytes:500}]:[]});
  throw Error('unexpected '+url);
 });
 assert.equal((await worker.fetch(req('/api/acceptance/latest','GET',null,'wrong'),env)).status,401);assert.equal(calls,0);
 let r=await(await worker.fetch(req('/api/acceptance/latest'),env)).json();assert.equal(r.status,'running');assert.equal(r.artifact_url,null);
 mode='no-artifact';r=await(await worker.fetch(req('/api/acceptance/latest'),env)).json();assert.equal(r.status,'failed');assert.equal(r.artifact_url,null);
 mode='verified';r=await(await worker.fetch(req('/api/acceptance/latest'),env)).json();assert.equal(r.status,'verified');assert.match(r.artifact_url,/51582383510\/artifacts\/1234$/);
 mode='forged';assert.equal((await worker.fetch(req('/api/acceptance/latest'),env)).status,409);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM jobs').get().n,0);
});
test('isolated green acceptance APK appears separately and downloads only with D1 gate and precise artifact proof',async(t)=>{
 const {env,sql}=realistic(),rid='51589728319',aid='17768779260',sha='51e8f1efe249f5ec1e92f2fb6f052cedd9d9c85e',apkHash='a'.repeat(64),archiveHash='b'.repeat(64);
 const proof={schema:1,apk_sha256:apkHash,apk_bytes:42,syntax:true,smoke:true,arm64_sign:true};
 sql.prepare('INSERT INTO green_apk_gates(run_id,run_attempt,job_id,apk_sha256,apk_bytes,artifact_id,proof_json) VALUES(?,1,NULL,?,?,?,?)').run(rid,apkHash,42,aid,JSON.stringify(proof));
 let mismatch=false,expired=false,downloads=0,calls=0;
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  calls++;
  if(url===ghRepo+'/actions/runs/'+rid)return Response.json({id:Number(rid),head_sha:sha,run_attempt:1,path:'.github/workflows/green2d-acceptance.yml',event:'push',status:'completed',conclusion:'success',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
  if(url===ghRepo+'/actions/runs/'+rid+'/jobs?per_page=50')return Response.json({jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success',steps:[{name:'Green APK actual isolated build',conclusion:'success'}]},{name:'gate',conclusion:'success',steps:[{name:'Independently hash actual APK',conclusion:'success'}]}]});
  if(url===ghRepo+'/actions/artifacts/'+aid)return Response.json({id:Number(aid),name:'green2d-verified-build',expired,expires_at:'2099-01-01T00:00:00Z',size_in_bytes:6,digest:'sha256:'+archiveHash,workflow_run:{id:mismatch?999:Number(rid),head_sha:sha}});
  if(url===ghRepo+'/actions/artifacts/'+aid+'/zip'){downloads++;return new Response(null,{status:302,headers:{Location:'https://productionresultssa0.blob.core.windows.net/artifacts/mock.zip?sig=fixture'}});}
  if(url.startsWith('https://productionresultssa0.blob.core.windows.net/')){assert.equal(o.headers.Authorization,undefined);return new Response(Uint8Array.of(80,75,3,4,0,0),{headers:{'Content-Type':'application/zip','Content-Length':'6'}});}
  throw Error('Unexpected '+url);
 });
 assert.equal((await worker.fetch(req('/api/acceptance-apks','GET',null,'wrong'),env)).status,401);assert.equal(calls,0);
 const list=await(await worker.fetch(req('/api/acceptance-apks'),env)).json();
 assert.equal(list.acceptances.length,1);assert.equal(list.acceptances[0].title,'NEON ÇEKİRDEK');assert.equal(list.acceptances[0].apk_sha256,apkHash);assert.equal(list.acceptances[0].archive_sha256,archiveHash);assert.match(list.acceptances[0].verified_at,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
 assert.deepEqual((await(await worker.fetch(req('/api/jobs'),env)).json()).jobs,[]);assert.equal(sql.prepare('SELECT count(*) n FROM jobs').get().n,0);
 const download=()=>worker.fetch(req('/api/acceptance-apks/'+rid+'/artifact-download'),env);
 assert.equal((await worker.fetch(req('/api/acceptance-apks/999/artifact-download'),env)).status,404);assert.equal(downloads,0);
 mismatch=true;assert.equal((await download()).status,409);mismatch=false;expired=true;assert.equal((await download()).status,409);expired=false;
 sql.prepare('UPDATE green_apk_gates SET apk_sha256=?').run('c'.repeat(64));assert.equal((await download()).status,409);sql.prepare('UPDATE green_apk_gates SET apk_sha256=?').run(apkHash);
 const result=await download();assert.equal(result.status,200);assert.equal(result.headers.get('X-GDA-APK-Sha256'),apkHash);assert.equal(result.headers.get('X-GDA-APK-Bytes'),'42');assert.equal(result.headers.get('X-GDA-Artifact-Sha256'),archiveHash);assert.equal((await result.arrayBuffer()).byteLength,6);assert.equal(downloads,1);
});

test('0016 additive migration retains all historical tables and records',()=>{
 const sql=new DatabaseSync(':memory:');
 const schema=readFileSync(new URL('../cloud/schema.sql',import.meta.url),'utf8');
 const old=schema.slice(0,schema.indexOf('CREATE TABLE IF NOT EXISTS build_error_memory_v2')).replace(',\n error_template_version TEXT,\n error_scope TEXT','');
 sql.exec(old);
 sql.exec("INSERT INTO jobs(id,idea,engine,status) VALUES('old','existing task','godot','verified'); INSERT INTO green_apk_gates(run_id,run_attempt,job_id,apk_sha256,apk_bytes,artifact_id,proof_json) VALUES('1',1,'old','hash',123,'9','{}'); INSERT INTO build_error_memory(engine,fingerprint,first_job_id,first_run_id,first_run_attempt,stopped_step,error_kind) VALUES('godot','original','old','1',1,'syntax','gdscript_parse')");
 sql.exec(readFileSync(new URL('../cloud/migrations/0016-reliability.sql',import.meta.url),'utf8'));
 assert.equal(sql.prepare('SELECT version FROM gda_schema_version').get().version,16);
 assert.equal(sql.prepare('SELECT idea FROM jobs').get().idea,'existing task');
 assert.equal(sql.prepare('SELECT apk_bytes FROM green_apk_gates').get().apk_bytes,123);
 assert.equal(sql.prepare('SELECT fingerprint FROM build_error_memory').get().fingerprint,'original');
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM build_error_memory_v2').get().n,0);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM job_quality_metrics').get().n,0);
});
test('schema mismatch prevents manual writes, runner callbacks, syncing and cron dispatch',async(t)=>{
 const {env,sql}=realistic();
 const id=crypto.randomUUID();
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,auto_resume_budget,auto_resume_until,auto_resume_due_at,quota_deferred_at,quota_reason) VALUES(?,?,?,'waiting_quota',2,?,?,?,'local_cpu_budget')").run(id,'existing job','godot',Date.now()+600000,Date.now()-1000,Date.now()-1000);
 sql.prepare('UPDATE gda_schema_version SET version=15').run();
 const before=JSON.stringify(sql.prepare('SELECT * FROM jobs').all());
 let fetches=0;t.mock.method(globalThis,'fetch',async()=>{fetches++;throw Error('schema guard failed');});
 assert.equal((await (await worker.fetch(req('/health'),env)).json()).schema_ready,false);
 for(const [path,body,auth] of [
   ['/api/jobs',{idea:'New valid job',engine:'godot'},'test'],
   ['/api/jobs/'+id+'/resume-quota',{request_id:crypto.randomUUID()},'test'],
   ['/api/sync',{},'test'],
   ['/api/report',{id,status:'running'},'runner']
 ]) {
  const r=await worker.fetch(req(path,'POST',body,auth),env);
  assert.equal(r.status,503);assert.equal((await r.json()).code,'SCHEMA_MISMATCH');
 }
 let pending;await worker.scheduled({},env,{waitUntil(p){pending=p;}});await pending;
 assert.equal(fetches,0);assert.equal(JSON.stringify(sql.prepare('SELECT * FROM jobs').all()),before);
 // A matching marker alone is insufficient if a required table is missing.
 sql.prepare('UPDATE gda_schema_version SET version=16').run();
 sql.exec('DROP TABLE job_quality_metrics');
 const r=await worker.fetch(req('/api/jobs','POST',{idea:'New valid job',engine:'godot'}),env);
 assert.equal(r.status,503);assert.equal((await r.json()).code,'SCHEMA_MISMATCH');
 assert.equal(fetches,0);assert.equal(JSON.stringify(sql.prepare('SELECT * FROM jobs').all()),before);
});

test('quality report is private, null without real receipts, and refuses incompatible schema',async()=>{
 const {env,sql}=realistic();
 assert.equal((await worker.fetch(req('/api/quality-metrics','GET',null,'wrong'),env)).status,401);
 const result=await worker.fetch(req('/api/quality-metrics'),env);
 assert.equal(result.status,200);assert.deepEqual(await result.json(),{first_pass_rate:null,early_stops:null,avg_repairs:null,sample_size:0,window_days:30});
 sql.prepare('UPDATE gda_schema_version SET version=15').run();
 const locked=await worker.fetch(req('/api/quality-metrics'),env);
 assert.equal(locked.status,503);assert.equal((await locked.json()).code,'SCHEMA_MISMATCH');
});

// Regression for NEON KORIDOR: gate callback 403, report arrives before the
// workflow itself completes, but the independent gate job and receipt have passed.
test('verified report reconciles completed gate during active workflow; exact replay is read-only and conflicts fail closed',async(t)=>{
 const {env,sql}=realistic();env.RUNNER_OIDC_ENABLED='1';
 const id=crypto.randomUUID(),rid='76355',sha='9'.repeat(64),attempt=1,runUrl=uiRun+rid,artifact=runUrl+'/artifacts/456';
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,green_gate_required) VALUES(?,?,'godot','running',?,1)").run(id,'existing exact source',runUrl);
 const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),jwk=await crypto.subtle.exportKey('jwk',pair.publicKey),now=Math.floor(Date.now()/1000);
 const auth=async n=>{const prefix=b64({alg:'RS256',kid:'neon-report'})+'.'+b64({iss:'https://token.actions.githubusercontent.com',aud:'https://game-dev-agent.28berat28.workers.dev/api/report',repository:'PataraKutere/GAME-DEV-AGENT',repository_id:'1509208619',repository_owner_id:'349989376',ref:'refs/heads/main',event_name:'workflow_dispatch',workflow_ref:'PataraKutere/GAME-DEV-AGENT/.github/workflows/develop.yml@refs/heads/main',run_id:rid,run_attempt:String(n),iat:now-5,nbf:now-5,exp:now+240});return 'OIDC '+prefix+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,Buffer.from(prefix))).toString('base64url');};
 const token=await auth(attempt),wrongToken=await auth(2);
 const proof={schema:1,apk_sha256:sha,apk_bytes:27632972,syntax:true,smoke:true,arm64_sign:true};
 const data=Buffer.from(JSON.stringify({run_id:rid,run_attempt:attempt,job_id:id,workflow:'develop.yml',proof})),name=Buffer.from('green-gate-receipt.json');
 // Actual single-file stored ZIP, as supplied by GitHub artifact download.
 const l=Buffer.alloc(30),c=Buffer.alloc(46),e=Buffer.alloc(22);l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt32LE(data.length,18);l.writeUInt32LE(data.length,22);l.writeUInt16LE(name.length,26);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt32LE(data.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(name.length,28);e.writeUInt32LE(0x06054b50);e.writeUInt16LE(1,8);e.writeUInt16LE(1,10);e.writeUInt32LE(c.length+name.length,12);e.writeUInt32LE(l.length+name.length+data.length,16);const zip=Buffer.concat([l,name,data,c,name,e]);
 const digest='sha256:'+Buffer.from(await crypto.subtle.digest('SHA-256',zip)).toString('hex');
 let gateReady=false,downloads=0,runState='in_progress',receiptDigest=digest,hideArtifact=false;
 const records=()=>[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success',steps:[{name:'Verify syntax and build',conclusion:'success'},{name:'Prepare gameplay result summary',conclusion:'success'}]},{name:'green-gate',conclusion:gateReady?'success':null,steps:[{name:'Independently hash actual APK',conclusion:gateReady?'success':null}]}];
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(url.endsWith('/.well-known/jwks'))return Response.json({keys:[{...jwk,kid:'neon-report',alg:'RS256'}]});
  if(url===ghRepo+'/actions/runs/'+rid)return Response.json({id:Number(rid),event:'workflow_dispatch',display_title:'GDA | '+id,status:runState,conclusion:runState==='completed'?'failure':null,run_attempt:attempt,path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:records()});
  if(url.endsWith('/artifacts?per_page=100'))return hideArtifact?Response.json({artifacts:[]}):Response.json({artifacts:[{name:'verified-game-build',id:456,size_in_bytes:27633000,expired:false},{name:'green-gate-receipt',id:457,size_in_bytes:zip.length,expired:false,digest:receiptDigest}]});
  if(url.endsWith('/actions/artifacts/457/zip')){downloads++;return new Response(null,{status:302,headers:{Location:'https://productionresultssa15.blob.core.windows.net/results/fixture.zip?sig=fixture'}});}
  if(url.startsWith('https://productionresultssa15.blob.core.windows.net/'))return new Response(zip,{headers:{'Content-Type':'application/zip','Content-Length':String(zip.length)}});
  throw Error('unexpected '+url);
 });
 const b={id,status:'verified',detail:'build passed',run_url:runUrl,run_attempt:attempt,apk_sha256:sha};
 const post=(body=b,authorization=token)=>worker.fetch(new Request('https://unit.test/api/report',{method:'POST',headers:{Authorization:authorization},body:JSON.stringify(body)}),env);
 assert.equal((await post(b,wrongToken)).status,401);
 assert.equal((await post(b,'Bearer runner')).status,401);
 assert.equal((await post()).status,425);assert.equal(sql.prepare('SELECT COUNT(*) n FROM green_apk_gates').get().n,0);
 gateReady=true;receiptDigest='sha256:'+'0'.repeat(64);assert.equal((await post()).status,425);assert.equal(sql.prepare('SELECT COUNT(*) n FROM green_apk_gates').get().n,0);
 receiptDigest=digest;
 const first=await post();assert.equal(first.status,200);const a=await first.json();assert.equal(a.idempotency_key,id+':1:'+sha);assert.equal(a.updated,1);assert.equal(a.idempotent,false);
 const before=sql.prepare('SELECT * FROM jobs WHERE id=?').get(id),history=sql.prepare('SELECT * FROM job_events').all(),gates=sql.prepare('SELECT * FROM green_apk_gates').all(),n=downloads;
 assert.equal(before.apk_sha256,sha);assert.equal(before.artifact_url,artifact);assert.equal(before.status,'verified');assert.equal(history.length,1);assert.equal(gates.length,1);
 const again=await post({...b,detail:'duplicate must not overwrite'});assert.equal(again.status,200);assert.deepEqual(await again.json(),{updated:0,idempotent:true,idempotency_key:id+':1:'+sha,apk_sha256:sha});assert.equal(downloads,n);
 assert.deepEqual(sql.prepare('SELECT * FROM jobs WHERE id=?').get(id),before);assert.deepEqual(sql.prepare('SELECT * FROM job_events').all(),history);assert.deepEqual(sql.prepare('SELECT * FROM green_apk_gates').all(),gates);
 assert.equal((await post({...b,apk_sha256:'8'.repeat(64)})).status,409);assert.equal((await post({...b,run_attempt:2},wrongToken)).status,409);
 assert.equal((await post({id,status:'verified',detail:'legacy replay',run_url:runUrl})).status,200);
 // A stale in-progress cron sync must not clear a completed report's hash or link.
 await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env);const afterSync=sql.prepare('SELECT * FROM jobs WHERE id=?').get(id);assert.equal(afterSync.status,'verified');assert.equal(afterSync.apk_sha256,sha);assert.equal(afterSync.artifact_url,artifact);
 // A duplicate received simultaneously with another reply is also read-only.
 const both=await Promise.all([post(),post()]);for(const response of both){assert.equal(response.status,200);assert.equal((await response.json()).idempotent,true);}
 // A later terminal sync with temporary missing artifact metadata cannot remove
 // an already trusted exact-attempt D1 result.
 runState='completed';hideArtifact=true;sql.prepare('UPDATE jobs SET synced_at=NULL WHERE id=?').run(id);await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env);
 const still=sql.prepare('SELECT * FROM jobs WHERE id=?').get(id);assert.equal(still.status,'verified');assert.equal(still.apk_sha256,sha);assert.equal(still.artifact_url,artifact);
 sql.prepare('UPDATE jobs SET cancel_requested_at=123 WHERE id=?').run(id);assert.equal((await post()).status,409);
});

test('explicit new 3D starter dispatch selects separate template and immutable scope, while 2D is unchanged',async(t)=>{
 const {env,sql}=realistic(),{TEMPLATE_3D,TEMPLATE_2D}=await import('../cloud/template-profile.mjs');let inputs=[];
 t.mock.method(globalThis,'fetch',async(url,o)=>{if(url.endsWith('/dispatches')){inputs.push(JSON.parse(o.body).inputs);return new Response(null,{status:204});}throw Error(url);});
 const id=crypto.randomUUID(),body={request_id:id,engine:'godot',idea:'Build a 3D starter',template_profile:'3d_starter'};
 assert.equal((await worker.fetch(req('/api/jobs','POST',body),env)).status,201);assert.equal(inputs[0].template_profile,'3d_starter');assert.equal(inputs[0].template_version,TEMPLATE_3D);assert.equal(JSON.parse(inputs[0].known_error_fingerprints).template_version,TEMPLATE_3D);
 const row=sql.prepare('SELECT * FROM jobs WHERE id=?').get(id);assert.equal(JSON.parse(row.dispatch_inputs_json).template_profile,'3d_starter');assert.equal(row.error_template_version,TEMPLATE_3D);
 assert.equal((await worker.fetch(req('/api/jobs','POST',body),env)).status,200);assert.equal(inputs.length,1);
 assert.equal((await worker.fetch(req('/api/jobs','POST',{...body,template_profile:'green2d'}),env)).status,409);
 const two=await worker.fetch(req('/api/jobs','POST',{engine:'godot',idea:'Build a normal 2D starter'}),env);assert.equal(two.status,201);assert.equal(inputs[1].template_profile,undefined);assert.equal(JSON.parse(inputs[1].known_error_fingerprints).template_version,TEMPLATE_2D);
 assert.equal((await worker.fetch(req('/api/jobs','POST',{engine:'three',idea:'Invalid pairing',template_profile:'3d_starter'}),env)).status,400);
});


test('historical 3D source recovery remains pinned to original manifest, scope and receipt',async(t)=>{
 const {env,sql}=realistic(),{TEMPLATE_3D_V1}=await import('../cloud/template-profile.mjs'),id=crypto.randomUUID(),child=crypto.randomUUID(),rid='87213',scope='a'.repeat(64);let actual;
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,dispatch_inputs_json,error_template_version,error_scope) VALUES(?,?,'godot','verified',?,?,?,?)").run(id,'verified historical 3D',uiRun+rid,JSON.stringify({template_profile:'3d_starter'}),TEMPLATE_3D_V1,scope);
 t.mock.method(globalThis,'fetch',async(url,o)=>{if(url.endsWith('/runs/'+rid))return Response.json({id:Number(rid),event:'workflow_dispatch',status:'completed',display_title:'GDA | '+id});if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success'}]});if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[{name:'verified-game-build',size_in_bytes:50,expired:false}]});if(url.endsWith('/dispatches')){actual=JSON.parse(o.body).inputs;return new Response(null,{status:204});}throw Error(url);});
 const r=await worker.fetch(req('/api/jobs/'+id+'/rebuild-verified','POST',{request_id:child}),env);assert.equal(r.status,201);assert.equal(actual.template_profile,'3d_starter');assert.equal(actual.template_version,TEMPLATE_3D_V1);assert.equal(JSON.parse(actual.known_error_fingerprints).scope,scope);const entry=sql.prepare('SELECT * FROM jobs WHERE id=?').get(child);assert.equal(entry.error_template_version,TEMPLATE_3D_V1);assert.equal(entry.error_scope,scope);assert.equal(JSON.parse(entry.dispatch_inputs_json).template_version,TEMPLATE_3D_V1);
});


test('explicit creator3d dispatch is opt-in, exact-version and idempotent; locked modes unchanged',async(t)=>{
 const {env,sql}=realistic(),{TEMPLATE_CREATOR_3D,TEMPLATE_3D}=await import('../cloud/template-profile.mjs');let sent=[];
 t.mock.method(globalThis,'fetch',async(url,o)=>{if(url.endsWith('/dispatches')){sent.push(JSON.parse(o.body).inputs);return new Response(null,{status:204});}throw Error(url);});
 const id=crypto.randomUUID(),body={request_id:id,engine:'godot',idea:'Build a distinct 3D obstacle course',template_profile:'creator3d'};
 const r=await worker.fetch(req('/api/jobs','POST',body),env);assert.equal(r.status,201);
 assert.equal(sent.length,1);assert.equal(sent[0].template_profile,'creator3d');assert.equal(sent[0].template_version,TEMPLATE_CREATOR_3D);
 const row=sql.prepare('SELECT * FROM jobs WHERE id=?').get(id),snapshot=JSON.parse(row.dispatch_inputs_json);
 assert.equal(snapshot.template_profile,'creator3d');assert.equal(snapshot.template_version,TEMPLATE_CREATOR_3D);assert.equal(row.error_template_version,TEMPLATE_CREATOR_3D);assert.equal(row.green_gate_required,1);
 assert.equal(JSON.parse(sent[0].known_error_fingerprints).template_version,TEMPLATE_CREATOR_3D);
 assert.equal((await worker.fetch(req('/api/jobs','POST',body),env)).status,200);assert.equal(sent.length,1);
 assert.equal((await worker.fetch(req('/api/jobs','POST',{...body,template_profile:'3d_starter'}),env)).status,409);assert.equal(sent.length,1);
 assert.equal((await worker.fetch(req('/api/jobs','POST',{engine:'three',idea:'Invalid mode pairing',template_profile:'creator3d'}),env)).status,400);
 assert.equal((await worker.fetch(req('/api/jobs','POST',{engine:'godot',idea:'Invalid creator project pairing',project_id:'existing',template_profile:'creator3d'}),env)).status,400);
 assert.equal((await worker.fetch(req('/api/jobs','POST',{engine:'godot',idea:'Locked 3D unchanged',template_profile:'3d_starter'}),env)).status,201);assert.equal(sent[1].template_version,TEMPLATE_3D);
});
test('creator3d continuation preserves exact source and version scope',async(t)=>{
 const {env,sql}=realistic(),{TEMPLATE_CREATOR_3D}=await import('../cloud/template-profile.mjs'),id=crypto.randomUUID(),child=crypto.randomUUID(),rid='87214',scope='b'.repeat(64);let actual;
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,dispatch_inputs_json,error_template_version,error_scope) VALUES(?,?,'godot','verified',?,?,?,?)").run(id,'verified creator 3D',uiRun+rid,JSON.stringify({template_profile:'creator3d',template_version:TEMPLATE_CREATOR_3D}),TEMPLATE_CREATOR_3D,scope);
 t.mock.method(globalThis,'fetch',async(url,o)=>{if(url.endsWith('/runs/'+rid))return Response.json({id:Number(rid),event:'workflow_dispatch',status:'completed',display_title:'GDA | '+id});if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success'}]});if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[{name:'verified-game-build',size_in_bytes:50,expired:false}]});if(url.endsWith('/dispatches')){actual=JSON.parse(o.body).inputs;return new Response(null,{status:204});}throw Error(url);});
 const r=await worker.fetch(req('/api/jobs/'+id+'/rebuild-verified','POST',{request_id:child}),env);assert.equal(r.status,201);assert.equal(actual.template_profile,'creator3d');assert.equal(actual.template_version,TEMPLATE_CREATOR_3D);assert.equal(JSON.parse(actual.known_error_fingerprints).scope,scope);
 const entry=sql.prepare('SELECT * FROM jobs WHERE id=?').get(child);assert.equal(entry.error_template_version,TEMPLATE_CREATOR_3D);assert.equal(entry.error_scope,scope);assert.equal(JSON.parse(entry.dispatch_inputs_json).template_profile,'creator3d');
});

function recoveryZip(files){
 let offset=0;const locals=[],central=[];
 for(const [path,value] of Object.entries(files)){
  const name=Buffer.from(path),data=Buffer.from(typeof value==='string'?value:JSON.stringify(value)),l=Buffer.alloc(30),c=Buffer.alloc(46);
  l.writeUInt32LE(0x04034b50);l.writeUInt32LE(data.length,18);l.writeUInt32LE(data.length,22);l.writeUInt16LE(name.length,26);
  c.writeUInt32LE(0x02014b50);c.writeUInt32LE(data.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(name.length,28);c.writeUInt32LE(offset,42);
  locals.push(l,name,data);central.push(c,name);offset+=l.length+name.length+data.length;
 }
 const directory=Buffer.concat(central),e=Buffer.alloc(22),n=Object.keys(files).length;
 e.writeUInt32LE(0x06054b50);e.writeUInt16LE(n,8);e.writeUInt16LE(n,10);e.writeUInt32LE(directory.length,12);e.writeUInt32LE(offset,16);
 return Buffer.concat([...locals,directory,e]);
}
test('creator3d autonomous generation recovery claims exact private source, bounded two generations, and rejects missing proof',async(t)=>{
 const {env,sql}=realistic(),{TEMPLATE_CREATOR_3D}=await import('../cloud/template-profile.mjs');
 const id=crypto.randomUUID(),old=crypto.randomUUID(),repeat=crypto.randomUUID(),cancelled=crypto.randomUUID(),now=Date.now(),scope='e'.repeat(64),idea='Exact original mission',exact=idea+' preserved instructions',tree='a'.repeat(40),head='b'.repeat(40);
 const snapshot={idea,engine:'godot',template_profile:'creator3d',template_version:TEMPLATE_CREATOR_3D,publish_apk:'true'};
 const insert=sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,dispatch_inputs_json,error_template_version,error_scope,stopped_step,auto_resume_budget,auto_resume_until,repeated_error,cancel_requested_at) VALUES(?,?,'godot','partial_blocked',?,?,?,?, 'generate',2,?,?,?)");
 insert.run(id,idea,uiRun+'71221',JSON.stringify(snapshot),TEMPLATE_CREATOR_3D,scope,now+3600000,0,null);
 insert.run(old,'LOST STATION',uiRun+'71222',JSON.stringify({idea:'LOST STATION',engine:'godot'}),'c'.repeat(64),scope,now+3600000,0,null);
 insert.run(repeat,idea,uiRun+'71223',JSON.stringify(snapshot),TEMPLATE_CREATOR_3D,scope,now+3600000,1,null);
 insert.run(cancelled,idea,uiRun+'71224',JSON.stringify(snapshot),TEMPLATE_CREATOR_3D,scope,now+3600000,0,now);
 let sourceId=id,rid='71221',busy=true,corrupt=false,missing=false,sent=[],reads=0;
 const bytes=recoveryZip({'game/demirgame-profile.json':{schema:2,profile:'creator3d',template_version:TEMPLATE_CREATOR_3D},'game/project.godot':'fixed','game/main.tscn':'fixed','game/export_presets.cfg':'fixed','game/src/main.gd':'fixture','scope-baseline.json':{schema:1,policy:'creator3d',files:{}},'game-mission.json':{schema:1,engine:'godot',idea,exact,mode:'generation',initial_tree:tree},'game-report.pending.json':{schema:2,engine:'godot',idea:exact,tree,tasks:[],depths:[],completed:[],split_budget:5,batch:{index:0,total:1,needs_plan:true}}});
 const digest='sha256:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
 const metadata=()=>({name:'generated-source',id:461,expired:false,size_in_bytes:bytes.length,digest,expires_at:'2099-01-01T00:00:00Z',workflow_run:{id:Number(rid),head_sha:head}});
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(url.includes('/workflows/develop.yml/runs?event=workflow_dispatch&status='))return Response.json({total_count:busy?1:0,workflow_runs:busy?[{id:999}]:[]});
  if(url.endsWith('/runs/'+rid))return Response.json({id:Number(rid),display_title:'GDA | '+sourceId,event:'workflow_dispatch',head_sha:head,status:'completed',run_attempt:1,conclusion:'failure',path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'failure',steps:[{name:'Generate scoped patches',conclusion:'failure'},{name:'Verify cumulative model patch scope',conclusion:'success'}]},{name:'verify',conclusion:'skipped'},{name:'green-gate',conclusion:'skipped'}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:missing?[]:[metadata()]});
  if(url.endsWith('/actions/artifacts/461'))return Response.json(metadata());
  if(url.endsWith('/actions/artifacts/461/zip'))return new Response(null,{status:302,headers:{Location:'https://productionresultssa0.blob.core.windows.net/results/fixture.zip?sig=mock'}});
  if(url.startsWith('https://productionresultssa0.blob.core.windows.net/')){reads++;const raw=Buffer.from(bytes);if(corrupt)raw[raw.length-1]^=1;return new Response(raw,{headers:{'Content-Type':'application/zip','Content-Length':String(raw.length)}});}
  if(url.endsWith('/dispatches')){sent.push(JSON.parse(o.body).inputs);return new Response(null,{status:204});}
  throw Error('unexpected '+url);
 });
 const cron=()=>{let pending;worker.scheduled({},env,{waitUntil(p){pending=p}});return pending;};
 await cron();assert.equal(sent.length,0);assert.equal(reads,0);
 busy=false;sql.prepare('UPDATE jobs SET auto_resume_due_at=? WHERE id=?').run(Date.now()-1,id);
 await Promise.all([cron(),cron()]);assert.equal(sent.length,1);assert.equal(reads,1);
 let child=sent[0].job_id;
 assert.equal(sent[0].resume_run,rid);assert.equal(sent[0].idea,idea);assert.equal(sent[0].template_profile,'creator3d');assert.equal(sent[0].publish_apk,'false');assert.equal(sent[0].push_branch,'false');assert.equal(JSON.parse(sent[0].known_error_fingerprints).scope,scope);
 assert.equal(sql.prepare('SELECT auto_resume_budget FROM jobs WHERE id=?').get(child).auto_resume_budget,1);
 assert.equal(sql.prepare('SELECT auto_resume_budget FROM jobs WHERE id=?').get(id).auto_resume_budget,1);
 sourceId=child;rid='71225';
 sql.prepare("UPDATE jobs SET status='partial_blocked',stopped_step='generate',run_url=?,auto_resume_due_at=? WHERE id=?").run(uiRun+rid,Date.now()-1,child);
 await cron();assert.equal(sent.length,2);
 const grand=sent[1].job_id;assert.equal(sql.prepare('SELECT auto_resume_budget FROM jobs WHERE id=?').get(grand).auto_resume_budget,0);
 sql.prepare("UPDATE jobs SET status='partial_blocked',stopped_step='generate',run_url=? WHERE id=?").run(uiRun+'71226',grand);
 await cron();assert.equal(sent.length,2);
 for(const untouched of [old,repeat,cancelled])assert.equal(sql.prepare('SELECT recovered_by FROM jobs WHERE id=?').get(untouched).recovered_by,null);
 const bad=crypto.randomUUID();sourceId=bad;rid='71227';
 insert.run(bad,idea,uiRun+rid,JSON.stringify(snapshot),TEMPLATE_CREATOR_3D,scope,now+3600000,0,null);
 corrupt=true;await cron();assert.equal(sent.length,2);assert.equal(sql.prepare('SELECT recovered_by FROM jobs WHERE id=?').get(bad).recovered_by,null);assert.equal(sql.prepare('SELECT auto_resume_budget FROM jobs WHERE id=?').get(bad).auto_resume_budget,0);
 const absent=crypto.randomUUID();sourceId=absent;rid='71228';
 insert.run(absent,idea,uiRun+rid,JSON.stringify(snapshot),TEMPLATE_CREATOR_3D,scope,now+3600000,0,null);
 corrupt=false;missing=true;await cron();assert.equal(sent.length,2);assert.equal(sql.prepare('SELECT auto_resume_budget FROM jobs WHERE id=?').get(absent).auto_resume_budget,0);
});

test('verified creator quota source renews only while new committed work is observed',async(t)=>{
 const {env,sql}=realistic(),{TEMPLATE_CREATOR_3D}=await import('../cloud/template-profile.mjs'),id=crypto.randomUUID(),now=Date.now(),rid='87390',head='f'.repeat(40),tree='a'.repeat(40),idea='Exact continuous creator mission';
 const snapshot={idea,engine:'godot',template_profile:'creator3d',template_version:TEMPLATE_CREATOR_3D};
 sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,dispatch_inputs_json,auto_resume_budget,auto_resume_until,auto_resume_due_at,quota_reason,quota_deferred_at,agent_progress_json) VALUES(?,?,'godot','waiting_quota',?,?,1,?,?,?, ?,?)").run(id,idea,uiRun+rid,JSON.stringify(snapshot),now+3600000,now-1,'local_cpu_budget',now-60000,JSON.stringify({completed:1}));
 const task={title:'Next feature',acceptance:'Add HUD',files:['src/main.gd']},accepted=[{status:'static_pass',commit:'b'.repeat(40)}];
 let sourceId=id,sourceRid=rid,sent=[];
 let bytes,digest;
 async function archive(){
  bytes=recoveryZip({'game/demirgame-profile.json':{schema:2,profile:'creator3d',template_version:TEMPLATE_CREATOR_3D},'game/project.godot':'fixed','game/main.tscn':'fixed','game/export_presets.cfg':'fixed','game/src/main.gd':'fixture','scope-baseline.json':{schema:1,policy:'creator3d',files:{}},'game-mission.json':{schema:1,engine:'godot',idea,exact:idea,mode:'generation',initial_tree:tree},'game-report.pending.json':{schema:2,engine:'godot',idea,tree,tasks:[task],depths:[0],completed:accepted,split_budget:5,batch:{index:0,total:1,needs_plan:false}},'game-report.json':[...accepted,{status:'deferred',task,quota_reason:'local_cpu_budget'}]});
  digest='sha256:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 }
 await archive();
 const meta=()=>({name:'generated-source',id:462,expired:false,size_in_bytes:bytes.length,digest,expires_at:'2099-01-01T00:00:00Z',workflow_run:{id:Number(sourceRid),head_sha:head}});
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(url.includes('/workflows/develop.yml/runs?event=workflow_dispatch&status='))return Response.json({total_count:0,workflow_runs:[]});
  if(url.endsWith('/runs/'+sourceRid))return Response.json({id:Number(sourceRid),event:'workflow_dispatch',display_title:'GDA | '+sourceId,status:'completed',head_sha:head,run_attempt:1,conclusion:'failure',path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
  if(url.endsWith('/jobs?per_page=50'))return Response.json({jobs:[{name:'generate',conclusion:'failure',steps:[{name:'Record quota deferred',conclusion:'success'},{name:'Verify cumulative model patch scope',conclusion:'success'}]},{name:'verify',conclusion:'skipped'}]});
  if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[meta()]});
  if(url.endsWith('/actions/artifacts/462'))return Response.json(meta());
  if(url.endsWith('/actions/artifacts/462/zip'))return new Response(null,{status:302,headers:{Location:'https://productionresultssa0.blob.core.windows.net/results/fixture.zip?sig=mock'}});
  if(url.startsWith('https://productionresultssa0.blob.core.windows.net/'))return new Response(bytes,{headers:{'Content-Type':'application/zip','Content-Length':String(bytes.length)}});
  if(url.endsWith('/dispatches')){sent.push(JSON.parse(o.body).inputs);return new Response(null,{status:204});}
  throw Error(url);
 });
 const cron=()=>{let pending;worker.scheduled({},env,{waitUntil(p){pending=p}});return pending;};
 await cron();assert.equal(sent.length,1);
 const child=sent[0].job_id,row=sql.prepare('SELECT auto_resume_budget,auto_resume_until FROM jobs WHERE id=?').get(child);
 assert.equal(row.auto_resume_budget,2);assert.ok(row.auto_resume_until>now+3600000);
 sourceId=child;sourceRid='87391';sql.prepare("UPDATE jobs SET status='waiting_quota',run_url=?,quota_reason='local_cpu_budget',quota_deferred_at=?,auto_resume_due_at=?,agent_progress_json=? WHERE id=?").run(uiRun+sourceRid,now-1000,now-1,JSON.stringify({completed:1}),child);
 await cron();assert.equal(sent.length,2);
 const next=sql.prepare('SELECT auto_resume_budget FROM jobs WHERE id=?').get(sent[1].job_id);
 assert.equal(next.auto_resume_budget,1,'repeated same committed checkpoint must spend retry');
});
