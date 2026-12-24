import test from 'node:test';
import assert from 'node:assert/strict';
import {validateReadiness,saveProviderReadiness,getProviderReadiness} from '../cloud/provider-readiness.mjs';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
const alt={credential_configured:true,models_configured:false,explicit_free_only:true,eligible_by_config:false};
const data={run_id:'123',openrouter:{state:'known',remaining:0},alternatives:{gemini:alt,nvidia:alt}};
const req=body=>new Request('https://unit.test/api/runner/provider-readiness',{method:'POST',headers:{Authorization:'OIDC fixture'},body:JSON.stringify(body)});
test('reject quota/key fields, unknown state, inconsistent eligibility',()=>{
 assert.equal(validateReadiness({...data,api_key:'secret'}),null);
 assert.equal(validateReadiness({...data,openrouter:{state:'known',remaining:-1}}),null);
 assert.equal(validateReadiness({...data,alternatives:{...data.alternatives,nvidia:{...alt,eligible_by_config:true}}}),null);
 assert.deepEqual(validateReadiness(data),{openrouter:data.openrouter,alternatives:data.alternatives});
});
test('actual D1 upsert preserves newer snapshot and refuses wrong identity',async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../cloud/migrations/0007-provider-readiness.sql',import.meta.url),'utf8'));
 const DB={prepare(q){let a=[];return {bind(...v){a=v;return this;},async run(){return sql.prepare(q).run(...a)},async first(){return sql.prepare(q).get(...a)}}}};
 const env={DB,RUNNER_OIDC_ENABLED:'1'};
 assert.equal((await saveProviderReadiness(req(data),env,async()=>false)).status,401);
 assert.equal((await getProviderReadiness(env)).status,200);
 assert.equal((await saveProviderReadiness(req(data),env,async()=>true)).status,200);
 await saveProviderReadiness(req({...data,run_id:'100',openrouter:{state:'known',remaining:50}}),env,async()=>true);
 const snapshot=await (await getProviderReadiness(env)).json();
 assert.equal(snapshot.openrouter.remaining,0);assert.equal(snapshot.run_id,'123');assert.equal(snapshot.available,true);
});
test('explicit quota check dispatches only the read-only workflow and deduplicates taps',async()=>{
 const {requestProviderReadiness}=await import('../cloud/provider-readiness.mjs');
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../cloud/migrations/0007-provider-readiness.sql',import.meta.url),'utf8'));
 const DB={prepare(q){let args=[];return {bind(...a){args=a;return this},async run(){return {meta:{changes:sql.prepare(q).run(...args).changes}}}}}};
 let calls=0;const gh=async(env,path,opts)=>{calls++;assert.equal(path,'/actions/workflows/quota-check.yml/dispatches');assert.deepEqual(JSON.parse(opts.body),{ref:'main'});return new Response(null,{status:204});};
 assert.equal((await (await requestProviderReadiness({DB},gh)).json()).requested,true);
 assert.equal((await (await requestProviderReadiness({DB},gh)).json()).already_requested,true);
 assert.equal(calls,1);
});
