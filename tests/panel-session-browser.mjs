import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import worker from '../cloud/worker.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../cloud/schema.sql',import.meta.url),'utf8'));
const DB={prepare(statement){let args=[];return {bind(...v){args=v;return this},async run(){return {meta:{changes:sql.prepare(statement).run(...args).changes}}},async all(){return {results:sql.prepare(statement).all(...args)}},async first(){return sql.prepare(statement).get(...args)??null}}},async batch(statements){sql.exec('BEGIN');try{const out=[];for(const s of statements)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
const jobId='6ea9d604-230c-4a2d-9ec0-7184165be313';
sql.prepare("INSERT INTO jobs(id,idea,engine,status,detail,run_url,progress_json) VALUES(?,?,'godot','failed',?,?,?)").run(jobId,'Fixture: engine source verification','Compiler stopped; no APK','https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/12345',JSON.stringify({total:5,completed:3,steps:[{name:'generate',status:'success',steps:[]},{name:'verify',status:'failure',steps:[{name:'Verify syntax and build',status:'failure'}]}]}));
const verifiedId='7ea9d604-230c-4a2d-9ec0-7184165be313', queuedId='8ea9d604-230c-4a2d-9ec0-7184165be313';
sql.prepare("INSERT INTO jobs(id,idea,engine,status,detail,run_url) VALUES(?,?,'godot','verified',?,?)").run(verifiedId,'Fixture: completed game source','Build verified','https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/12346');
const observed={schema:1,run_attempt:2,scope:'bounded_cases_only',candidate_sha256:'a'.repeat(64),evidence_sha256:'b'.repeat(64),cases:[{name:'1. Crystal score',result:'passed',before:0,after:1},{name:'2. Victory',result:'unverified',before:null,after:null}],repair:{state:'not_attempted',baseline:null}};
sql.prepare('UPDATE jobs SET gameplay_summary_json=?,gameplay_summary_attempt=? WHERE id=?').run(JSON.stringify(observed),2,verifiedId);

sql.prepare("INSERT INTO jobs(id,idea,engine,status,dispatch_phase,auto_resume_budget,auto_resume_until) VALUES(?,?,'godot','queued','ready',2,?)").run(queuedId,'Fixture: queued cancellable task',Date.now()+86400000);
const failedGenerationId='9ea9d604-230c-4a2d-9ec0-7184165be313';
sql.prepare("INSERT INTO jobs(id,idea,engine,status,run_url,progress_json) VALUES(?,?,'godot','failed',?,?)").run(failedGenerationId,'Fixture: failed generation','https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/12347',JSON.stringify({total:2,completed:2,steps:[{name:'generate',status:'failure',steps:[{name:'Generate scoped patches',status:'failure'},{name:'Record quota deferred',status:'failure'}]}]}));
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
 const version=page.locator('#liveVersion');await version.waitFor({state:'visible'});
 await page.waitForFunction(()=>/^v?\s*0\.\d+\.\d+/.test(document.getElementById('liveVersion').textContent.trim().replace(/^Canlı sürüm:\s*/i,''))||/0\.\d+\.\d+/.test(document.getElementById('liveVersion').textContent));
 await page.getByText('Fixture: engine source verification',{exact:false}).first().waitFor();
 const failedGen=page.locator('#jobs article').filter({hasText:'Fixture: failed generation'});
 await failedGen.getByRole('button',{name:'Kalan kod adımlarına devam et'}).waitFor();
 console.log('PASS real Chromium shows failed-generation recovery only on actual generation error');
 await page.locator('#completedRows').getByText('Fixture: completed game source').waitFor();
 await page.locator('#completedRows').getByText('Mekanik: 1 başarılı · 0 başarısız · 1 belirsiz').waitFor();
 const verified=page.locator('#jobs article').filter({hasText:'Fixture: completed game source'});
 await verified.getByText('Ölçülen test sonuçları',{exact:true}).click();
 await verified.getByText('Önce: 0 · Sonra: 1',{exact:true}).waitFor();
 await verified.getByText('2. Victory',{exact:true}).waitFor();
 await verified.getByText('GitHub denemesi 2',{exact:false}).waitFor();
 console.log('PASS actual Chromium gameplay report, observed scalar values, unverified case and exact attempt');

 await page.locator('#idea').fill('Keep draft, improve menu and controls');
 if(!await page.locator('#autoResume').isChecked())throw Error('New-task auto-resume preference not visible');
 await page.locator('#autoResume').uncheck();
 await page.getByText('Kaynak ve yayın seçenekleri',{exact:true}).click();
 await page.locator('#publish').check();
 const beforeJobs=sql.prepare('SELECT COUNT(*) n FROM jobs').get().n;
 await page.locator('#completedRows').getByRole('button',{name:'Geliştirmeye devam et'}).click();
 if(!await page.locator('#resumeBox').isVisible()||!await page.locator('#engine').isDisabled()||!await page.locator('#project').isDisabled()||await page.locator('#idea').inputValue()!=='Keep draft, improve menu and controls'||!await page.locator('#publish').isChecked()||await page.locator('#autoResume').isChecked())throw Error('Exact source selection or draft preservation failed');
 if(sql.prepare('SELECT COUNT(*) n FROM jobs').get().n!==beforeJobs)throw Error('Selecting a completed project created a job');
 await page.locator('#cancelResume').click();
 if(await page.locator('#resumeBox').isVisible()||await page.locator('#engine').isDisabled())throw Error('Source selection could not be cleared');
 const queued=page.locator('#jobs article').filter({hasText:'Fixture: queued cancellable task'});
 await queued.getByRole('button',{name:'Otomatik devamı kapat'}).click();
 await page.waitForFunction(()=>document.getElementById('message').textContent.includes('Otomatik devam kapatıldı'));
 const stopped=sql.prepare('SELECT status,auto_resume_budget FROM jobs WHERE id=?').get(queuedId);
 if(stopped.status!=='queued'||stopped.auto_resume_budget!==0)throw Error('Stopping automatic resume cancelled current job or left budget');
 console.log('PASS actual Chromium automatic continuation preference and stop without task cancellation');
 await queued.getByRole('button',{name:'Görevi iptal et'}).click();
 await page.waitForFunction(()=>document.getElementById('message').textContent.includes('iptal edildi'));
 if(sql.prepare('SELECT status FROM jobs WHERE id=?').get(queuedId).status!=='cancelled')throw Error('Fresh queued job cancellation did not persist');
 if(sql.prepare('SELECT COUNT(*) n FROM jobs').get().n!==beforeJobs)throw Error('Cancellation created a job');
 console.log('PASS actual Chromium completed project selection, preserved draft, and local queued cancellation');

 mkdirSync('out/panel-screens',{recursive:true});
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:900});
  const geometry=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>window.innerWidth+1,cols:getComputedStyle(document.querySelector('.grid')).gridTemplateColumns.split(' ').length}));
  if(geometry.overflow||geometry.cols!==(width<851?1:2))throw Error('Panel layout overflow or invalid columns at '+width+': '+JSON.stringify(geometry));
  if(width!==320)await page.screenshot({path:'out/panel-screens/panel-'+width+'.png',fullPage:true});
 }
 await page.evaluate(()=>document.documentElement.classList.add('gda-native'));
 if(await page.locator('header').isVisible()||await page.locator('#loginBox').isVisible()||await page.locator('#rememberedBox').isVisible()||!await page.locator('#refresh').isVisible())throw Error('Embedded UI duplicates chrome or hides useful refresh');
 await page.evaluate(()=>document.documentElement.classList.remove('gda-native'));
 console.log('PASS real Chromium narrow/mobile/desktop layout and embedded chrome');

 await page.locator('#panelLogout').click();await page.locator('#loginBox').waitFor({state:'visible'});await page.reload();await page.locator('#loginBox').waitFor({state:'visible'});
 if(sql.prepare('SELECT COUNT(*) n FROM panel_sessions').get().n!==0)throw Error('session not revoked');
 if(errors.length)throw Error(errors.join('\n'));
 console.log('PASS Chromium real cookie login, raw key cleared, reload auto-login, logout revoked session and stays logged out');
}finally{await browser.close();server.close()}
