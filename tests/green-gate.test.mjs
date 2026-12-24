import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleGreenGate,validateGreenProof,readGreenGate} from '../cloud/green-gate.mjs';
const proof={schema:1,apk_sha256:'a'.repeat(64),apk_bytes:123,syntax:true,smoke:true,arm64_sign:true};
const b={run_id:'123',run_attempt:1,job_id:null,workflow:'green2d-acceptance.yml',proof};
const json=(payload,status=200)=>Response.json(payload,{status});
function setup(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../cloud/schema.sql',import.meta.url),'utf8'));
 const DB={prepare(s){let args=[];return {bind(...a){args=a;return this},async run(){return sql.prepare(s).run(...args)},async first(){return sql.prepare(s).get(...args)}}}};
 let ready=true;
 async function gh(env,path){
  if(path==='/actions/runs/123')return json({id:123,run_attempt:1,event:'push',path:'.github/workflows/green2d-acceptance.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
  if(path.includes('/jobs?'))return json({jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:ready?'success':'failure',steps:[{name:'Green APK actual isolated build',conclusion:'success'}]}]});
  if(path.includes('/artifacts?'))return json({artifacts:[{id:456,name:'green2d-verified-build',size_in_bytes:100,expired:false}]});
  throw Error(path);
 }
 const env={DB};return {env,sql,setReady:x=>ready=x,send:(body=b,auth=true)=>handleGreenGate(new Request('https://test/api',{method:'POST',headers:{Authorization:'OIDC fixture'},body:JSON.stringify(body)}),env,gh,json,async()=>auth)};
}
test('all four gate checks and actual canonical identity required; immutable receipt rejects changed SHA',async()=>{
 const x=setup();assert.equal(validateGreenProof({...b,proof:{...proof,smoke:false}}),null);
 assert.equal((await x.send(b,false)).status,401);x.setReady(false);assert.equal((await x.send()).status,409);assert.equal(await readGreenGate(x.env,'123',1,null),undefined);
 x.setReady(true);const good=await x.send();assert.equal(good.status,200);assert.equal((await good.json()).apk_sha256,proof.apk_sha256);
 const original=x.sql.prepare('SELECT * FROM green_apk_gates').get();x.setReady(false);const replay=await x.send();assert.equal(replay.status,200);assert.equal((await replay.json()).idempotent,true);assert.deepEqual(x.sql.prepare('SELECT * FROM green_apk_gates').get(),original);
 assert.equal((await x.send({...b,proof:{...proof,apk_sha256:'b'.repeat(64)}})).status,409);
 assert.equal((await readGreenGate(x.env,'123',1,null)).apk_sha256,proof.apk_sha256);
 assert.equal(x.sql.prepare('SELECT COUNT(*) n FROM green_apk_gates').get().n,1);
});

import {parseReceiptZip} from '../cloud/green-gate.mjs';
test('bounded single receipt ZIP 0', async()=>{const data=Buffer.from('UEsDBBQAAAAAAAB/mF2+Af8ECAEAAAgBAAAXAAAAZ3JlZW4tZ2F0ZS1yZWNlaXB0Lmpzb257InJ1bl9pZCI6ICIxMjMiLCAicnVuX2F0dGVtcHQiOiAxLCAiam9iX2lkIjogbnVsbCwgIndvcmtmbG93IjogImdyZWVuMmQtYWNjZXB0YW5jZS55bWwiLCAicHJvb2YiOiB7InNjaGVtYSI6IDEsICJhcGtfc2hhMjU2IjogImFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWEiLCAiYXBrX2J5dGVzIjogMTIzLCAic3ludGF4IjogdHJ1ZSwgInNtb2tlIjogdHJ1ZSwgImFybTY0X3NpZ24iOiB0cnVlfX1QSwECFAMUAAAAAAAAf5hdvgH/BAgBAAAIAQAAFwAAAAAAAAAAAAAAgAEAAAAAZ3JlZW4tZ2F0ZS1yZWNlaXB0Lmpzb25QSwUGAAAAAAEAAQBFAAAAPQEAAAAA','base64');assert.deepEqual(await parseReceiptZip(data),b);await assert.rejects(()=>parseReceiptZip(data.subarray(0,20)));});
test('bounded single receipt ZIP 8', async()=>{const data=Buffer.from('UEsDBBQAAAAIAAB/mF2+Af8EkAAAAAgBAAAXAAAAZ3JlZW4tZ2F0ZS1yZWNlaXB0Lmpzb26ljVsOgjAQRbdC+q0mFOXDzTRDGR72mXYaIIS92yqJC3D+zsm9d3YWkhVzz54Vq3nDLtVHABEaT9nW2bxc943YpHXmxQU1aLeU0hgQLe+vICV6AivxthlddnxwbsiRnUU5oYFzDLwScQL+aEsd/jx2LnYbYSwfeJNN3CzBmpFCwsLGKfwhBNPeRZxHe7rjeANQSwECFAMUAAAACAAAf5hdvgH/BJAAAAAIAQAAFwAAAAAAAAAAAAAAgAEAAAAAZ3JlZW4tZ2F0ZS1yZWNlaXB0Lmpzb25QSwUGAAAAAAEAAQBFAAAAxQAAAAAA','base64');assert.deepEqual(await parseReceiptZip(data),b);await assert.rejects(()=>parseReceiptZip(data.subarray(0,20)));});

import {TEMPLATE_3D,TEMPLATE_3D_V1,TEMPLATE_3D_V2,TEMPLATE_3D_V3,TEMPLATE_3D_V4,TEMPLATE_CREATOR_3D} from '../cloud/template-profile.mjs';
import {jobGateProof} from '../cloud/job-apk-integrity.mjs';
test('3D requires actual scene proof and its own template version; no 2D proof or cross-profile replay',async()=>{
 const x=setup(),jid=crypto.randomUUID(),rid='8123',base='https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/';
 x.sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,green_gate_required,dispatch_inputs_json,error_template_version) VALUES(?,?,'godot','verified',?,1,?,?)").run(jid,'3D',base+rid,JSON.stringify({template_profile:'3d_starter'}),TEMPLATE_3D);
 const body={run_id:rid,run_attempt:1,job_id:jid,workflow:'develop.yml',proof:{...proof,schema:2,profile:'3d_starter',scene_3d:true,template_version:TEMPLATE_3D}};
 const gh=async(_env,path)=>path.includes('/jobs?')?json({jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success',steps:[{name:'Verify syntax and build',conclusion:'success'}]}]}):path.includes('/artifacts?')?json({artifacts:[{id:456,name:'verified-game-build',size_in_bytes:100,expired:false}]}):json({id:Number(rid),run_attempt:1,event:'workflow_dispatch',display_title:'GDA | '+jid,path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
 const send=b=>handleGreenGate(new Request('https://test/api',{method:'POST',headers:{Authorization:'OIDC fixture'},body:JSON.stringify(b)}),x.env,gh,json,async()=>true);
 assert.equal(validateGreenProof({...body,proof:{...body.proof,scene_3d:false}}),null);assert.equal((await send({...body,proof})).status,409);
 assert.equal((await send(body)).status,200);const gate=await readGreenGate(x.env,rid,1,jid);
 const row={...x.sql.prepare('SELECT * FROM jobs WHERE id=?').get(jid),artifact_url:base+rid+'/artifacts/456'};assert.equal(jobGateProof(row,gate).gate_verified,true);
 assert.equal(jobGateProof({...row,error_template_version:null,dispatch_inputs_json:'{}'},gate),null);
 const previousProof={...body.proof,template_version:TEMPLATE_3D_V1};const previousGate={...gate,proof_json:JSON.stringify(previousProof)};
 assert.equal(jobGateProof({...row,error_template_version:TEMPLATE_3D_V1},previousGate).gate_verified,true);
 assert.equal(jobGateProof(row,previousGate),null);const cameraGate={...previousGate,proof_json:JSON.stringify({...previousProof,template_version:TEMPLATE_3D_V2})};assert.equal(jobGateProof({...row,error_template_version:TEMPLATE_3D_V2},cameraGate).gate_verified,true);assert.equal(jobGateProof(row,cameraGate),null);const combatGate={...previousGate,proof_json:JSON.stringify({...previousProof,template_version:TEMPLATE_3D_V3})};assert.equal(jobGateProof({...row,error_template_version:TEMPLATE_3D_V3},combatGate).gate_verified,true);assert.equal(jobGateProof(row,combatGate),null);const waveGate={...previousGate,proof_json:JSON.stringify({...previousProof,template_version:TEMPLATE_3D_V4})};assert.equal(jobGateProof({...row,error_template_version:TEMPLATE_3D_V4},waveGate).gate_verified,true);assert.equal(jobGateProof(row,waveGate),null);assert.equal((await send({...body,proof:previousProof})).status,409);
 assert.equal((await send({...body,proof})).status,409);assert.equal((await send(body)).status,200);assert.equal(x.sql.prepare('SELECT count(*) n FROM green_apk_gates').get().n,1);
});

test('creative 3D requires actual source change and measured input, neither locked nor legacy proof accepted',async()=>{
 const x=setup(),jid=crypto.randomUUID(),rid='8124',base='https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/';
 const snapshot=JSON.stringify({template_profile:'creator3d',template_version:TEMPLATE_CREATOR_3D});
 x.sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,green_gate_required,dispatch_inputs_json,error_template_version) VALUES(?,?,'godot','verified',?,1,?,?)").run(jid,'Creator',base+rid,snapshot,TEMPLATE_CREATOR_3D);
 const body={run_id:rid,run_attempt:1,job_id:jid,workflow:'develop.yml',proof:{...proof,schema:3,profile:'creator3d',scene_3d:true,source_changed:true,input_observed:true,template_version:TEMPLATE_CREATOR_3D}};
 const gh=async(_env,path)=>path.includes('/jobs?')?json({jobs:[{name:'generate',conclusion:'success'},{name:'verify',conclusion:'success',steps:[{name:'Verify syntax and build',conclusion:'success'}]}]}):path.includes('/artifacts?')?json({artifacts:[{id:457,name:'verified-game-build',size_in_bytes:100,expired:false}]}):json({id:Number(rid),run_attempt:1,event:'workflow_dispatch',display_title:'GDA | '+jid,path:'.github/workflows/develop.yml',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'}});
 const send=b=>handleGreenGate(new Request('https://test/api',{method:'POST',headers:{Authorization:'OIDC fixture'},body:JSON.stringify(b)}),x.env,gh,json,async()=>true);
 assert.equal(validateGreenProof({...body,proof:{...body.proof,source_changed:false}}),null);
 assert.equal(validateGreenProof({...body,proof:{...body.proof,input_observed:false}}),null);
 assert.equal(validateGreenProof({...body,proof:{...body.proof,template_version:TEMPLATE_3D}}),null);
 assert.equal(validateGreenProof({...body,job_id:null,workflow:'green3d-acceptance.yml'}),null);
 assert.equal((await send({...body,proof})).status,409);
 const locked={...proof,schema:2,profile:'3d_starter',scene_3d:true,template_version:TEMPLATE_3D};
 assert.equal((await send({...body,proof:locked})).status,409);
 assert.equal((await send(body)).status,200);
 const gate=await readGreenGate(x.env,rid,1,jid);
 const row={...x.sql.prepare('SELECT * FROM jobs WHERE id=?').get(jid),artifact_url:base+rid+'/artifacts/457'};
 assert.ok(jobGateProof(row,gate).gate_verified);
 assert.equal(jobGateProof({...row,dispatch_inputs_json:JSON.stringify({template_profile:'creator3d'})},gate),null);
 assert.equal(jobGateProof({...row,error_template_version:TEMPLATE_3D,dispatch_inputs_json:JSON.stringify({template_profile:'3d_starter'})},gate),null);
 assert.equal((await send(body)).status,200);
});
