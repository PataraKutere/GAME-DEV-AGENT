import test from 'node:test';
import assert from 'node:assert/strict';
import pages from '../cloud/pages/_worker.js';
test('Pages forwards only owner session cookie and origin; preserves worker Set-Cookie',async(t)=>{
 const cookie='__Host-gda_session='+'a'.repeat(64);
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(String(url),'https://game-dev-agent.28berat28.workers.dev/api/session/logout');
  assert.equal(options.headers.get('cookie'),cookie);
  assert.equal(options.headers.get('origin'),'https://game-dev-agent.pages.dev');
  assert.equal(options.headers.get('authorization'),null);
  assert.equal(options.headers.get('user-agent'),'Mozilla/5.0 (Linux; Android 16; wv) AppleWebKit/537.36');
  return new Response('{}',{headers:{'Set-Cookie':'__Host-gda_session=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict'}});
 });
 const r=await pages.fetch(new Request('https://game-dev-agent.pages.dev/api/session/logout',{method:'POST',headers:{Cookie:'unrelated=private; '+cookie,Origin:'https://game-dev-agent.pages.dev','User-Agent':'Mozilla/5.0 (Linux; Android 16; wv) AppleWebKit/537.36'}}));
 assert.match(r.headers.get('Set-Cookie'),/HttpOnly/);
});
