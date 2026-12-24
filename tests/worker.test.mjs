import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cloud/worker.mjs';
const rows=[];
const DB={prepare(sql){return {args:[],bind(...x){this.args=x;return this;},async run(){if(sql.startsWith('INSERT'))rows.push({id:this.args[0],idea:this.args[1],engine:this.args[2],status:'queued'});return {meta:{changes:1}}},async all(){return {results:rows}}}}};
const env={DB,PANEL_TOKEN:'test'};
const req=(path,method='GET',body,auth='test')=>new Request('https://unit.test'+path,{method,headers:{Authorization:'Bearer '+auth},...(body?{body:JSON.stringify(body)}:{})});
test('health and UI',async()=>{assert.equal((await worker.fetch(req('/health'),env)).status,200);assert.match(await (await worker.fetch(req('/'),env)).text(),/Game Dev Agent/);});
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
test('failed 403 dispatch is retained without inventing success; run reconciliation yields verified artifact',async(t)=>{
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
 mode='sync';const s=await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env);assert.equal(s.status,200);const job=(await s.json()).job;assert.equal(job.status,'verified');assert.equal(job.artifact_url,uiRun+'123/artifacts/456');assert.equal(job.apk_url,null);const previous=calls;assert.equal((await (await worker.fetch(req('/api/jobs/'+id+'/sync','POST'),env)).json()).throttled,true);assert.equal(calls,previous);
});
test('runner callback cannot roll back completed job, or overwrite another run',async()=>{
 const {env,sql}=realistic();const id=crypto.randomUUID();sql.prepare('INSERT INTO jobs(id,idea,engine) VALUES(?,?,?)').run(id,'test project task','godot');
 const report=(status,run=123)=>worker.fetch(req('/api/report','POST',{id,status,detail:'test',run_url:uiRun+run},'runner'),env);
 assert.equal((await (await report('running')).json()).updated,1);assert.equal((await (await report('verified',777)).json()).updated,0);assert.equal((await (await report('verified')).json()).updated,1);assert.equal((await (await report('running')).json()).updated,0);assert.equal(sql.prepare('SELECT status FROM jobs').get().status,'verified');
});
test('explicit source recovery validates artifact and avoids duplicate dispatch',async(t)=>{
 const {env,sql}=realistic();const id=crypto.randomUUID();sql.prepare('INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,?,?,?)').run(id,'original game task','godot','failed',uiRun+'123');
 let input;let count=0;t.mock.method(globalThis,'fetch',async(url,o)=>{if(url.endsWith('/artifacts?per_page=100'))return Response.json({artifacts:[{name:'generated-source',size_in_bytes:50,expired:false}]});count++;input=JSON.parse(o.body).inputs;return new Response(null,{status:204})});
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
 const first=await sync();assert.equal(first.status,'verified');assert.equal(first.artifact_url,uiRun+rid+'/artifacts/999');assert.equal(artifacts,1);
 jobs=[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'skipped'},{name:'report',conclusion:'failure'}];
 const second=await sync();assert.equal(second.status,'failed');assert.equal(second.artifact_url,null);assert.equal(artifacts,1);
 sql.prepare("UPDATE jobs SET status='running' WHERE id=?").run(id);runStatus='in_progress';
 const third=await sync();assert.equal(third.status,'static_pass');assert.equal(artifacts,1);
 runStatus='completed';jobs=[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success'},{name:'release',conclusion:'failure'},{name:'report',conclusion:'failure'}];
 const fourth=await sync();assert.equal(fourth.status,'verified');assert.match(fourth.detail,/yayın tamamlanmadı/);assert.equal(fourth.apk_url,null);assert.ok(fourth.artifact_url);
});
