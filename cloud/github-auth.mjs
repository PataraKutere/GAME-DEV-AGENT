// Optional least-privilege GitHub App credential and Actions OIDC verification.
// A configured App never silently falls back to a more privileged personal token.
const repo='PataraKutere/GAME-DEV-AGENT';
const repoId='1509208619', ownerId='349989376';
export const issuer='https://token.actions.githubusercontent.com';
export const audience='https://game-dev-agent.28berat28.workers.dev/api/report';
export const diagnosticAudience='https://game-dev-agent.28berat28.workers.dev/api/runner/oidc-check';
export const artifactAudience='https://game-dev-agent.28berat28.workers.dev/api/runner/artifact-check';
export const e2eAudience='https://game-dev-agent.28berat28.workers.dev/api/runner/e2e-check';
export const aiE2eAudience='https://game-dev-agent.28berat28.workers.dev/api/runner/ai-e2e-check';
export const providerReadinessAudience='https://game-dev-agent.28berat28.workers.dev/api/runner/provider-readiness';
const utf8=new TextEncoder(), decoder=new TextDecoder();
const rsa={name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'};
const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const encode=value=>b64(utf8.encode(JSON.stringify(value)));
const id=s=>typeof s==='string'&&/^\d{1,20}$/.test(s);
const appConfigured=env=>id(env.GITHUB_APP_ID)&&id(env.GITHUB_APP_INSTALLATION_ID)&&!!env.GITHUB_APP_PRIVATE_KEY;
export const githubConfigured=env=>env.GITHUB_AUTH_MODE==='app'?appConfigured(env):!!env.GITHUB_TOKEN;
const scopedToken=Symbol('request-scope-token');
// Call only with an object created for this request, never the shared Worker env.
export function requestBindings(env){return Object.assign(Object.create(null),env);}
function derLength(n){return n<128?Uint8Array.of(n):n<256?Uint8Array.of(0x81,n):Uint8Array.of(0x82,n>>8,n&255);}
function der(tag,body){return Uint8Array.of(tag,...derLength(body.length),...body);}
function pkcs8(pem){
 if(typeof pem!=='string'||pem.length>16000)throw Error('Invalid App key');
 const raw=pem.trim().replace(/\\n/g,'\n');
 const bytes=Uint8Array.from(atob(raw.replace(/-----BEGIN (?:RSA )?PRIVATE KEY-----|-----END (?:RSA )?PRIVATE KEY-----|\s/g,'')),c=>c.charCodeAt(0));
 if(raw.includes('BEGIN RSA PRIVATE KEY'))return der(0x30,Uint8Array.of(2,1,0,0x30,0x0d,6,9,0x2a,0x86,0x48,0x86,0xf7,0x0d,1,1,1,5,0,...der(4,bytes)));
 if(!raw.includes('BEGIN PRIVATE KEY'))throw Error('Invalid App key format');
 return bytes;
}
async function mint(env,fetcher){
 if(!appConfigured(env))throw Error('GitHub App configuration incomplete');
 const key=await crypto.subtle.importKey('pkcs8',pkcs8(env.GITHUB_APP_PRIVATE_KEY),rsa,false,['sign']);
 const now=Math.floor(Date.now()/1000);
 const body=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:env.GITHUB_APP_ID,iat:now-60,exp:now+480});
 const jwt=body+'.'+b64(await crypto.subtle.sign(rsa,key,utf8.encode(body)));
 const r=await fetcher('https://api.github.com/app/installations/'+env.GITHUB_APP_INSTALLATION_ID+'/access_tokens',{
  method:'POST',redirect:'manual',signal:AbortSignal.timeout(12000),
  headers:{Authorization:'Bearer '+jwt,'User-Agent':'GameDevAgent','Accept':'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'},
  body:JSON.stringify({repositories:['GAME-DEV-AGENT'],permissions:{actions:'write',contents:'read'}})
 });
 if(!r.ok)throw Error('GitHub App token HTTP '+r.status);
 const result=await r.json();
 if(typeof result.token!=='string'||!result.token||!(Date.parse(result.expires_at)>Date.now()))throw Error('Invalid installation credential');
 return result.token;
}
export async function githubToken(env,fetcher=fetch){
 if(env.GITHUB_AUTH_MODE!=='app'){if(!env.GITHUB_TOKEN)throw Error('GitHub connection missing');return env.GITHUB_TOKEN;}
 return env[scopedToken]??(env[scopedToken]=mint(env,fetcher));
}
export function isOidcEnabled(env){return env.RUNNER_OIDC_ENABLED==='1';}
async function verifyActionsOidc(token,run,scope,fetcher=fetch,now=Math.floor(Date.now()/1000)){
 try{
  if(typeof token!=='string'||token.length>16000||!id(run))return false;
  const parts=token.split('.');if(parts.length!==3||parts.some(p=>!/^[A-Za-z0-9_-]+$/.test(p)))return false;
  const [h,p,s]=parts,header=JSON.parse(decoder.decode(unb64(h))),claims=JSON.parse(decoder.decode(unb64(p)));
  // Validate fixed trust boundaries; never fetch a token-provided key URL.
  if(header.alg!=='RS256'||typeof header.kid!=='string'||header.kid.length>128||header.jku||header.x5u||header.crit)return false;
  if(scope.attempt!==undefined&&String(claims.run_attempt)!==String(scope.attempt))return false;
  if(claims.iss!==issuer||claims.aud!==scope.audience||claims.repository!==repo||claims.repository_id!==repoId||claims.repository_owner_id!==ownerId||
     claims.ref!=='refs/heads/main'||!scope.events.includes(claims.event_name)||claims.workflow_ref!==repo+'/.github/workflows/'+scope.workflow+'@refs/heads/main'||
     claims.run_id!==run||!Number.isInteger(claims.exp)||!Number.isInteger(claims.iat)||!Number.isInteger(claims.nbf)||
     claims.nbf>now+30||claims.iat>now+30||claims.iat<now-600||claims.exp<=now||claims.exp-claims.iat>600)return false;
  const r=await fetcher(issuer+'/.well-known/jwks',{redirect:'manual',signal:AbortSignal.timeout(8000)});
  if(!r.ok)return false;
  const jwks=await r.json();
  const keys=(jwks.keys||[]).filter(k=>k.kid===header.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256')&&(!k.use||k.use==='sig'));
  if(keys.length!==1)return false;
  const key=await crypto.subtle.importKey('jwk',keys[0],rsa,false,['verify']);
  return await crypto.subtle.verify(rsa,key,unb64(s),utf8.encode(h+'.'+p));
 }catch{return false;}
}

// Probe tokens deliberately have a different audience and workflow scope.
// They cannot authorize build callbacks or dispatch a workflow.
export function verifyRunnerOidc(token,run,fetcher=fetch,now=Math.floor(Date.now()/1000)){
 return verifyActionsOidc(token,run,{audience,events:['workflow_dispatch'],workflow:'develop.yml'},fetcher,now);
}
// Gameplay evidence additionally binds the exact signed GitHub run attempt.
export function verifyRunnerAttemptOidc(token,run,attempt,fetcher=fetch,now=Math.floor(Date.now()/1000)){
 return verifyActionsOidc(token,run,{audience,events:['workflow_dispatch'],workflow:'develop.yml',attempt},fetcher,now);
}

export function verifyDiagnosticOidc(token,run,fetcher=fetch,now=Math.floor(Date.now()/1000)){
 return verifyActionsOidc(token,run,{audience:diagnosticAudience,events:['push','workflow_dispatch'],workflow:'runner-check.yml'},fetcher,now);
}

export function verifyArtifactProbeOidc(token,run,fetcher=fetch,now=Math.floor(Date.now()/1000)){
 return verifyActionsOidc(token,run,{audience:artifactAudience,events:['push','workflow_dispatch'],workflow:'runner-check.yml'},fetcher,now);
}

// Dedicated one-shot acceptance workflow only. The route is disabled after the test.
export function verifyE2eOidc(token,run,fetcher=fetch,now=Math.floor(Date.now()/1000)){
 return verifyActionsOidc(token,run,{audience:e2eAudience,events:['push','workflow_dispatch'],workflow:'e2e-recovered.yml'},fetcher,now);
}

// Only the owner-triggered, bounded existing-game AI acceptance workflow.
export function verifyAiE2eOidc(token,run,fetcher=fetch,now=Math.floor(Date.now()/1000)){
 return verifyActionsOidc(token,run,{audience:aiE2eAudience,events:['push','workflow_dispatch'],workflow:'ai-e2e.yml'},fetcher,now);
}

export function verifyProviderReadinessOidc(token,run,fetcher=fetch,now=Math.floor(Date.now()/1000)){
 return verifyActionsOidc(token,run,{audience:providerReadinessAudience,events:['push','workflow_dispatch'],workflow:'quota-check.yml'},fetcher,now);
}

export const greenGateAudience='https://game-dev-agent.28berat28.workers.dev/api/runner/green-gate';
export function verifyGreenGateOidc(token,run,attempt,workflow,fetcher=fetch,now=Math.floor(Date.now()/1000)){
 if(!['develop.yml','green2d-acceptance.yml','green3d-acceptance.yml'].includes(workflow))return false;
 return verifyActionsOidc(token,run,{audience:greenGateAudience,events:workflow==='develop.yml'?['workflow_dispatch']:['push'],workflow,attempt},fetcher,now);
}
