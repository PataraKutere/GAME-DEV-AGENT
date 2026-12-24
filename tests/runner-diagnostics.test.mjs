import test from 'node:test';
import assert from 'node:assert/strict';
import {handleOidcDiagnostic} from '../cloud/runner-diagnostics.mjs';
const req=(body,auth='OIDC fixture')=>new Request('https://unit.test/api/runner/oidc-check',{method:'POST',headers:{Authorization:auth},body:typeof body==='string'?body:JSON.stringify(body)});
const env={RUNNER_OIDC_ENABLED:'1'};
test('unauthorized or malformed probe cannot initiate reconciliation',async()=>{
 const fail=()=>{throw Error('must not invoke sync');};
 assert.equal((await handleOidcDiagnostic(req({run_id:'1'}),{},fail)).status,503);
 assert.equal((await handleOidcDiagnostic(req({run_id:'1'},'Bearer token'),env,fail)).status,401);
 assert.equal((await handleOidcDiagnostic(req({run_id:'1',job:'x'}),env,fail)).status,400);
 assert.equal((await handleOidcDiagnostic(req('x'.repeat(513)),env,fail)).status,400);
 assert.equal((await handleOidcDiagnostic(req({run_id:'1'}),env,fail,async()=>false)).status,401);
});
test('valid OIDC diagnostic returns aggregate counts only, not private job contents',async()=>{
 const result=await handleOidcDiagnostic(req({run_id:'1'}),env,async e=>{assert.equal(e,env);return {checked:2,failed:0,matched:1,private:'not returned'};},async(token,id)=>token==='fixture'&&id==='1');
 assert.deepEqual(await result.json(),{oidc:'accepted',sync:{checked:2,failed:0,matched:1,unmatched:0}});
});
