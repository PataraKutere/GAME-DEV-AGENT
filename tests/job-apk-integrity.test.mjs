import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {decorateGateJobs,jobGateProof} from '../cloud/job-apk-integrity.mjs';
const base='https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/123';
const row={id:'12345678-1234-1234-1234-123456789012',engine:'godot',status:'verified',green_gate_required:1,diagnostic:0,run_url:base,artifact_url:base+'/artifacts/456',apk_url:'old-public-link'};
const proof={schema:1,apk_sha256:'a'.repeat(64),apk_bytes:123,syntax:true,smoke:true,arm64_sign:true};
const gate={run_id:'123',run_attempt:2,job_id:row.id,artifact_id:'456',apk_sha256:proof.apk_sha256,apk_bytes:proof.apk_bytes,proof_json:JSON.stringify(proof)};
test('D1 exact gate, job, artifact, attempt and bytes required',()=>{
 assert.deepEqual(jobGateProof(row,gate,2),{gate_verified:true,gate_apk_sha256:proof.apk_sha256,gate_apk_bytes:123,gate_run_attempt:2});
 for(const g of [{...gate,apk_bytes:124},{...gate,apk_sha256:'b'.repeat(64)},{...gate,job_id:null},{...gate,run_id:'124'},{...gate,artifact_id:'457'},{...gate,proof_json:JSON.stringify({...proof,arm64_sign:false})},{...gate,proof_json:'{}'}])assert.equal(jobGateProof(row,g,2),null);
 assert.equal(jobGateProof(row,gate,3),null);
 for(const r of [{...row,status:'waiting_quota'},{...row,green_gate_required:0},{...row,cancel_requested_at:1},{...row,engine:'canvas'},{...row,diagnostic:1}])assert.equal(jobGateProof(r,gate,2),null);
});
test('D1 gate projection suppresses legacy, stale and invalid ready links while retaining stored history',async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../cloud/schema.sql',import.meta.url),'utf8'));
 const DB={prepare(s){let args=[];return {bind(...a){args=a;return this},async all(){return {results:sql.prepare(s).all(...args)}}}}};
 const insert=sql.prepare('INSERT INTO green_apk_gates(run_id,run_attempt,job_id,apk_sha256,apk_bytes,artifact_id,proof_json) VALUES(?,?,?,?,?,?,?)');
 insert.run(gate.run_id,gate.run_attempt,gate.job_id,gate.apk_sha256,gate.apk_bytes,gate.artifact_id,gate.proof_json);
 let [ready,legacy]=await decorateGateJobs({DB},[row,{...row,id:'legacy',green_gate_required:0}]);
 assert.equal(ready.gate_verified,true);assert.match(ready.gate_verified_at,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);assert.equal(ready.artifact_url,row.artifact_url);assert.equal(ready.apk_url,null);
 assert.equal(legacy.gate_verified,false);assert.equal(legacy.gate_verified_at,null);assert.equal(legacy.artifact_url,null);assert.equal(legacy.apk_url,null);assert.equal(row.apk_url,'old-public-link');
 insert.run(gate.run_id,3,gate.job_id,gate.apk_sha256,gate.apk_bytes,'457',gate.proof_json);
 [ready]=await decorateGateJobs({DB},[row]);assert.equal(ready.gate_verified,false);assert.equal(ready.artifact_url,null);
});
