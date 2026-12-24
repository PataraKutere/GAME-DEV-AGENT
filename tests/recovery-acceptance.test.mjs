import {test} from 'node:test';
import assert from 'node:assert/strict';
import {listAcceptanceApks,downloadAcceptanceApk} from '../cloud/acceptance-apks.mjs';
const run='51676401929',sha='bf00df05998e334ab08fbac6602ec53c383e2bb8',branch='recovery/kayisdagi-drive';
const archive='17805665188',proof='17803858959';
const env={DB:{prepare(){return{bind(){return{first:async()=>null}}}}}};
const json=(data,status=200)=>Response.json(data,{status});
function fixture(mode='good'){
 return async(_,path)=>{
  if(path==='/actions/runs/'+run)return json({id:Number(run),run_attempt:1,head_sha:sha,head_branch:mode==='branch'?'main':branch,status:'completed',conclusion:'success',event:'push',repository:{full_name:'PataraKutere/GAME-DEV-AGENT'},path:'.github/workflows/kayisdagi-recovery.yml'});
  if(path==='/actions/runs/'+run+'/jobs?per_page=50')return json({jobs:[{name:'build',conclusion:'success',steps:[{name:'Observe complete actual vehicle tours and boundary collision',conclusion:'success'},{name:'Isolated ARM64 export and signing',conclusion:'success'}]},{name:'independently-verify',conclusion:'success',steps:[{name:'Check independent downloaded APK signature, hash, source and tours',conclusion:mode==='gate'?'failure':'success'}]}]});
  const id=path.split('/').at(-1);
  if(id===archive||id===proof)return json({id:Number(id),name:id===archive?'kayisdagi-recovery-candidate':'kayisdagi-drive-verified-apk',expired:mode==='expired',expires_at:'2099-01-01T00:00:00Z',size_in_bytes:id===archive?27294933:27278556,digest:'sha256:'+(mode==='digest'?'a'.repeat(64):id===archive?'4cd675468c75e4fab272047f9b5a2a6deba16e3b40c497ce27092dec189da616':'6771f620df5b92960f331a19c1fa39a3ef817bb22b768a4b9124e5535f8c22aa'),workflow_run:{id:Number(run),head_sha:sha}});
  throw Error('unexpected '+path);
 }
}
test('pinned manual recovery is shown separately with the actual verified archive, no D1 success assertion',async()=>{
 const res=await listAcceptanceApks(env,fixture(),json);
 const entries=(await res.json()).acceptances;
 assert.equal(entries.length,1);const e=entries[0];
 assert.equal(e.origin,'manual_recovery');assert.equal(e.d1_registered,false);
 assert.equal(e.apk_sha256,'fe6360e7753261c78fdbd7821918d050b1c1451b0ec9e5e9106e4b5ddb2aa878');
 assert.equal(e.apk_bytes,27482263);assert.equal(e.archive_bytes,27294933);
 assert.ok(e.artifact_url.endsWith('/'+archive));
 for(const bad of ['branch','gate','expired','digest']){
  const list=await(await listAcceptanceApks(env,fixture(bad),json)).json();assert.deepEqual(list.acceptances,[]);
  assert.equal((await downloadAcceptanceApk(env,fixture(bad),json,run)).status,409);
 }
 assert.equal((await downloadAcceptanceApk(env,fixture(),json,'999')).status,404);
});
