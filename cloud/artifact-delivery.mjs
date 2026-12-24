import {githubToken} from './github-auth.mjs';

export const ARTIFACT_CAP=512*1024*1024;
const ROOT='https://api.github.com/repos/PataraKutere/GAME-DEV-AGENT/actions/artifacts/';
const artifactIdPattern=/^[1-9][0-9]{0,19}$/;
const safeJSON=(error,status)=>Response.json({error},{status,headers:{'Cache-Control':'private, no-store, no-transform','X-Content-Type-Options':'nosniff','X-GDA-Response':'1','Referrer-Policy':'no-referrer'}});
const discard=async r=>{try{await r?.body?.cancel()}catch{}};

// Exact GitHub Actions storage-account ranges returned by GET /meta, domains.actions,
// verified Dec 2026; also GitHub changelog 2026-10-22. Never trust arbitrary Azure blobs,
// suffix lookalikes, third-party hosts, ports, URL credentials, or additional redirects.
function trustedBlob(location){
 try{
  const url=new URL(location);
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash||!url.search)return null;
  const match=url.hostname.match(/^productionresultssa(0|[1-9][0-9]{0,2})\.blob\.core\.windows\.net$/);
  if(!match)return null;
  const n=Number(match[1]);if(!(n<=19||n>=30&&n<=49||n>=100&&n<=199))return null;
  return url;
 }catch{return null;}
}

// Caller MUST first authenticate panel/diagnostic identity and verify run/job,
// artifact name, expiry, immutable metadata and expected size. This helper never
// takes proxy URLs from a caller and never exposes signed URLs or tokens.
export async function streamVerifiedArtifact(env,artifactId,expectedSize,fetcher=fetch){
 const id=String(artifactId);
 if(!artifactIdPattern.test(id)||!Number.isSafeInteger(expectedSize)||expectedSize<4||expectedSize>ARTIFACT_CAP)return safeJSON('Arşiv kimliği veya boyutu geçersiz; sınır 512 MiB.',413);
 let incoming=null,reader=null;
 try{
  const token=await githubToken(env);
  if(!token)return safeJSON('GitHub bağlantısı yapılandırılmalı.',503);
  const response=await fetcher(ROOT+id+'/zip',{method:'GET',headers:{Authorization:'Bearer '+token,'User-Agent':'GameDevAgent','Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},redirect:'manual',signal:AbortSignal.timeout(15000)});
  const status=response.status, location=response.headers.get('Location');
  await discard(response);
  if(status!==302)return safeJSON('GitHub arşiv indirme HTTP '+status+'.',status===404||status===410?410:502);
  const url=trustedBlob(location);
  if(!url)return safeJSON('GitHub arşiv hedefi doğrulanamadı.',502);
  // Construct a new unauthenticated request. No inherited panel/GitHub Authorization,
  // cookie, user-supplied headers, range or redirect following.
  incoming=await fetcher(url.href,{method:'GET',headers:{Accept:'application/zip, application/octet-stream','Accept-Encoding':'identity'},redirect:'manual',signal:AbortSignal.timeout(180000)});
  if(incoming.status!==200||!incoming.body){await discard(incoming);return safeJSON('Arşiv depolama yanıtı geçersiz.',502);}
  const contentType=(incoming.headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase();
  const encoding=incoming.headers.get('Content-Encoding');
  const length=incoming.headers.get('Content-Length');
  if((contentType&&!['application/zip','application/octet-stream','application/x-zip-compressed'].includes(contentType))||(encoding&&encoding.toLowerCase()!=='identity')||(length!==null&&(!/^\d+$/.test(length)||Number(length)!==expectedSize))){await discard(incoming);return safeJSON('Arşiv biçimi veya boyutu doğrulanamadı.',502);}
  // Inspect only up to the first four bytes. Hold at most the chunks needed for
  // ZIP signature; never buffer the complete archive.
  reader=incoming.body.getReader();
  const buffered=[];let bufferedBytes=0;const magic=new Uint8Array(4);
  while(bufferedBytes<4){
   const item=await reader.read();
   if(item.done||!(item.value instanceof Uint8Array))throw Error('Invalid archive header');
   if(item.value.byteLength===0)continue;
   const take=Math.min(4-bufferedBytes,item.value.byteLength);
   magic.set(item.value.subarray(0,take),bufferedBytes);
   bufferedBytes+=item.value.byteLength;
   if(bufferedBytes>expectedSize)throw Error('Archive exceeds size');
   buffered.push(item.value);
  }
  if(magic[0]!==0x50||magic[1]!==0x4b||magic[2]!==3||magic[3]!==4)throw Error('Invalid archive signature');
  let emitted=0,first=0;
  const stream=new ReadableStream({
   async pull(controller){
    try{
     let value;
     if(first<buffered.length){value=buffered[first++];}
     else{const item=await reader.read();if(item.done){if(emitted!==expectedSize)throw Error('Truncated archive');controller.close();reader.releaseLock();return;}value=item.value;}
     if(!(value instanceof Uint8Array))throw Error('Invalid archive stream');
     emitted+=value.byteLength;
     if(emitted>expectedSize)throw Error('Archive exceeds metadata length');
     if(value.byteLength)controller.enqueue(value);
    }catch{await reader.cancel().catch(()=>{});controller.error(Error('Archive stream incomplete or rejected'));}
   },
   async cancel(){await reader.cancel().catch(()=>{});}
  },{highWaterMark:0});
  // Cloudflare ignores user-set Content-Length for generic streams. Its
  // FixedLengthStream enforces the exact byte count and emits Content-Length.
  // Node fixtures use the bounded standard stream; X-GDA-Artifact-Bytes is
  // also provided as authenticated metadata for clients/platforms with chunking.
  let output=stream;
  if(typeof FixedLengthStream==='function'){
   const fixed=new FixedLengthStream(expectedSize);
   stream.pipeTo(fixed.writable).catch(()=>{});
   output=fixed.readable;
  }
  return new Response(output,{headers:{'Content-Type':'application/zip','Content-Length':String(expectedSize),'X-GDA-Artifact-Bytes':String(expectedSize),'Content-Disposition':'attachment; filename="gda-verified-'+id+'.zip"','Cache-Control':'private, no-store, no-transform','X-Content-Type-Options':'nosniff','X-GDA-Response':'1','Referrer-Policy':'no-referrer'}});
 }catch{
  if(reader)await reader.cancel().catch(()=>{});else await discard(incoming);
  return safeJSON('Doğrulanmış arşiv güvenli biçimde alınamadı.',502);
 }
}
