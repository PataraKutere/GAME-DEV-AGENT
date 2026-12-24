import test from 'node:test';
import assert from 'node:assert/strict';
import {handleArtifactProbe} from '../cloud/artifact-probe.mjs';
const req=(data,auth='OIDC fixture')=>new Request('https://unit.test/api/runner/artifact-check',{method:'POST',headers:{Authorization:auth},body:JSON.stringify(data)});
const env={RUNNER_OIDC_ENABLED:'1'},deny=()=>{throw Error('should not call GitHub');};
test('probe rejects arbitrary artifact selectors, wrong credentials and disabled OIDC',async()=>{
 assert.equal((await handleArtifactProbe(req({run_id:'1'}),{},deny)).status,503);
 assert.equal((await handleArtifactProbe(req({run_id:'1'},'Bearer token'),env,deny)).status,401);
 assert.equal((await handleArtifactProbe(req({run_id:'1',artifact:'other'}),env,deny)).status,400);
 assert.equal((await handleArtifactProbe(req({run_id:'1'}),env,deny,deny,async()=>false)).status,401);
});
test('probe streams only the approved recovered verification artifact with digest header',async()=>{
 const fakeGh=async(e,path)=>{assert.equal(e,env);if(path.startsWith('/actions/workflows/partial-android.yml'))return Response.json({workflow_runs:[{id:2,status:'completed',conclusion:'success',path:'.github/workflows/partial-android.yml'}]});assert.equal(path,'/actions/runs/2/artifacts?per_page=100');return Response.json({artifacts:[{id:3,name:'recovered-native-apk',size_in_bytes:4,digest:'sha256:'+'a'.repeat(64),expired:false,workflow_run:{id:2}},{id:4,name:'unrelated',size_in_bytes:9,digest:'sha256:'+'a'.repeat(64),expired:false}]});};
 const res=await handleArtifactProbe(req({run_id:'1'}),env,fakeGh,async(e,id,size)=>{assert.equal(id,'3');assert.equal(size,4);return new Response('PK!!',{headers:{'Content-Type':'application/zip'}});},async(token,run)=>token==='fixture'&&run==='1');
 assert.equal(res.status,200);assert.equal(res.headers.get('X-GDA-Artifact-Sha256'),'a'.repeat(64));assert.equal(await res.text(),'PK!!');
});
