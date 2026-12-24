import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createVerify} from 'node:crypto';
import {githubConfigured,githubToken,requestBindings,verifyRunnerOidc,issuer,audience} from '../cloud/github-auth.mjs';
const pair=generateKeyPairSync('rsa',{modulusLength:2048});
const pkcs1=pair.privateKey.export({type:'pkcs1',format:'pem'}).toString();
const pkcs8=pair.privateKey.export({type:'pkcs8',format:'pem'}).toString();
const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const key=await crypto.subtle.importKey('pkcs8',pair.privateKey.export({type:'pkcs8',format:'der'}),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
const now=1000000;
const good={iss:issuer,aud:audience,repository:'PataraKutere/GAME-DEV-AGENT',repository_id:'1509208619',repository_owner_id:'349989376',ref:'refs/heads/main',event_name:'workflow_dispatch',workflow_ref:'PataraKutere/GAME-DEV-AGENT/.github/workflows/develop.yml@refs/heads/main',run_id:'123',iat:now-50,nbf:now-50,exp:now+250};
async function sign(claims=good,head={alg:'RS256',kid:'real'}){
 const value=b64(head)+'.'+b64(claims);return value+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,Buffer.from(value))).toString('base64url');
}
const jwks=async(url,options)=>{assert.equal(url,issuer+'/.well-known/jwks');assert.equal(options.redirect,'manual');return Response.json({keys:[{...pair.publicKey.export({format:'jwk'}),kid:'real',alg:'RS256'}]});};
test('legacy PAT remains valid; partial App config does not fall back',async()=>{
 assert.equal(await githubToken({GITHUB_TOKEN:'legacy'}),'legacy');
 const broken={GITHUB_AUTH_MODE:'app',GITHUB_TOKEN:'legacy'};
 assert.equal(githubConfigured(broken),false);await assert.rejects(githubToken(broken));
});
for(const pem of [pkcs1,pkcs8])test('App exchange signs JWT, confines repository and permissions, deduplicates within request',async()=>{
 let calls=0;const env=requestBindings({GITHUB_AUTH_MODE:'app',GITHUB_APP_ID:'321',GITHUB_APP_INSTALLATION_ID:'123',GITHUB_APP_PRIVATE_KEY:pem});
 const fetcher=async(url,opt)=>{
  calls++;assert.equal(url,'https://api.github.com/app/installations/123/access_tokens');
  assert.deepEqual(JSON.parse(opt.body),{repositories:['GAME-DEV-AGENT'],permissions:{actions:'write',contents:'read'}});
  const [h,p,s]=opt.headers.Authorization.slice(7).split('.');
  assert.equal(JSON.parse(Buffer.from(p,'base64url')).iss,'321');
  assert.equal(createVerify('RSA-SHA256').update(h+'.'+p).verify(pair.publicKey,Buffer.from(s,'base64url')),true);
  return Response.json({token:'installation',expires_at:new Date(Date.now()+3600000).toISOString()});
 };
 assert.equal(await githubToken(env,fetcher),'installation');assert.equal(await githubToken(env,fetcher),'installation');assert.equal(calls,1);
});
test('OIDC only trusts fixed issuer, audience, immutable repo, workflow, ref, run and valid signature',async()=>{
 assert.equal(await verifyRunnerOidc(await sign(),'123',jwks,now),true);
 for(const bad of [{aud:'other'},{iss:'https://evil.test'},{repository_id:'1'},{repository_owner_id:'1'},{repository:'other/repo'},{ref:'refs/heads/dev'},{event_name:'push'},{workflow_ref:'wrong'},{run_id:'456'},{exp:now},{iat:now-900},{nbf:now+100}]){
  assert.equal(await verifyRunnerOidc(await sign({...good,...bad}),'123',jwks,now),false);
 }
 const [h,p,s]=(await sign()).split('.');assert.equal(await verifyRunnerOidc(h+'.'+p+'.'+s.replace(/^./,s[0]==='A'?'B':'A'),'123',jwks,now),false);
 assert.equal(await verifyRunnerOidc(await sign(good,{alg:'RS256',kid:'real',jku:'https://evil.test'}),'123',jwks,now),false);
});

test('diagnostic OIDC identity cannot access the runner report and vice versa',async()=>{
 const {verifyDiagnosticOidc,diagnosticAudience}=await import('../cloud/github-auth.mjs');
 const diag={...good,aud:diagnosticAudience,workflow_ref:'PataraKutere/GAME-DEV-AGENT/.github/workflows/runner-check.yml@refs/heads/main',event_name:'push'};
 const signed=await sign(diag);
 assert.equal(await verifyDiagnosticOidc(signed,'123',jwks,now),true);
 assert.equal(await verifyRunnerOidc(signed,'123',jwks,now),false);
 assert.equal(await verifyDiagnosticOidc(await sign(),'123',jwks,now),false);
 assert.equal(await verifyDiagnosticOidc(await sign({...diag,event_name:'pull_request'}),'123',jwks,now),false);
});

test('artifact probe credential is scoped to one read-only workflow and distinguished from report and sync tokens',async()=>{
 const {verifyArtifactProbeOidc,verifyDiagnosticOidc,artifactAudience}=await import('../cloud/github-auth.mjs');
 const probe={...good,aud:artifactAudience,workflow_ref:'PataraKutere/GAME-DEV-AGENT/.github/workflows/runner-check.yml@refs/heads/main',event_name:'push'};
 const signed=await sign(probe);
 assert.equal(await verifyArtifactProbeOidc(signed,'123',jwks,now),true);
 assert.equal(await verifyRunnerOidc(signed,'123',jwks,now),false);
 assert.equal(await verifyDiagnosticOidc(signed,'123',jwks,now),false);
 assert.equal(await verifyArtifactProbeOidc(await sign({...probe,ref:'refs/heads/dev'}),'123',jwks,now),false);
});

test('one-shot e2e token cannot authorize any other Runner operation',async()=>{
 const {verifyE2eOidc,verifyArtifactProbeOidc,verifyDiagnosticOidc,e2eAudience}=await import('../cloud/github-auth.mjs');
 const e2e={...good,aud:e2eAudience,workflow_ref:'PataraKutere/GAME-DEV-AGENT/.github/workflows/e2e-recovered.yml@refs/heads/main',event_name:'push'};
 const signed=await sign(e2e);
 assert.equal(await verifyE2eOidc(signed,'123',jwks,now),true);
 for(const other of [verifyRunnerOidc,verifyArtifactProbeOidc,verifyDiagnosticOidc])assert.equal(await other(signed,'123',jwks,now),false);
 assert.equal(await verifyE2eOidc(await sign({...e2e,workflow_ref:'PataraKutere/GAME-DEV-AGENT/.github/workflows/runner-check.yml@refs/heads/main'}),'123',jwks,now),false);
});

test('real AI acceptance token is separate from the no-AI diagnostic or report scopes',async()=>{
 const {verifyAiE2eOidc,verifyE2eOidc,aiE2eAudience}=await import('../cloud/github-auth.mjs');
 const ai={...good,aud:aiE2eAudience,workflow_ref:'PataraKutere/GAME-DEV-AGENT/.github/workflows/ai-e2e.yml@refs/heads/main',event_name:'push'};
 const signed=await sign(ai);
 assert.equal(await verifyAiE2eOidc(signed,'123',jwks,now),true);
 assert.equal(await verifyE2eOidc(signed,'123',jwks,now),false);
 assert.equal(await verifyRunnerOidc(signed,'123',jwks,now),false);
 assert.equal(await verifyAiE2eOidc(await sign({...ai,ref:'refs/heads/dev'}),'123',jwks,now),false);
});

test('provider readiness OIDC is separate from AI and report scopes',async()=>{
 const {verifyProviderReadinessOidc,verifyAiE2eOidc,providerReadinessAudience}=await import('../cloud/github-auth.mjs');
 const claim={...good,aud:providerReadinessAudience,workflow_ref:'PataraKutere/GAME-DEV-AGENT/.github/workflows/quota-check.yml@refs/heads/main',event_name:'push'};
 const signed=await sign(claim);
 assert.equal(await verifyProviderReadinessOidc(signed,'123',jwks,now),true);
 assert.equal(await verifyAiE2eOidc(signed,'123',jwks,now),false);
 assert.equal(await verifyRunnerOidc(signed,'123',jwks,now),false);
});
