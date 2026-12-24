import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {panel} from '../cloud/panel.mjs';

const script=panel.split('<script type="module">')[1].split('</script>')[0];
test('console preserves native controls and valid embedded JS',()=>{
 assert.doesNotThrow(()=>new vm.Script(script));
 for(const id of ['token','refresh','rememberLogin','panelLogout','submit','engine','idea','project','providerHint','checkQuota','jobFilter','activeTab','completedTab','activeCount','doneCount','archiveTabCount','taskCurrent','archiveFilter','archiveJobs','archiveDetails','archiveCount','archiveLink','metrics','qualityMetrics','qualitySample','liveVersion','newTask','createTask','overview','taskList','technicalDetails','qualityDetails']){
  assert.equal(panel.match(new RegExp('id="'+id+'"','g'))?.length,1,id);
 }
 assert.match(panel,/name="viewport"/);
 assert.match(panel,/<details class="card" id="technicalDetails">/);
 assert.match(panel,/<details class="separator" id="qualityDetails">/);
 assert.match(panel,/<details id="createTask" hidden>/);
 assert.doesNotMatch(panel,/id="(?:productWork|activeStage|latestApkRows|completedRows|sourceLibrary)"/);
 assert.match(panel,/<footer><span id="liveVersion"/);
 assert.match(panel,/button,\.compact,a\.control\{min-height:48px\}/);
 assert.doesNotMatch(script,/\.innerHTML\s*=/);
});

// Lightweight DOM/API fixture exercises real panel JS without a browser dependency.
// It does not replace physical layout, CSS, or accessibility testing.
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.hidden=false;this.disabled=false;this.value='';this.checked=false;this.textContent='';this.attributes={};}
 append(...items){this.children.push(...items);}
 replaceChildren(...items){this.children=items;this.textContent='';}
 addEventListener(){}
 setAttribute(k,v){this.attributes[k]=String(v);}
 get childElementCount(){return this.children.length;}
 focus(){}
 scrollIntoView(){}
}
test('console renders actual progress/version and sends only explicit repair and quota actions',async()=>{
 const ids=Object.fromEntries([...panel.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],new Element(m[1])]));
 const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',failed='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',quota='cccccccc-cccc-4ccc-8ccc-cccccccccccc',verified='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 const run='https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/123';
 const jobs=[{id,engine:'godot',status:'running',idea:'Actual task',created:'2026-12-24',run_url:run,agent_progress_json:JSON.stringify({phase:'coding',planned:4,completed:1,title:'Real code edit',attempt:2,updated_at:'2026-12-24T09:00:00Z'}),progress_json:JSON.stringify({completed:2,total:5,steps:[{name:'verify',status:'in_progress',steps:[{name:'Android build',status:'in_progress'}]}]})},{id:failed,engine:'godot',status:'failed',idea:'Repair task',created:'2026-12-24',run_url:run},{id:quota,engine:'godot',status:'waiting_quota',idea:'Resume task',created:'2026-12-24',run_url:run},{id:verified,engine:'godot',status:'verified',idea:'Verified standalone game',created:'2026-12-24',run_url:'https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/567'}];
 const requests=[];let createCalls=0;const copies=[],downloads=[];
 const zip=Uint8Array.from([80,75,3,4,0,1,2,3]);const zipHash=Buffer.from(await crypto.subtle.digest('SHA-256',zip)).toString('hex');let downloadMode='ok';
 const replies={'/health':{version:'0.2.7',configured:true,dispatch:true,runner:true},'/api/session':{authenticated:true},'/api/jobs?view=panel':{jobs:jobs.filter(j=>j.status!=='failed'),archive:jobs.filter(j=>j.status==='failed')},'/api/summary?view=panel':{counts:jobs.map(j=>({status:j.status,count:1}))},'/api/projects':{projects:[]},'/api/provider-readiness':{available:false},'/api/quality-metrics':{sample_size:0,first_pass_rate:null,early_stops:null,avg_repairs:null},'/api/session/logout':{authenticated:false}};
 const ctx=vm.createContext({console,crypto,Date,URL,Blob,Response,TextEncoder,Option:class extends Element{constructor(label,value){super('option');this.textContent=label;this.value=value;}},navigator:{userAgent:'fixture browser',clipboard:{writeText:async v=>copies.push(v)}},document:{getElementById:id=>ids[id],createElement:tag=>{const e=new Element(tag);e.click=()=>downloads.push(e.download);e.remove=()=>{};return e;},addEventListener(){},body:new Element('body')},setInterval(){},setTimeout(){},fetch:async(path,opts={})=>{requests.push({path,opts});if(path.endsWith('/artifact-download')){
 const hash=path.includes('/acceptance-apks/')?'b'.repeat(64):'a'.repeat(64);
 return new Response(zip,{status:200,headers:{'Content-Type':'application/zip','X-GDA-Artifact-Bytes':String(zip.length),'X-GDA-Artifact-Sha256':downloadMode==='bad-hash'?'c'.repeat(64):zipHash,'X-GDA-APK-Sha256':hash,'X-GDA-APK-Bytes':downloadMode==='bad-size'?'9':'1048576','X-GDA-Run-Attempt':'1','Content-Disposition':'attachment; filename="gda-verified-123.zip"'}});
 }if(path.endsWith('/cancel')&&opts.method==='POST'){const job=jobs.find(j=>path.includes(j.id));job.status='cancel_requested';job.cancel_requested_at=1;return Response.json({status:'cancel_requested'},{status:202});}if(path==='/api/jobs'&&opts.method==='POST'){createCalls++;return createCalls===1?Response.json({error:'uncertain dispatch'},{status:502}):Response.json({dispatched:true,id:'new-fixture-id',existing:true});}if(path==='/api/jobs?view=panel'){const archived=j=>['failed','cancelled','cancel_requested'].includes(j.status);return Response.json({jobs:jobs.filter(j=>!archived(j)),archive:jobs.filter(archived)});}if(path==='/api/summary?view=panel')return Response.json({counts:jobs.map(j=>({status:j.status,count:1}))});return Response.json(replies[path]||{dispatched:true,id:'new-fixture-id'});}});
 new vm.Script(script).runInContext(ctx);
 // Let remembered-session lookup and initial refresh settle.
 await new Promise(resolve=>setTimeout(resolve,30));
 assert.equal(ids.liveVersion.textContent,'Canlı v0.2.7');
 assert.equal(ids.qualitySample.textContent,'Henüz yeterli doğrulanmış görev ölçümü yok.');
 assert.deepEqual(ids.qualityMetrics.children.map(x=>x.children[0].textContent),['Yetersiz','Yetersiz','Yetersiz']);
 replies['/api/quality-metrics']={sample_size:3,first_pass_rate:33.33,early_stops:1,avg_repairs:0.67};
 await ids.refresh.onclick();
 assert.deepEqual(ids.qualityMetrics.children.map(x=>x.children[0].textContent),['33.33%','1','0.67']);
 assert.equal(ids.rememberedBox.hidden,false);assert.equal(ids.loginBox.hidden,true);
 assert.match(ids.summary.textContent,/aktif.*bekliyor.*hazır/);
 const hash='a'.repeat(64);
 ids.completedTab.onclick();
 assert.equal(ids.jobs.children.length,1);assert.ok(!ids.jobs.children[0].children.some(n=>n.textContent==='APK indir'));
 // Explicit gated job proof and actual hash copy; no raw hash in product card.
 const verifiedJob=jobs.find(j=>j.id===verified);
 Object.assign(verifiedJob,{gate_verified:true,gate_apk_sha256:hash,gate_apk_bytes:1048576,gate_run_attempt:1,gate_verified_at:'2026-12-24T10:00:00Z'});
 await ids.refresh.onclick();
 const flatten=node=>[node,...node.children.flatMap(flatten)];
 assert.equal(flatten(ids.jobs).filter(n=>n.textContent==='Son doğrulanmış APK').length,1);assert.equal(ids.jobs.children.length,1);
 assert.ok(flatten(ids.jobs).some(n=>n.attributes['aria-label']==='Doğrulanmış APK arşivini indir'));
 assert.ok(!flatten(ids.jobs).some(n=>n.textContent.includes(hash)));
 await flatten(ids.jobs).find(n=>n.textContent==='Hash').onclick();
 assert.equal(copies.at(-1),hash);
 await flatten(ids.jobs).find(n=>n.attributes['aria-label']==='Doğrulanmış APK arşivini indir').onclick();
 assert.equal(downloads.at(-1),'gda-verified-123.zip');
 assert.match(ids.message.textContent,/Doğrulanmış ZIP indirildi/);
 const downloadCount=downloads.length;
 downloadMode='bad-size';await flatten(ids.jobs).find(n=>n.attributes['aria-label']==='Doğrulanmış APK arşivini indir').onclick();
 assert.equal(downloads.length,downloadCount);assert.match(ids.message.textContent,/APK doğrulama kaydı değişti/);
 downloadMode='bad-hash';await flatten(ids.jobs).find(n=>n.attributes['aria-label']==='Doğrulanmış APK arşivini indir').onclick();
 assert.equal(downloads.length,downloadCount);assert.match(ids.message.textContent,/Arşiv SHA-256 özeti eşleşmiyor/);
 downloadMode='ok';
 assert.equal(requests.filter(r=>r.opts.method==='POST').length,0);
 // Proof withdrawn: no APK controls even though job is verified as a source.
 verifiedJob.gate_verified=false;await ids.refresh.onclick();
 assert.ok(!flatten(ids.jobs).some(n=>n.attributes['aria-label']==='Doğrulanmış APK arşivini indir'));
 replies['/api/acceptance-apks']={acceptances:[{scope:'isolated_acceptance',status:'verified',run_id:'123',run_url:run,title:'NEON ÇEKİRDEK',verified_at:'2026-12-24T12:00:00Z',apk_sha256:'b'.repeat(64),apk_bytes:1048576,archive_sha256:zipHash,archive_bytes:zip.length}]};
 await ids.acceptanceRefresh.onclick();
 assert.equal(ids.jobs.children.length,2);assert.ok(flatten(ids.jobs).some(n=>n.textContent==='NEON ÇEKİRDEK'));assert.equal(flatten(ids.jobs).filter(n=>n.textContent==='Son doğrulanmış APK').length,1);assert.equal(flatten(ids.jobs).filter(n=>n.attributes['aria-label']==='Doğrulanmış APK arşivini indir').length,1);
 await flatten(ids.jobs).find(n=>n.attributes['aria-label']==='Doğrulanmış APK arşivini indir').onclick();assert.equal(downloads.length,downloadCount+1);
 downloadMode='bad-hash';await flatten(ids.jobs).find(n=>n.attributes['aria-label']==='Doğrulanmış APK arşivini indir').onclick();assert.equal(downloads.length,downloadCount+1);
 downloadMode='ok';replies['/api/acceptance-apks']={acceptances:[]};await ids.acceptanceRefresh.onclick();
 assert.ok(!flatten(ids.jobs).some(n=>n.attributes['aria-label']==='Doğrulanmış APK arşivini indir'));
 ids.activeTab.onclick();assert.ok(flatten(ids.jobs).some(n=>n.tag==='progress'));
 ids.newTask.onclick();assert.equal(ids.createTask.open,true);assert.equal(ids.createTask.hidden,false);
 ids.newTask.onclick();assert.equal(ids.createTask.hidden,true);
 const all=node=>[node,...node.children.flatMap(all)];
 const progress=all(ids.jobs).find(n=>n.tag==='progress');assert.equal(progress.value,2);assert.equal(progress.max,5);
 assert.ok(all(ids.jobs).some(n=>n.textContent==='1 / 4 kod adımı statik kontrolden geçti (oynanış değil)'));
 assert.ok(all(ids.jobs).some(n=>n.textContent==='Real code edit · Deneme 2'));
 assert.equal(requests.filter(r=>r.opts.method==='POST').length,0);
 assert.equal(ids.jobs.children.length,2);assert.equal(ids.archiveJobs.children.length,1);assert.ok(!all(ids.jobs).some(n=>n.textContent==='Repair task'));assert.equal(ids.archiveCount.textContent,'1 kayıt');
 assert.equal(ids.activeCount.textContent,'2');assert.equal(ids.doneCount.textContent,'1');assert.equal(ids.archiveTabCount.textContent,'1');
 assert.equal(ids.jobArchive.hidden,true);assert.equal(ids.activeTab.attributes['aria-pressed'],'true');
 ids.completedTab.onclick();assert.equal(ids.completedTab.attributes['aria-pressed'],'true');assert.equal(ids.jobs.children.length,1);assert.ok(all(ids.jobs).some(n=>n.textContent==='Verified standalone game'));assert.equal(ids.activeFilters.hidden,true);
 await ids.refresh.onclick();assert.equal(ids.completedTab.attributes['aria-pressed'],'true');assert.ok(!all(ids.jobs).some(n=>n.textContent==='Actual task'));
 assert.ok(!all(ids.jobs).some(n=>n.textContent==='APK indir'));verifiedJob.gate_verified=true;
 await ids.refresh.onclick();assert.ok(all(ids.jobs).some(n=>n.textContent==='APK indir'));verifiedJob.gate_verified=false;
 ids.activeTab.onclick();assert.equal(ids.jobs.children.length,2);

 ids.completedTab.onclick();ids.publish.checked=true;ids.autoResume.checked=true;ids.idea.value='Preserve unsent draft';
 const pick=all(ids.jobs).find(n=>n.attributes['aria-label']==='Bu kaynaktan geliştir');assert.ok(pick);pick.onclick();
 assert.equal(ids.idea.value,'Preserve unsent draft');assert.equal(ids.publish.checked,true);assert.equal(ids.project.disabled,true);assert.equal(ids.projectField.hidden,true);
 assert.match(ids.resumeInfo.textContent,/Kayıtlı proje gerekmiyor/);assert.match(ids.resumeInfo.textContent,/567/);
 assert.equal(requests.filter(r=>r.opts.method==='POST').length,0);
 ids.cancelResume.onclick();assert.equal(ids.resumeBox.hidden,true);assert.equal(ids.projectField.hidden,false);assert.equal(ids.publish.checked,true);
 // Re-select exact verified source and submit a new instruction deliberately.
 all(ids.jobs).find(n=>n.attributes['aria-label']==='Bu kaynaktan geliştir').onclick();ids.idea.value='Refine the existing game HUD';await ids.submit.onclick();
 const continuation=requests.find(r=>r.path==='/api/jobs/'+verified+'/continue');assert.equal(continuation.opts.method,'POST');
 const continuationBody=JSON.parse(continuation.opts.body);assert.equal(continuationBody.idea,'Refine the existing game HUD');assert.equal(continuationBody.publish_apk,true);assert.equal(continuationBody.auto_resume,true);assert.match(continuationBody.request_id,/^[a-f0-9-]{36}$/);
 assert.equal(requests.filter(r=>r.path==='/api/jobs'&&r.opts.method==='POST').length,0);
 assert.equal(ids.resumeBox.hidden,true);ids.publish.checked=false;
 ids.archiveLink.onclick();assert.equal(ids.archiveDetails.open,true);ids.archiveFilter.value='failed';ids.archiveFilter.onchange();assert.equal(ids.archiveJobs.children.length,1);
 const repair=all(ids.archiveJobs).find(n=>n.textContent==='AI ile derleme hatasını onar');assert.ok(repair);
 await repair.onclick();
 const repairCall=requests.find(r=>r.path.endsWith('/repair-failed'));assert.equal(repairCall.opts.method,'POST');assert.match(JSON.parse(repairCall.opts.body).request_id,/^[a-f0-9-]{36}$/);
 ids.jobFilter.value='waiting_quota';ids.jobFilter.onchange();
 const resume=all(ids.jobs).find(n=>n.textContent==='Kaldığı görevden devam et (ücretsiz)');assert.ok(resume);
 await resume.onclick();assert.ok(requests.find(r=>r.path.endsWith('/resume-quota')&&r.opts.method==='POST'));
 ids.jobFilter.value='running';ids.jobFilter.onchange();const cancel=all(ids.jobs).find(n=>n.textContent==='Görevi iptal et');assert.ok(cancel);await cancel.onclick();
 assert.ok(requests.find(r=>r.path.endsWith('/cancel')&&r.opts.method==='POST'));assert.match(ids.message.textContent,/GitHub sonucu bekleniyor/);
 ids.jobFilter.value='';ids.jobFilter.onchange();ids.archiveFilter.value='cancel_requested';ids.archiveFilter.onchange();assert.equal(ids.jobs.children.length,1);assert.equal(ids.archiveJobs.children.length,1);assert.ok(!all(ids.jobs).some(n=>n.textContent==='Actual task'));assert.ok(all(ids.archiveJobs).some(n=>n.textContent==='Actual task'));assert.ok(!all(ids.archiveJobs).some(n=>n.textContent==='Görevi iptal et'));
 ids.engine.value='creator3d';ids.engine.onchange();assert.equal(ids.project.disabled,true);assert.equal(ids.projectField.hidden,true);assert.match(ids.engineHint.textContent,/Özgün 3D/);ids.idea.value='A new bounded task';await ids.submit.onclick();
 assert.match(ids.message.textContent,/uncertain dispatch/);await ids.submit.onclick();
 const creations=requests.filter(r=>r.path==='/api/jobs'&&r.opts.method==='POST');
 assert.equal(creations.length,2);
 const first=JSON.parse(creations[0].opts.body),second=JSON.parse(creations[1].opts.body);
 assert.match(first.request_id,/^[a-f0-9-]{36}$/);assert.equal(first.request_id,second.request_id);assert.equal(first.engine,'godot');assert.equal(first.template_profile,'creator3d');assert.equal(second.template_profile,'creator3d');
 await ids.panelLogout.onclick();
 assert.equal(ids.qualityMetrics.children.length,0);
 assert.equal(ids.qualitySample.textContent,'Giriş gerekli.');

});
