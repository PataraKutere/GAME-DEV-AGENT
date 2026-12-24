import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {knownErrorFingerprints,lookupErrorFingerprint,storeErrorMemory,parseErrorReceiptZip,reconcileErrorMemory,validateErrorReceipt,prepareErrorContext,ERROR_TEMPLATE_VERSION,pruneExpiredErrorMemory} from '../cloud/error-memory.mjs';
const url='https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/',fingerprint='a'.repeat(64),scope='b'.repeat(64);
const stages=[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'failure',steps:[{name:'Record first build error receipt',conclusion:'success'}]}];
const generation=[{name:'generate',conclusion:'failure',steps:[{name:'Record first generation error receipt',conclusion:'success'}]},{name:'verify',conclusion:'skipped'}];
function setup(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../cloud/schema.sql',import.meta.url),'utf8'));
 const DB={prepare(query){let args=[];return {bind(...a){args=a;return this},async run(){return {meta:{changes:sql.prepare(query).run(...args).changes}}},async first(){return sql.prepare(query).get(...args)},async all(){return {results:sql.prepare(query).all(...args)}}}},async batch(items){sql.exec('BEGIN');try{const out=[];for(const item of items)out.push(await item.run());sql.exec('COMMIT');return out;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const env={DB};
 function job(rid,engine='godot',status='partial_blocked'){
  const id=crypto.randomUUID();sql.prepare('INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,?,?,?)').run(id,'fixture',engine,status,url+rid);
  sql.prepare('UPDATE jobs SET error_template_version=?,error_scope=? WHERE id=?').run(ERROR_TEMPLATE_VERSION,scope,id);
  const row=sql.prepare('SELECT * FROM jobs WHERE id=?').get(id);
  const run={id:Number(rid),run_attempt:1,display_title:'GDA | '+id,path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'},event:'workflow_dispatch',status:'completed',conclusion:'failure',head_sha:'c'.repeat(40)};
  const receipt={schema:2,template_version:ERROR_TEMPLATE_VERSION,scope,job_id:id,run_id:rid,run_attempt:1,fingerprint,stopped_step:'syntax',repeat:false,error_kind:'gdscript_parse'};
  return {row,run,receipt};
 }
 return {sql,env,job};
}
function zip(receipt,name='error-memory-receipt.json'){
 const n=Buffer.from(name),b=Buffer.from(JSON.stringify(receipt)),local=Buffer.alloc(30),central=Buffer.alloc(46),end=Buffer.alloc(22);
 local.writeUInt32LE(0x04034b50);local.writeUInt32LE(b.length,18);local.writeUInt32LE(b.length,22);local.writeUInt16LE(n.length,26);
 central.writeUInt32LE(0x02014b50);central.writeUInt32LE(b.length,20);central.writeUInt32LE(b.length,24);central.writeUInt16LE(n.length,28);
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(46+n.length,12);end.writeUInt32LE(30+n.length+b.length,16);
 return Buffer.concat([local,n,b,central,n,end]);
}
test('first fingerprint immutable, same-run replay not repeat, next same-engine failure recognized',async()=>{
 const {env,sql,job}=setup(),a=job('123'),b=job('124'),other=job('125','canvas');
 assert.equal(await storeErrorMemory(env,a.row,a.run,stages,{...a.receipt,error_kind:'raw text'}),false);
 assert.equal(await storeErrorMemory(env,a.row,{...a.run,path:'.github/workflows/evil.yml'},stages,a.receipt),false);
 assert.equal(await storeErrorMemory(env,a.row,a.run,[...stages,{name:'report',steps:[{name:'Record quota deferred',conclusion:'success'}]}],a.receipt),false);
 assert.deepEqual(await storeErrorMemory(env,a.row,a.run,stages,a.receipt),{recognized:false});
 assert.deepEqual(await storeErrorMemory(env,a.row,a.run,stages,{...a.receipt,repeat:true}),{recognized:false});
 assert.deepEqual((await knownErrorFingerprints(env,b.row)).map(x=>x.fingerprint),[fingerprint]);assert.deepEqual(await knownErrorFingerprints(env,other.row),[]);
 assert.deepEqual(await lookupErrorFingerprint(env,b.row,b.run,fingerprint),{recognized:true,reason:'same_error_seen'});
 assert.deepEqual(await lookupErrorFingerprint(env,other.row,other.run,fingerprint),{recognized:false,reason:'new_error'});
 assert.deepEqual(await storeErrorMemory(env,b.row,b.run,generation,b.receipt),{recognized:true});
 const stored=sql.prepare('SELECT repeated_error,stopped_step,error_kind FROM jobs WHERE id=?').get(b.row.id);
 assert.deepEqual({...stored},{repeated_error:1,stopped_step:'syntax',error_kind:'gdscript_parse'});
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM build_error_memory_v2').get().n,1);
});
test('bounded artifact digest and canonical exact job/run/attempt required for fallback',async()=>{
 const {env,job}=setup(),a=job('555'),bytes=zip(a.receipt);
 assert.deepEqual(await parseErrorReceiptZip(bytes),a.receipt);
 await assert.rejects(()=>parseErrorReceiptZip(zip(a.receipt,'other.json')));
 await assert.rejects(()=>parseErrorReceiptZip(new Uint8Array(9000)));
 assert.equal(validateErrorReceipt({...a.receipt,repeat:'yes'}),null);
 const digest='sha256:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
 let bad=false;const artifact={id:555,name:'error-memory-receipt',expired:false,size_in_bytes:bytes.length,digest,workflow_run:{id:555,head_sha:a.run.head_sha},expires_at:'2099-01-01T00:00:00Z'};
 const gh=async(_env,path)=>path.includes('/artifacts?')?Response.json({artifacts:[artifact]}):Response.json({...artifact,digest:bad?'sha256:'+'b'.repeat(64):digest});
 assert.equal(await reconcileErrorMemory(env,gh,a.run,stages,a.row,async()=>new Response(bytes.subarray(1))),false);
 bad=true;assert.equal(await reconcileErrorMemory(env,gh,a.run,stages,a.row,async()=>new Response(bytes)),false);
 bad=false;assert.deepEqual(await reconcileErrorMemory(env,gh,a.run,stages,a.row,async()=>new Response(bytes)),{recognized:false});
});
test('0015 preserves old jobs and adds no fabricated error',()=>{
 const sql=new DatabaseSync(':memory:');sql.exec("CREATE TABLE jobs(id TEXT PRIMARY KEY,idea TEXT);INSERT INTO jobs VALUES('saved','unchanged')");
 sql.exec(readFileSync(new URL('../cloud/migrations/0015-error-memory.sql',import.meta.url),'utf8'));
 const row=sql.prepare('SELECT * FROM jobs').get();assert.equal(row.idea,'unchanged');assert.equal(row.first_error_fingerprint,null);assert.equal(row.repeated_error,null);assert.equal(sql.prepare('SELECT COUNT(*) n FROM build_error_memory').get().n,0);
});
test('authenticated runner lookup and real dispatch inject bounded known fingerprints without altering mission',async(t)=>{
 const {env,job,sql}=setup(),a=job('777'),b=job('778');
 Object.assign(env,{PANEL_TOKEN:'panel',RUNNER_TOKEN:'runner',GITHUB_TOKEN:'fake'});
 await storeErrorMemory(env,a.row,a.run,stages,a.receipt);
 const {default:worker}=await import('../cloud/worker.mjs');let input,calls=0;
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  calls++;
  if(url.endsWith('/actions/runs/778'))return Response.json(b.run);
  if(url.endsWith('/dispatches')){input=JSON.parse(opts.body).inputs;return new Response(null,{status:204});}
  throw Error('unexpected '+url);
 });
 const req=(path,auth,body)=>new Request('https://unit.test'+path,{method:'POST',headers:{Authorization:'Bearer '+auth},body:JSON.stringify(body)});
 const body={job_id:b.row.id,run_id:'778',fingerprint};
 assert.equal((await worker.fetch(req('/api/runner/error-fingerprint','panel',body),env)).status,401);assert.equal(calls,0);
 assert.deepEqual(await(await worker.fetch(req('/api/runner/error-fingerprint','runner',body),env)).json(),{recognized:true,reason:'same_error_seen'});
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM build_error_memory_v2').get().n,1);
 const reply=await worker.fetch(req('/api/jobs','panel',{engine:'godot',idea:'Improve existing fixture game'}),env);
 assert.equal(reply.status,201);
 assert.deepEqual(JSON.parse(input.known_error_fingerprints).entries,[]); // unrelated anonymous game never shares memory
 const snap=JSON.parse(sql.prepare('SELECT dispatch_inputs_json FROM jobs WHERE id=?').get(input.job_id).dispatch_inputs_json);
 assert.equal(snap.idea,'Improve existing fixture game');assert.equal(snap.known_error_fingerprints,undefined);
});
test('post-export signature / gate failure persists first error without exposing a download',async()=>{
 const {env,sql,job}=setup(),a=job('779');
 const gateFailure=[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success'},{name:'green-gate',conclusion:'failure',steps:[{name:'Independently hash actual APK',conclusion:'failure'},{name:'Record first gate error receipt',conclusion:'success'}]}];
 const receipt={...a.receipt,stopped_step:'sign',error_kind:'signature'};
 assert.deepEqual(await storeErrorMemory(env,a.row,a.run,gateFailure,receipt),{recognized:false});
 assert.equal(sql.prepare('SELECT error_kind FROM jobs WHERE id=?').get(a.row.id).error_kind,'signature');
});

test('scoped V2 keys isolate project/source and template, age out after 30 days, preserve V1 audit',async()=>{
 const {env,sql,job}=setup(),a=job('200'),other=job('201'),version=job('202'),b=job('203'),legacy=job('204');
 assert.deepEqual(await storeErrorMemory(env,a.row,a.run,stages,a.receipt),{recognized:false});
 sql.prepare('UPDATE jobs SET error_scope=? WHERE id=?').run('d'.repeat(64),other.row.id);other.row.error_scope='d'.repeat(64);
 assert.deepEqual(await lookupErrorFingerprint(env,other.row,other.run,fingerprint),{recognized:false,reason:'new_error'});
 sql.prepare('UPDATE jobs SET error_template_version=? WHERE id=?').run('e'.repeat(64),version.row.id);version.row.error_template_version='e'.repeat(64);
 assert.deepEqual(await lookupErrorFingerprint(env,version.row,version.run,fingerprint),{recognized:false,reason:'new_error'});
 assert.equal(await storeErrorMemory(env,other.row,other.run,stages,other.receipt),false); // can't forge scope
 sql.exec("UPDATE build_error_memory_v2 SET first_seen_at=datetime('now','-30 days')");
 assert.deepEqual(await knownErrorFingerprints(env,b.row),[]);
 assert.deepEqual(await lookupErrorFingerprint(env,b.row,b.run,fingerprint),{recognized:false,reason:'new_error'});
 assert.deepEqual(await storeErrorMemory(env,b.row,b.run,stages,b.receipt),{recognized:false});
 assert.deepEqual(await storeErrorMemory(env,a.row,a.run,stages,a.receipt),{recognized:false}); // immutable historical receipt
 assert.equal(sql.prepare('SELECT first_job_id FROM build_error_memory_v2').get().first_job_id,b.row.id);
 const {template_version,...v1}=legacy.receipt;delete v1.scope;v1.schema=1;v1.repeat=true;
 assert.deepEqual(await storeErrorMemory(env,legacy.row,legacy.run,stages,v1),{recognized:false});
 assert.equal(sql.prepare('SELECT repeated_error FROM jobs WHERE id=?').get(legacy.row.id).repeated_error,0);
});
test('transient and unknown receipts remain audit-only and do not populate memory',async()=>{
 const {env,sql,job}=setup();
 for(const [i,kind] of ['network','quota','timeout','unknown'].entries()){
  const a=job(String(300+i));assert.deepEqual(await storeErrorMemory(env,a.row,a.run,stages,{...a.receipt,error_kind:kind,repeat:true}),{recognized:false});
  assert.equal(sql.prepare('SELECT error_kind FROM jobs WHERE id=?').get(a.row.id).error_kind,kind);
 }
 assert.equal(sql.prepare('SELECT count(*) n FROM build_error_memory_v2').get().n,0);
});
test('same registered or lineage source gets durable context, anonymous roots remain isolated',async()=>{
 const {env,sql,job}=setup(),a=job('400'),b=job('401'),child=job('402'),p=job('403'),q=job('404');
 sql.exec("UPDATE jobs SET error_scope=NULL,error_template_version=NULL");
 sql.prepare('UPDATE jobs SET parent_job_id=? WHERE id=?').run(a.row.id,child.row.id);
 const ac=await prepareErrorContext(env,a.row.id),bc=await prepareErrorContext(env,b.row.id),cc=await prepareErrorContext(env,child.row.id);
 assert.equal(ac.scope,cc.scope);assert.notEqual(ac.scope,bc.scope);
 sql.prepare('INSERT INTO projects(id,repository,branch,memory) VALUES(?,?,?,?)').run('p','PataraKutere/game','main','');
 sql.prepare('UPDATE jobs SET project_id=? WHERE id=? OR id=?').run('p',p.row.id,q.row.id);
 const pc=await prepareErrorContext(env,p.row.id);
 sql.prepare('UPDATE projects SET branch=? WHERE id=?').run('other','p');
 const qc=await prepareErrorContext(env,q.row.id);assert.notEqual(pc.scope,qc.scope);
});

test('bounded TTL cleanup deletes only expired cache entries and keeps job history',async()=>{
 const {env,sql,job}=setup(),a=job('500'),fresh=job('501');
 await storeErrorMemory(env,a.row,a.run,stages,a.receipt);
 sql.exec("UPDATE build_error_memory_v2 SET first_seen_at=datetime('now','-30 days')");
 await storeErrorMemory(env,fresh.row,fresh.run,stages,{...fresh.receipt,fingerprint:'f'.repeat(64)});
 assert.equal(await pruneExpiredErrorMemory(env),1);
 assert.equal(sql.prepare('SELECT count(*) n FROM build_error_memory_v2').get().n,1);
 assert.equal(sql.prepare('SELECT first_error_fingerprint FROM jobs WHERE id=?').get(a.row.id).first_error_fingerprint,fingerprint);
});
