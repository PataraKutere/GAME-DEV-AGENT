// Same-account fixed upstream; no arbitrary proxy targets.
export default {async fetch(request){
 const url=new URL(request.url);
 if(url.pathname!=='/'&&url.pathname!=='/health'&&!url.pathname.startsWith('/api/'))return new Response('Not found',{status:404});
 const upstream=new URL(url.pathname+url.search,'https://game-dev-agent.28berat28.workers.dev');
 const headers=new Headers();
 for(const name of ['authorization','content-type','origin','user-agent'])if(request.headers.has(name))headers.set(name,request.headers.get(name));
 // Forward only the session cookie belonging to this panel, not unrelated cookies.
 const cookie=(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith('__Host-gda_session='));
 if(cookie.length===1)headers.set('cookie',cookie[0]);
 return fetch(upstream,{method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:request.body,redirect:'manual'});
}};
