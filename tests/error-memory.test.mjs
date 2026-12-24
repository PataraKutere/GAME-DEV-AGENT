import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {knownErrorFingerprints,lookupErrorFingerprint,storeErrorMemory,parseErrorReceiptZip,reconcileErrorMemory,validateErrorReceipt} from '../cloud/error-memory.mjs';
const url='https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/',fingerprint='a'.repeat(64);
const stages=[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'failure',steps:[{name:'Record first build error receipt',conclusion:'success'}]}];
const generation=[{name:'generate',conclusion:'failure',steps:[{name:'Record first generation error receipt',conclusion:'success'}]},{name:'verify',conclusion:'skipped'}];
function setup(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../cloud/schema.sql',import.meta.url),'utf8'));
 const DB={prepare(query){let args=[];return {bind(...a){args=a;return this},async run(){return {meta:{changes:sql.prepare(query).run(...args).changes}}},async first(){return sql.prepare(query).get(...args)},async all(){return {results:sql.prepare(query).all(...args)}}}},async batch(items){sql.exec('BEGIN');try{const out=[];for(const item of items)out.push(await item.run());sql.exec('COMMIT');return out;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const env={DB};
 function job(rid,engine='godot',status='partial_blocked'){
  const id=crypto.randomUUID();sql.prepare('INSERT INTO jobs(id,idea,engine,status,run_url) VALUES(?,?,?,?,?)').run(id,'fixture',engine,status,url+rid);
  const row=sql.prepare('SELECT * FROM jobs WHERE id=?').get(id);
  const run={id:Number(rid),run_attempt:1,display_title:'GDA | '+id,path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'},event:'workflow_dispatch',status:'completed',conclusion:'failure',head_sha:'c'.repeat(40)};
  const receipt={schema:1,job_id:id,run_id:rid,run_attempt:1,fingerprint,stopped_step:'syntax',repeat:false,error_kind:'gdscript_parse'};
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
 assert.deepEqual(await knownErrorFingerprints(env,'godot'),[fingerprint]);assert.deepEqual(await knownErrorFingerprints(env,'canvas'),[]);
 assert.deepEqual(await lookupErrorFingerprint(env,b.row,b.run,fingerprint),{recognized:true,reason:'same_error_seen'});
 assert.deepEqual(await lookupErrorFingerprint(env,other.row,other.run,fingerprint),{recognized:false,reason:'new_error'});
 assert.deepEqual(await storeErrorMemory(env,b.row,b.run,generation,b.receipt),{recognized:true});
 const stored=sql.prepare('SELECT repeated_error,stopped_step,error_kind FROM jobs WHERE id=?').get(b.row.id);
 assert.deepEqual({...stored},{repeated_error:1,stopped_step:'syntax',error_kind:'gdscript_parse'});
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM build_error_memory').get().n,1);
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
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM build_error_memory').get().n,1);
 const reply=await worker.fetch(req('/api/jobs','panel',{engine:'godot',idea:'Improve existing fixture game'}),env);
 assert.equal(reply.status,201);
 assert.deepEqual(JSON.parse(input.known_error_fingerprints),[fingerprint]);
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
