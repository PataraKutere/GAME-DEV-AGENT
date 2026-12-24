import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {getQualityMetrics,reconcileQualityMetrics,parseQualityReceiptZip,validateQualityReceipt} from '../cloud/quality-metrics.mjs';

const base='https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/';
const none={first_pass_rate:null,early_stops:null,avg_repairs:null,sample_size:0,window_days:30};
function setup(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../cloud/schema.sql',import.meta.url),'utf8'));
 const DB={prepare(query){let args=[];return {bind(...a){args=a;return this},async run(){return {meta:{changes:sql.prepare(query).run(...args).changes}}},async first(){return sql.prepare(query).get(...args)}}}};
 const env={DB};
 function fixture(rid,status='verified',fields={}){
  const id=crypto.randomUUID(),apk='a'.repeat(64);
  sql.prepare('INSERT INTO jobs(id,idea,engine,status,run_url,green_gate_required,apk_sha256,diagnostic,resume_mode) VALUES(?,?,?,?,?,1,?,?,?)').run(id,'fixture','godot',status,base+rid,apk,fields.diagnostic||0,fields.resume_mode||null);
  const row=sql.prepare('SELECT * FROM jobs WHERE id=?').get(id);
  const run={id:Number(rid),run_attempt:1,display_title:'GDA | '+id,path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'},event:'workflow_dispatch',status:'completed',conclusion:status==='verified'?'success':'failure',head_sha:'c'.repeat(40)};
  const jobs=[{name:'generate',conclusion:'success'},{name:'verify',conclusion:run.conclusion,steps:[{name:'Verify syntax and build',conclusion:run.conclusion},{name:'Record first build error receipt',conclusion:run.conclusion==='failure'?'success':'skipped'}]},{name:'green-gate',conclusion:run.conclusion==='success'?'success':'skipped',steps:[{name:'Independently hash actual APK',conclusion:run.conclusion==='success'?'success':'skipped'}]},{name:'report',status:'completed',completed_at:new Date(Date.now()-1000).toISOString(),steps:[{name:'Record quality metrics receipt',conclusion:'success'},{name:'Upload quality metrics receipt',conclusion:'success'}]}];
  const receipt={schema:1,job_id:id,run_id:rid,run_attempt:1,build_attempts:1,repairs:0,early_stop:false};
  return {row,run,jobs,receipt};
 }
 return {sql,env,fixture};
}
function zip(receipt,name='quality-metrics-receipt.json'){
 const n=Buffer.from(name),b=Buffer.from(JSON.stringify(receipt)),local=Buffer.alloc(30),central=Buffer.alloc(46),end=Buffer.alloc(22);
 local.writeUInt32LE(0x04034b50);local.writeUInt32LE(b.length,18);local.writeUInt32LE(b.length,22);local.writeUInt16LE(n.length,26);
 central.writeUInt32LE(0x02014b50);central.writeUInt32LE(b.length,20);central.writeUInt32LE(b.length,24);central.writeUInt16LE(n.length,28);
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(46+n.length,12);end.writeUInt32LE(30+n.length+b.length,16);
 return Buffer.concat([local,n,b,central,n,end]);
}
async function mock(f,bytes=zip(f.receipt)){
 const digest='sha256:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
 const a={id:554,name:'quality-metrics-receipt-'+f.run.run_attempt,expired:false,size_in_bytes:bytes.length,digest,workflow_run:{id:f.run.id,head_sha:f.run.head_sha},expires_at:'2099-01-01T00:00:00Z'};
 return {a,bytes,gh:async(_env,path)=>path.includes('/artifacts?')?Response.json({artifacts:[a]}):Response.json(a),stream:async()=>new Response(bytes)};
}
async function ingest(env,f,m){m=m||await mock(f);return reconcileQualityMetrics(env,m.gh,f.run,f.jobs,f.row,m.stream);}
test('30-day report counts real measured final runs, early stop, average repair; no synthetic empty results',async()=>{
 const {env,sql,fixture}=setup();assert.deepEqual(await getQualityMetrics(env),none);
 const first=fixture('101'),stop=fixture('102','partial_blocked'),repaired=fixture('103');
 stop.receipt.early_stop=true;repaired.receipt.build_attempts=3;repaired.receipt.repairs=2;
 assert.equal(await ingest(env,first),true);assert.equal(await ingest(env,stop),true);assert.equal(await ingest(env,repaired),true);
 assert.deepEqual(await getQualityMetrics(env),{first_pass_rate:33.33,early_stops:1,avg_repairs:.67,sample_size:3,window_days:30});
 // A repeated receipt cannot double the count.
 assert.equal(await ingest(env,stop),true);assert.equal(sql.prepare('SELECT COUNT(*) n FROM job_quality_metrics').get().n,3);
 sql.prepare("UPDATE job_quality_metrics SET completed_at=datetime('now','-31 days') WHERE job_id=?").run(stop.row.id);
 sql.prepare("UPDATE jobs SET status='running' WHERE id=?").run(repaired.row.id);
 assert.deepEqual(await getQualityMetrics(env),{first_pass_rate:100,early_stops:0,avg_repairs:0,sample_size:1,window_days:30});
});
test('deny untrusted, synthetic diagnostics, repack, quota, corrupt, missing, stale attempts',async()=>{
 const {env,fixture}=setup();
 const d=fixture('400','verified',{diagnostic:1}),r=fixture('401','verified',{resume_mode:'rebuild'}),o=fixture('402','running'),f=fixture('403');
 for (const a of [d,r,o])assert.equal(await ingest(env,a),false);
 let m=await mock(f);
 assert.equal(await ingest(env,f,{...m,stream:async()=>new Response(m.bytes.subarray(1))}),false);
 assert.equal(await ingest(env,f,{...m,gh:async()=>Response.json({artifacts:[]})}),false);
 f.jobs[3].steps[1].conclusion='skipped';assert.equal(await ingest(env,f),false);f.jobs[3].steps[1].conclusion='success';
 f.jobs[0].steps=[{name:'Record quota deferred',conclusion:'success'}];assert.equal(await ingest(env,f),false);f.jobs[0].steps=[];
 f.run.run_attempt=2;assert.equal(await ingest(env,f),false);f.run.run_attempt=1;
 f.receipt.repairs=3;assert.equal(await ingest(env,f),false);f.receipt.repairs=0;
 f.row.apk_sha256=null;assert.equal(await ingest(env,f),false);
 assert.deepEqual(await getQualityMetrics(env),none);
 assert.equal(validateQualityReceipt({...f.receipt,early_stop:1}),null);
 await assert.rejects(()=>parseQualityReceiptZip(zip(f.receipt,'other.json')));
});
test('failed scoped generation with no build counts; setup failure and unmeasured builds do not; rerun never first pass',async()=>{
 const {env,fixture}=setup(),g=fixture('500','partial_blocked'),bad=fixture('501','partial_blocked'),retry=fixture('502');
 for(const a of [g,bad]){
  a.receipt.build_attempts=0;a.jobs[0].conclusion='failure';a.jobs[0].steps=[{name:'Generate scoped patches',conclusion:'failure'}];a.jobs[1].conclusion='skipped';a.jobs[2].conclusion='skipped';
 }
 bad.jobs[0].steps=[{name:'Checkout',conclusion:'failure'}];
 assert.equal(await ingest(env,g),true);assert.equal(await ingest(env,bad),false);
 retry.run.run_attempt=2;retry.receipt.run_attempt=2;assert.equal(await ingest(env,retry),true);
 assert.deepEqual(await getQualityMetrics(env),{first_pass_rate:0,early_stops:0,avg_repairs:0,sample_size:2,window_days:30});
});
