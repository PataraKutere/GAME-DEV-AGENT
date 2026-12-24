import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import worker from '../cloud/worker.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../cloud/schema.sql',import.meta.url),'utf8'));
const DB={prepare(statement){let args=[];return {bind(...v){args=v;return this},async run(){return {meta:{changes:sql.prepare(statement).run(...args).changes}}},async all(){return {results:sql.prepare(statement).all(...args)}},async first(){return sql.prepare(statement).get(...args)??null}}},async batch(statements){sql.exec('BEGIN');try{const out=[];for(const s of statements)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
const env={DB,PANEL_TOKEN:'fixture-test-key'};
const server=http.createServer(async(req,res)=>{try{let bytes=[];for await(const b of req)bytes.push(b);const r=await worker.fetch(new Request('http://localhost:'+server.address().port+req.url,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(bytes)}:{})}),env);res.statusCode=r.status;for(const [k,v] of r.headers)res.setHeader(k,v);res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.statusCode=500;res.end('error')}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
try{
 const base='http://localhost:'+server.address().port;
 const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);await page.locator('#token').fill('fixture-test-key');await page.locator('#rememberLogin').click();
 await page.locator('#rememberedBox').waitFor({state:'visible'});if(await page.locator('#token').inputValue()!=='')throw Error('raw token retained');
 await page.reload();await page.locator('#rememberedBox').waitFor({state:'visible'});
 if(await page.locator('#loginBox').isVisible())throw Error('login box visible after reload');
 await page.locator('#panelLogout').click();await page.locator('#loginBox').waitFor({state:'visible'});await page.reload();await page.locator('#loginBox').waitFor({state:'visible'});
 if(sql.prepare('SELECT COUNT(*) n FROM panel_sessions').get().n!==0)throw Error('session not revoked');
 if(errors.length)throw Error(errors.join('\n'));
 console.log('PASS Chromium real cookie login, raw key cleared, reload auto-login, logout revoked session and stays logged out');
}finally{await browser.close();server.close()}
