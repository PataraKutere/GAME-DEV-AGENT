export const panel = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>DemirGame</title><style>
:root{color-scheme:dark;font:16px/1.5 system-ui,-apple-system,sans-serif;color:#e6edf5;background:#0d1117;--panel:#151b23;--line:#303945;--muted:#a5b0c2;--primary:#78d8b8;--focus:#9ae6d0}
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0}main{max-width:1440px;margin:auto;padding:20px clamp(14px,3vw,36px) 40px}h1,h2,h3,p{margin:0}h1{font-size:clamp(1.25rem,3vw,1.75rem);line-height:1.2}h2{font-size:1.1rem}p,small,.muted{color:var(--muted)}a{color:#91dce8;overflow-wrap:anywhere}header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:22px}.brand{display:flex;align-items:center;gap:12px}.mark{display:grid;place-items:center;border:1px solid #36594e;background:#17352d;border-radius:9px;color:var(--primary);font-size:.8rem;font-weight:800;width:44px;height:44px}.eyebrow{font-weight:700;font-size:.72rem;letter-spacing:.1em;color:var(--primary)}.tag,.badge{display:inline-flex;align-items:center;gap:6px;font-size:.77rem;font-weight:650;padding:5px 10px;border-radius:6px;background:#27303d;color:#d3dbe5;overflow-wrap:anywhere}.badge.verified{background:#17392c;color:#99ebbe}.badge.running,.badge.static_pass,.badge.dispatched{background:#203746;color:#a7dcfa}.badge.waiting_quota,.badge.cancel_requested{background:#403219;color:#f2cd83}.badge.failed,.badge.cancelled{background:#442b30;color:#ffc1c2}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:clamp(14px,2vw,22px);min-width:0}.card+.card{margin-top:16px}.grid{display:grid;grid-template-columns:minmax(290px,.88fr) minmax(0,1.35fr);gap:18px;align-items:start}.column{min-width:0}.sectionHead{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px}.description{font-size:.88rem;margin:6px 0 14px}.formRow,.buttonRow{display:flex;gap:10px;align-items:end;flex-wrap:wrap}.formRow>*{flex:1;min-width:0}.buttonRow>*{flex:1 1 150px}label{display:block;font-size:.85rem;font-weight:600;margin:12px 0 6px;color:#cbd5e1}textarea,input,select,button{font:inherit;color:inherit;min-width:0;max-width:100%;border-radius:7px}textarea,input,select{width:100%;min-height:44px;padding:11px 12px;border:1px solid #414b59;background:#0e141c}textarea{min-height:124px;resize:vertical}input[type=checkbox]{accent-color:var(--primary);width:18px;min-height:18px;margin:0}.checklabel{display:flex;align-items:flex-start;gap:8px;font-weight:400}.checklabel input{flex:none;margin-top:3px}button{cursor:pointer;background:var(--primary);color:#10251d;font-weight:700;border:1px solid transparent;min-height:44px;padding:10px 13px;line-height:1.3}button.danger{background:#482b31;color:#ffd4d6;border-color:#79505a}button.secondary{background:#252e3b;color:#e6edf5;border-color:#394454}button:disabled{opacity:.48;cursor:not-allowed}button:hover:not(:disabled){filter:brightness(1.08)}button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,summary:focus-visible{outline:2px solid var(--focus);outline-offset:3px}.wide{width:100%;margin-top:12px}.compact{min-height:40px;font-size:.84rem}.separator{margin-top:16px;padding-top:14px;border-top:1px solid var(--line)}
details{min-width:0}summary{cursor:pointer;font-weight:650;color:#d5deeb;min-height:40px;display:list-item;padding:9px 0}details[open]>summary{margin-bottom:6px}#loginBox,#rememberedBox{margin-bottom:14px;padding:12px;border:1px solid var(--line);background:#10161e;border-radius:8px}#loginHint{font-size:.8rem;margin-top:8px}#message{min-height:22px;color:#c7ddf1;overflow-wrap:anywhere;margin-top:10px;font-size:.86rem}#resumeBox{padding:12px;border:1px solid #436c61;background:#132c27;border-radius:8px;margin-top:14px}#resumeInfo{overflow-wrap:anywhere}
.metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:12px 0}.metric{padding:10px;border-radius:7px;border:1px solid var(--line);background:#10161e;min-width:0}.metric strong{display:block;color:#edf3fa;font-size:1.4rem;font-variant-numeric:tabular-nums}.metric span{display:block;color:var(--muted);font-size:.76rem}.readiness{font-size:.83rem;overflow-wrap:anywhere}.toolbar{display:flex;gap:10px;align-items:end;justify-content:space-between;flex-wrap:wrap;margin:12px 0}.toolbar label{margin-top:0}.toolbar div{flex:1;min-width:150px}#lastSync{display:block;margin:8px 0}
article{border:1px solid var(--line);background:#10161e;border-radius:9px;padding:14px;margin-top:10px;min-width:0}article.active{border-color:#375a68}.jobHeading{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}.jobIdea{margin:10px 0 8px;color:#e6edf5;white-space:pre-wrap;overflow-wrap:anywhere;font-weight:500}.jobMeta,.scope{font-size:.78rem;display:block;color:var(--muted);overflow-wrap:anywhere}.scope{margin-top:8px}.progressBox{margin-top:12px;padding:10px;border-radius:7px;background:#18212b}.progressBox p{font-size:.8rem}progress{display:block;width:100%;height:9px;margin:8px 0;accent-color:var(--primary)}.step{font-size:.82rem;margin:5px 0;color:#d5deeb;overflow-wrap:anywhere}.step.failed{color:#ffc1c2}.step.current{color:#a7dcfa}.jobTools{margin-top:12px;border-top:1px solid var(--line)}.links{display:flex;gap:10px 16px;flex-wrap:wrap;margin-top:10px;font-size:.83rem}.jobTools pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.5 ui-monospace,monospace;color:#b9c5d6}.primaryTools{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.primaryTools button{flex:1 1 190px}.empty{padding:22px;border:1px dashed var(--line);border-radius:8px;text-align:center;font-size:.9rem}footer{font-size:.79rem;color:var(--muted);margin-top:24px;text-align:center}
.gda-native header,.gda-native #loginBox,.gda-native #rememberedBox{display:none!important}.gda-native main{padding-top:12px}
@media(max-width:850px){.grid{grid-template-columns:1fr}.metrics{grid-template-columns:repeat(3,minmax(0,1fr))}.card+.card{margin-top:12px}}@media(max-width:400px){main{padding:12px}.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.formRow>*{flex:1 1 100%}.brand{gap:8px}.mark{width:38px;height:38px}}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}
/* Measured gameplay outcomes (not a claimed game-completion score) */
.gameplayBadges{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}.gameplayRow{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:6px;padding:10px 0;border-bottom:1px solid var(--line)}.gameplayRow strong{overflow-wrap:anywhere;font-size:.86rem}.gameplayRow small{grid-column:1/-1;overflow-wrap:anywhere}.gameplayCases summary{font-size:.85rem}.gameplayBox .scope{overflow-wrap:anywhere}
/* Build library and workspace hierarchy */
.workspaceNav{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 18px;padding:8px;border:1px solid var(--line);border-radius:10px;background:#10161e}.workspaceNav a{display:inline-flex;align-items:center;min-height:42px;padding:8px 14px;text-decoration:none;color:#cbd5e1;border-radius:7px;font-weight:650;font-size:.86rem}.workspaceNav a:hover,.workspaceNav a:focus-visible{background:#26313c;color:var(--primary)}.library{margin-bottom:18px;border-color:#394f49;background:linear-gradient(120deg,#14211f,#151b23 54%)}.library .sectionHead{margin-bottom:8px}.libraryCount{color:#a8dcca}.buildGrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:14px 0 4px}.buildCard{display:flex;flex-direction:column;gap:8px;border:1px solid #35423f;background:#101a1b;border-radius:10px;padding:14px;min-width:0}.buildCard.selected{border-color:#7ad8b7;box-shadow:inset 0 0 0 1px #7ad8b7}.buildCard h3{font-size:.95rem;overflow-wrap:anywhere}.buildCard .buildIdea{font-size:.83rem;color:#e2e8ee;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.45}.buildCard .buildMeta{font-size:.77rem;overflow-wrap:anywhere}.buildCard button{width:100%;margin-top:auto}.buildCard .links{margin-top:0}.sourceMode{font-size:.78rem;color:var(--primary);background:#192f2b;border:1px solid #376457;border-radius:5px;padding:5px 8px}.selectedSourceTitle{color:#b9f2dd;font-size:.83rem;font-weight:700;margin-bottom:6px}.buildCard .badge{align-self:flex-start}.buildCard .buildFoot{margin-top:auto;display:flex;flex-direction:column;gap:8px}.buildMore{margin-top:8px}.grid>div{min-width:0}@media(max-width:850px){.buildGrid{grid-template-columns:repeat(2,minmax(0,1fr))}.workspaceNav{margin-bottom:12px}}@media(max-width:550px){.buildGrid{grid-template-columns:1fr}.workspaceNav a{flex:1 1 120px;justify-content:center}.library{margin-bottom:14px}.buildCard{padding:12px}.buildCard .buildIdea{font-size:.82rem}}
</style></head><body><main><header><div class="brand"><span class="mark" aria-hidden="true">DG</span><div><p class="eyebrow">GELİŞTİRME KONSOLU</p><h1>DemirGame</h1></div></div><div class="statusbar"><span class="tag" id="liveVersion">Sürüm bilinmiyor</span> <span class="tag" id="health">Bağlantı kontrol ediliyor</span></div></header>
<nav class="workspaceNav" aria-label="Çalışma alanları"><a href="#createTask">Görev oluştur</a><a href="#completedBuilds">Son APK</a><a href="#taskList">Görev takibi</a><a href="#jobArchive" id="archiveLink">Görev arşivi</a></nav>
<section class="card library" id="completedBuilds" aria-labelledby="completedTitle"><div class="sectionHead"><h2 id="completedTitle">Son doğrulanan APK</h2><span id="completedCount" class="tag libraryCount">Giriş gerekli</span></div><p class="description">Doğrulanmış bir oyunun veya projenin aynı kaynak arşivinden yeni geliştirme başlat. Kayıtlı proje oluşturman gerekmez.</p><div id="completedRows"><p class="empty">Giriş yaptıktan sonra doğrulanmış derlemeler burada görünecek.</p></div><button id="completedMore" class="secondary compact buildMore" hidden>Daha fazla derleme göster</button><p class="scope">Derlemenin doğrulanması tüm oyun özelliklerinin veya fiziksel cihaz performansının doğrulandığı anlamına gelmez. Kaynağı seçmek tek başına yeni bir iş başlatmaz.</p></section>
<div class="grid"><div class="column">
<section class="card" id="createTask" aria-labelledby="createTitle"><div class="sectionHead"><h2 id="createTitle">Yeni görev</h2><span class="sourceMode" id="sourceMode">Yeni oyun / kayıtlı proje</span></div><p class="description">Ne geliştirmek istediğini yaz. Derleme, test ve hata kayıtlarını buradan takip et.</p>
<div id="loginBox"><label for="token">Panel erişim anahtarı</label><input id="token" type="password" autocomplete="off" placeholder="Mevcut erişim anahtarı"><button class="secondary wide" id="rememberLogin">Giriş yap ve bu cihazı hatırla</button><p id="loginHint" role="status">Güvenli oturum 30 gün korunur; aktif kullanımda yenilenir.</p></div>
<div id="rememberedBox" hidden><div class="sectionHead"><small>Güvenli oturum açık</small><button class="secondary compact" id="panelLogout">Çıkış yap</button></div></div>
<div class="formRow"><div><label for="engine">Oyun motoru</label><select id="engine"><option value="godot">Godot 4 · Kilitli 2D (Android)</option><option value="canvas">Canvas 2D</option><option value="three">Three.js 3D</option></select></div><div id="projectField"><label for="project">Proje</label><select id="project"><option value="">Yeni oyun</option></select></div></div>
<div id="resumeBox" hidden><p class="selectedSourceTitle">Doğrulanmış kaynak seçildi</p><p id="resumeInfo"></p><p class="scope">Yalnız bu kaynak geliştirilecek. Yeni görev başlatmak için aşağıya yeni talimatı yaz ve düğmeye bas.</p><button class="secondary wide" id="cancelResume">Kaynağı kaldır · yeni görev moduna dön</button></div>
<label for="idea">Geliştirme talimatı</label><textarea id="idea" placeholder="Örn. Neon mor tema, 6 enerji, 4 can ve 60 saniye."></textarea>
<details><summary>Kaynak ve yayın seçenekleri</summary><div id="projectSourceBox" hidden><label class="checklabel"><input id="repositoryBase" type="checkbox"> Son doğrulanmış kaynak yerine GitHub dalını esas al</label><p class="description" id="projectSourceHint">Varsayılan: son doğrulanmış proje kaynağından devam.</p></div><label class="checklabel"><input id="publish" type="checkbox"> Herkese açık GitHub Release oluştur (yalnız doğrulanmış Android APK)</label><p class="description">Kapalı olduğunda doğrulanmış özel arşiv teslimi değişmez.</p></details>
<label class="checklabel"><input id="autoResume" type="checkbox" checked> Ücretsiz bütçe dolarsa kaldığı kaynaktan otomatik devam et</label><p class="description">En fazla 2 otomatik devam, 24 saat içinde. Ücretli model ve yeni oyun kullanılmaz; devam derlemesi özel arşiv olarak teslim edilir. Dilediğinde görevden kapatabilirsin.</p><button id="submit" class="wide">Görevi başlat</button><p id="message" role="status" aria-live="polite"></p></section>
<section class="card"><details id="projectDetails"><summary>Proje hafızası</summary><p class="description">Var olan projeyi ve korunacak kararları kaydet. Yeni görevde proje seçildiğinde bağlam kullanılır.</p><label for="projectId">Proje kimliği</label><input id="projectId" placeholder="iron-kingdom"><label for="repository">GitHub deposu</label><input id="repository" placeholder="PataraKutere/IRON-KINGDOM"><label for="branch">Dal</label><input id="branch" value="main"><label for="memory">Korunacak kararlar ve notlar</label><textarea id="memory"></textarea><div class="buttonRow"><button id="saveProject">Projeyi kaydet</button><button id="projectHistory" class="secondary">Görev geçmişi</button></div><div id="projectHistoryRows"></div></details></section>
</div><div class="column"><section class="card" id="taskList" aria-labelledby="jobsTitle"><div class="sectionHead"><h2 id="jobsTitle">Görevler</h2><button class="secondary compact" id="refresh">Yenile</button></div><section id="acceptanceCard" hidden class="separator"><div class="sectionHead"><h3>Son gerçek üretim testi</h3><button class="secondary compact" id="acceptanceRefresh" type="button">Durumu yenile</button></div><div id="acceptanceBody"></div></section><p id="summary" aria-live="polite">Giriş yaptıktan sonra gerçek görev durumlarını gör.</p><div id="metrics" class="metrics" aria-label="Görev özeti"></div><section class="separator" aria-labelledby="qualityTitle"><h3 id="qualityTitle">Ajan kalitesi · son 30 gün</h3><p id="qualitySample" class="scope">Henüz doğrulanmış ölçüm yok.</p><div id="qualityMetrics" class="metrics" aria-label="Ajan kalite raporu"></div></section>
<details class="separator"><summary>Ücretsiz çalışma bütçesi</summary><div id="providerHint" class="readiness" aria-live="polite">Ücretsiz bağlantı durumu bekleniyor.</div><button id="checkQuota" type="button" class="secondary wide">Ücretsiz kotayı kontrol et</button></details>
<div class="toolbar"><div><label for="jobFilter">Görev durumu</label><select id="jobFilter"><option value="">Aktif ve tamamlananlar</option><option value="waiting_quota">Ücretsiz bütçe bekleyenler</option><option value="queued">Sırada</option><option value="dispatching">Başlatılıyor</option><option value="dispatched">Başlatıldı</option><option value="running">Çalışıyor</option><option value="static_pass">Doğrulanıyor</option><option value="verified">Derleme doğrulandı</option></select></div></div><small id="lastSync" aria-live="off"></small><div id="jobs"><p class="empty">Erişim anahtarını gir ve görevleri yenile.</p></div></section><section class="card" id="jobArchive" aria-labelledby="archiveTitle"><details id="archiveDetails"><summary><span id="archiveTitle">Görev arşivi</span> <span id="archiveCount" class="tag">Giriş gerekli</span></summary><p class="description">Başarısız, iptal edilmiş ve başka bir devam göreviyle değiştirilmiş kayıtlar burada saklanır. Hata kayıtları ve uygun kaynak kurtarma seçenekleri korunur.</p><div class="toolbar"><div><label for="archiveFilter">Arşiv durumu</label><select id="archiveFilter"><option value="">Tümü</option><option value="failed">Başarısız</option><option value="continued">Devam edilmiş eski kayıtlar</option><option value="cancel_requested">İptal bekleniyor</option><option value="cancelled">İptal edildi</option></select></div></div><div id="archiveJobs"><p class="empty">Giriş gerekli.</p></div></details></section></div></div>
<footer>Otomatik demo üretimi yok · Ücretli modele geçiş yok · <a href="https://github.com/PataraKutere/GAME-DEV-AGENT/actions" rel="noopener noreferrer">GitHub Actions</a></footer></main>
<script type="module">
const $=id=>document.getElementById(id);
let resume=null;
const quotaRequests=new Map();
const rebuildRequests=new Map(),repairRequests=new Map(),failedCodeRequests=new Map();
const openTools=new Set(),eventCache=new Map();
let latestJobs=[],archivedJobs=[],newRequest=null,completedExpanded=false,acceptanceChecked=0,acceptancePending=false;
const PENDING_CREATE='gda.pending-create.v1';
async function createRequestKey(body){
 const signature=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body)))),x=>x.toString(16).padStart(2,'0')).join('');
 if(!newRequest||newRequest.signature!==signature){
  let saved;try{saved=JSON.parse(localStorage.getItem(PENDING_CREATE)||'null');}catch{}
  newRequest=saved?.signature===signature&&/^[a-f0-9-]{36}$/i.test(saved.id)&&Number.isFinite(saved.created)&&Date.now()-saved.created<86400000&&Date.now()>=saved.created?saved:{signature,id:crypto.randomUUID(),created:Date.now()};
 }
 try{localStorage.setItem(PENDING_CREATE,JSON.stringify(newRequest));}catch{}
 return newRequest.id;
}
function clearCreateRequest(){newRequest=null;try{localStorage.removeItem(PENDING_CREATE);}catch{}}

let remembered=false,sessionEpoch=0;
const embeddedWebView=navigator.userAgent.toLowerCase().includes('; wv)');
function loginState(value){if(remembered!==value)sessionEpoch++;remembered=value;$('loginBox').hidden=value;$('rememberedBox').hidden=!value;}
function panelHeaders(json=true){const token=$('token').value;return {...(token?{Authorization:'Bearer '+token}:{}),...(json?{'Content-Type':'application/json'}:{})};}
function clearPrivatePanel(){
 $('acceptanceCard').hidden=true;$('acceptanceBody').replaceChildren();acceptanceChecked=0;acceptancePending=false;
 $('jobs').replaceChildren();$('archiveJobs').replaceChildren();$('archiveDetails').open=false;$('archiveCount').textContent='Giriş gerekli';$('archiveFilter').value='';$('jobFilter').value='';archivedJobs=[];$('completedRows').replaceChildren();$('completedCount').textContent='Giriş gerekli';$('completedMore').hidden=true;completedExpanded=false;$('projectHistoryRows').replaceChildren();$('project').replaceChildren(new Option('Yeni oyun',''));
 $('summary').textContent='Giriş gerekli.';$('metrics').replaceChildren();$('qualityMetrics').replaceChildren();$('qualitySample').textContent='Giriş gerekli.';$('lastSync').textContent='';latestJobs=[];openTools.clear();eventCache.clear();$('providerHint').textContent='Giriş gerekli.';
 for(const id of ['projectId','repository','memory','idea'])$(id).value='';$('publish').checked=false;$('autoResume').checked=true;
 clearCreateRequest();$("repositoryBase").checked=false;$("projectSourceBox").hidden=true;clearResume();$('completedCount').textContent='Giriş gerekli';$('completedRows').replaceChildren(element('p','Giriş yaptıktan sonra doğrulanmış derlemeler burada görünecek.','empty'));quotaRequests.clear();rebuildRequests.clear();repairRequests.clear();failedCodeRequests.clear();
}
if(embeddedWebView){$('rememberLogin').hidden=true;$('loginHint').textContent='Android uygulamasında üstteki Giriş düğmesinden “Bu cihazda güvenli sakla (otomatik giriş)” seçeneğini işaretle.';}

function clearResume(){
 const hadSource=!!resume;resume=null;$('repositoryBase').disabled=false;$('resumeBox').hidden=true;$('projectField').hidden=false;$('project').disabled=false;$('engine').disabled=false;
 if(hadSource){$('project').value='';$('repositoryBase').checked=false;$('projectSourceBox').hidden=true;}
 $('createTitle').textContent='Yeni görev';$('sourceMode').textContent=$('project').value?'Kayıtlı proje':'Yeni oyun / kayıtlı proje';$('submit').textContent='Görevi başlat';
 renderCompleted();
}
function setResume(job){
 if(job.status!=='verified'||!validRun(job.run_url)){ $('message').textContent='Yalnız doğrulanmış GitHub kaynakları seçilebilir.';return; }
 if(resume&&resume.id!==job.id&&resume.idea!==null){$('message').textContent='Önce gönderilen devam isteğini eşitle veya kaynak seçimini kaldır.';return;}
 $('repositoryBase').checked=false;$('repositoryBase').disabled=true;$('projectSourceBox').hidden=true;
 if(!resume||resume.id!==job.id)resume={id:job.id,request_id:crypto.randomUUID(),idea:null,publish:null,autoResume:null};
 const run=job.run_url.split('/').at(-1);
 $('resumeInfo').textContent=(job.project_id?'Proje: '+job.project_id:'Kayıtlı proje gerekmiyor')+' · '+job.engine+' · GitHub çalışma '+run+' · '+String(job.idea||'').slice(0,160);
 $('resumeBox').hidden=false;$('projectField').hidden=true;$('createTitle').textContent='Kaynağı geliştir';$('sourceMode').textContent='Seçili doğrulanmış derleme';$('submit').textContent='Bu kaynaktan geliştirmeyi başlat';
 $('engine').value=job.engine;$('project').value=job.project_id||'';if(!job.project_id)$('project').value='';$('project').disabled=true;$('engine').disabled=true;
 $('message').textContent='Kaynak seçildi. Yeni geliştirme talimatını yaz; henüz iş başlatılmadı.';
 renderCompleted();$('idea').focus();$('idea').scrollIntoView({block:'nearest'});
}
$('cancelResume').onclick=()=>{clearResume();$('message').textContent='Kaynak seçimi kaldırıldı. Yeni görev modundasın; henüz iş başlatılmadı.';};
async function api(path,method='GET',body){const epoch=sessionEpoch;const r=await fetch(path,{method,credentials:'same-origin',headers:panelHeaders(),...(body?{body:JSON.stringify(body)}:{})});const j=await r.json();if(epoch!==sessionEpoch)throw Error('Oturum değişti.');if(r.status===401&&remembered){loginState(false);clearPrivatePanel();}if(!r.ok)throw Error(j.error||'HTTP '+r.status);return j;}
async function restorePanelLogin(){
 if(embeddedWebView)return;
 try{const r=await fetch('/api/session',{credentials:'same-origin',cache:'no-store'});const j=await r.json();if(r.ok&&j.authenticated){loginState(true);$('token').value='';await refresh();$('message').textContent='Oturum güvenli şekilde geri yüklendi.';}}catch{}
}
$('rememberLogin').onclick=()=>action(async()=>{
 if(embeddedWebView)return;
 if(!$('token').value)throw Error('İlk giriş için geçerli erişim anahtarı gerekli.');
 const r=await fetch('/api/session/login',{method:'POST',credentials:'same-origin',headers:panelHeaders()});
 const j=await r.json();if(!r.ok||!j.authenticated)throw Error(j.error||'Giriş doğrulanamadı');
 $('token').value='';loginState(true);await refresh();$('message').textContent='Bu cihaz güvenli şekilde hatırlanacak.';
});
$('token').addEventListener('keydown',e=>{if(e.key==='Enter'&&!embeddedWebView){e.preventDefault();$('rememberLogin').click();}});
$('panelLogout').onclick=()=>action(async()=>{
 const r=await fetch('/api/session/logout',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'}});
 if(!r.ok)throw Error('Çıkış doğrulanamadı; tekrar dene.');
 $('token').value='';loginState(false);clearPrivatePanel();$('message').textContent='Güvenli oturum kapatıldı.';
});
async function downloadPrivate(job){
 if(job.gate_verified!==true||!(/^[a-f0-9]{64}$/).test(job.gate_apk_sha256||''))throw Error('Yeşil APK kapısı doğrulanmadı.');
 const epoch=sessionEpoch;const r=await fetch('/api/jobs/'+job.id+'/artifact-download',{headers:panelHeaders(false),credentials:'same-origin',redirect:'error'});
 if(!r.ok){let error='HTTP '+r.status;try{error=(await r.json()).error||error}catch{}throw Error(error);}
 if(r.headers.get('Content-Type')!=='application/zip'){await r.body.cancel().catch(()=>{});throw Error('Arşiv biçimi doğrulanamadı.');}
 const size=Number(r.headers.get('X-GDA-Artifact-Bytes'));
 if(!Number.isSafeInteger(size)||size<4||size>64*1024*1024){await r.body.cancel().catch(()=>{});throw Error('Büyük arşivi Android uygulamasından veya GitHub arşiv bağlantısından indir.');}
 const archiveHash=r.headers.get('X-GDA-Artifact-Sha256');
 if(!/^[a-f0-9]{64}$/.test(archiveHash||'')||r.headers.get('X-GDA-APK-Sha256')!==job.gate_apk_sha256||Number(r.headers.get('X-GDA-APK-Bytes'))!==job.gate_apk_bytes||Number(r.headers.get('X-GDA-Run-Attempt'))!==job.gate_run_attempt){await r.body.cancel().catch(()=>{});throw Error('APK doğrulama kaydı değişti.');}
 const reader=r.body.getReader(),chunks=[];let total=0;
 try{for(;;){const part=await reader.read();if(part.done)break;total+=part.value.byteLength;if(total>size)throw Error('Arşiv ölçüsü geçersiz.');chunks.push(part.value);}if(total!==size)throw Error('Arşiv eksik indi. Tekrar dene.');}
 catch(e){await reader.cancel().catch(()=>{});throw e;}
 const blob=new Blob(chunks,{type:'application/zip'});const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');if(digest!==archiveHash)throw Error('Arşiv SHA-256 özeti eşleşmiyor.');
 const match=(r.headers.get('Content-Disposition')||'').match(/filename="(gda-verified-[0-9]+\\.zip)"/);
 if(epoch!==sessionEpoch)throw Error('Oturum kapandı; indirme teslim edilmedi.');const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=match?match[1]:'gda-verified.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);$('message').textContent='Doğrulanmış ZIP indirildi. İçindeki APK imzalama bilgisini kontrol et.';
}
const statusLabels={queued:'Sırada',dispatching:'Başlatılıyor',dispatched:'Başlatıldı',running:'Çalışıyor',static_pass:'Üretim tamamlandı, doğrulanıyor',verified:'Derleme doğrulandı',failed:'Başarısız',partial_blocked:'Kısmi / engellendi',cancelled:'İptal edildi',cancel_requested:'İptal bekleniyor',waiting_quota:'Ücretsiz bütçe bekliyor',success:'Başarılı',failure:'Başarısız',in_progress:'Çalışıyor',completed:'Tamamlandı',skipped:'Atlandı',timed_out:'Zaman aşımı',startup_failure:'Başlatma hatası',action_required:'İşlem gerekli',unknown:'Bilinmiyor'};
const label=s=>statusLabels[s]||s||'Bilinmiyor';
const element=(tag,text,klass)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(klass)e.className=klass;return e;};
const button=(text,fn,klass='secondary')=>{const b=element('button',text,klass);b.type='button';b.onclick=fn;return b;};
const validRun=url=>typeof url==='string'&&url.startsWith('https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/')&&/^[0-9]{1,20}$/.test(url.slice('https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/'.length));
const validGitHub=url=>typeof url==='string'&&url.startsWith('https://github.com/PataraKutere/GAME-DEV-AGENT/');
function showReadiness(readiness){
 if(!readiness.available){$('providerHint').textContent='Henüz doğrulanmış ücretsiz kullanım özeti yok. Düşük kotada anahtarsız CPU modeli denenebilir.';return;}
 const q=readiness.openrouter||{},name=q.state==='known'?'OpenRouter ücretsiz kalan: '+q.remaining:q.state==='http_error'?'OpenRouter HTTP '+q.status:({not_configured:'OpenRouter bağlantısı yok',network_unavailable:'OpenRouter erişilemedi',counter_not_reported:'Kota sayacı bildirilmedi',invalid_metadata:'Kota bilgisi geçersiz'}[q.state]||'Kota bilinmiyor');
 const list=['gemini','nvidia'].map(n=>n.toUpperCase()+': '+(readiness.alternatives?.[n]?.eligible_by_config?'ücretsiz yapılandırılmış; kullanım doğrulanmadı':'hazır değil')).join(' · ');
 $('providerHint').textContent=name+' · '+list+' · Anahtarsız 7B CPU yedeği düşük veya belirsiz ücretsiz kotada hazırlanabilir. Son kontrol: '+(readiness.checked_at||'bilinmiyor')+' UTC';
}
function showMetrics(summary){
 const counts=Object.fromEntries(summary.counts.map(r=>[r.status,Number(r.count)]));
 const active=['queued','dispatching','dispatched','running','static_pass'].reduce((n,k)=>n+(counts[k]||0),0);
 const archived=(counts.failed||0)+(counts.cancelled||0)+(counts.cancel_requested||0)+(counts.continued||0);
 $('summary').textContent='Aktif, bekleyen ve doğrulanan '+(Object.values(counts).reduce((a,b)=>a+b,0)-archived)+' görev. Gerçek GitHub sonuçları.';
 $('archiveCount').textContent=String(archived)+' kayıt'+(archived>50?' · son 50 gösteriliyor':'');
 const tiles=[['Aktif / sırada',active],['Derleme doğrulandı',counts.verified||0],['Bütçe bekliyor',counts.waiting_quota||0]];
 $('metrics').replaceChildren(...tiles.map(([name,count])=>{const tile=element('div',undefined,'metric');tile.append(element('strong',String(count)),element('span',name));return tile;}));
}
function showQualityMetrics(q){
 const n=Number.isSafeInteger(q?.sample_size)&&q.sample_size>0?q.sample_size:0;
 const value=(x,unit='')=>n&&typeof x==='number'&&Number.isFinite(x)?String(x)+unit:'Yetersiz';
 $('qualitySample').textContent=n?n+' ölçülmüş gerçek görev · GitHub doğrulama/onarım makbuzları':'Henüz yeterli doğrulanmış görev ölçümü yok.';
 const tiles=[['İlk geçiş oranı',value(q?.first_pass_rate,'%')],['Erken durdurma',value(q?.early_stops)],['Ortalama onarım',value(q?.avg_repairs)]];
 $('qualityMetrics').replaceChildren(...tiles.map(([name,count])=>{const tile=element('div',undefined,'metric');tile.append(element('strong',count),element('span',name));return tile;}));
}
function appendProgress(article,job){
 let progress;try{progress=JSON.parse(job.progress_json||'null')}catch{}
 if(!Number.isInteger(progress?.total)||progress.total<=0||!Number.isInteger(progress.completed)||progress.completed<0||progress.completed>progress.total){
  if(['queued','dispatching','dispatched','running','static_pass','cancel_requested'].includes(job.status))article.append(element('p','Aşama sayısı henüz GitHub tarafından bildirilmedi.','scope'));
  return;
 }
 const box=element('div',undefined,'progressBox');
 const failedOrWaiting=['failed','partial_blocked','cancelled','cancel_requested','waiting_quota'].includes(job.status);
 if(failedOrWaiting){
  box.append(element('p',job.status==='waiting_quota'&&job.recovered_by?'Bu eski çalışma tamamlanmadı; devam kaydına geçildi.':'Derleme doğrulanmadı; bu çalışma APK başarısı değildir.','step failed'));
  box.append(element('p',progress.completed+' / '+progress.total+' GitHub adımı sonuçlandı (başarısız ve atlananlar dahil)','scope'));
 }else{
  const bar=document.createElement('progress');bar.max=progress.total;bar.value=progress.completed;bar.setAttribute('aria-label','GitHub sonuçlanan adım sayısı');
  box.append(element('p',progress.completed+' / '+progress.total+' GitHub adımı sonuçlandı (süre tahmini değil)'),bar);
 }
 const stageLabels={generate:'Plan ve kod',verify:'Test ve APK',gate:'APK kanıtı','green-gate':'APK kanıtı',report:'Sonuç',release:'Yayın',push:'Kaynak kaydı'};
 const stages=element('div',undefined,'links');
 const tech=element('details',undefined,'jobTools');tech.append(element('summary','Teknik aşamalar'));
 for(const stage of progress.steps||[]){
  stages.append(element('span',(stageLabels[stage.name]||stage.name)+' · '+label(stage.status),'badge '+(stage.status==='success'?'verified':stage.status==='failure'?'failed':'')));
  const failed=['failure','timed_out','startup_failure','action_required'].includes(stage.status);
  tech.append(element('p',stage.name+' · '+label(stage.status),'step'+(failed?' failed':stage.status==='in_progress'?' current':'')));
  for(const step of stage.steps||[])if(step.status==='in_progress'||['failure','timed_out','startup_failure','action_required'].includes(step.status))tech.append(element('p','↳ '+step.name+' · '+label(step.status),'step'+(step.status==='in_progress'?' current':' failed')));
 }
 box.append(stages,tech);article.append(box);
}
function appendAgentProgress(article,job){
 let p;try{p=JSON.parse(job.agent_progress_json||'null')}catch{return}
 if(!p||!Number.isInteger(p.planned)||!Number.isInteger(p.completed)||p.completed<0||p.planned<p.completed||p.planned>64)return;
 const labels={planning:'Plan hazırlanıyor',planned:'Plan hazır',coding:'Kod yazılıyor',task_pass:'Statik kod kontrolü geçti',split:'Görev daha küçük parçalara bölündü',paused:'Ücretsiz bütçe bekleniyor',failed:'Kod üretimi durdu',review:'AI kod incelemesi',review_correction:'AI inceleme düzeltmesi',generation_done:'Kod üretim aşaması sonuçlandı'};
 if(!Object.hasOwn(labels,p.phase))return;
 const box=element('div',undefined,'progressBox');box.append(element('p','AI: '+labels[p.phase],'step current'));
 if(p.planned>0)box.append(element('p',p.completed+' / '+p.planned+' kod adımı statik kontrolden geçti (oynanış değil)'+(String(p.title||'').startsWith('Paket ')?' · Şu ana kadar planlanan adımlar':''),'scope'));
 if(p.title)box.append(element('p',String(p.title).slice(0,100)+(p.attempt?' · Deneme '+p.attempt:''),'step'));
 if(p.updated_at)box.append(element('small','AI son güncelleme: '+new Date(p.updated_at).toLocaleTimeString('tr-TR'),'scope'));
 article.append(box);
}
function gameplayInfo(job){
 if(job.status!=='verified'||job.engine!=='godot'||!job.gameplay_summary_json)return null;
 try{
  const s=JSON.parse(job.gameplay_summary_json);
  if(s?.schema!==1||s.scope!=='bounded_cases_only'||!Number.isInteger(s.run_attempt)||!Array.isArray(s.cases)||s.cases.length>3||s.cases.some(c=>!['passed','failed','unverified'].includes(c.result)||typeof c.name!=='string'))return null;
  const counts=Object.fromEntries(['passed','failed','unverified'].map(x=>[x,s.cases.filter(c=>c.result===x).length]));
  return {s,counts};
 }catch{return null;}
}
function appendGameplay(article,job){
 if(job.status!=='verified'||job.engine!=='godot')return;
 const info=gameplayInfo(job);
 const box=element('div',undefined,'progressBox gameplayBox');
 box.append(element('p','Oyun mekaniği denetimi','step current'));
 if(!info){box.append(element('p','Bu çalışmanın doğrulanmış mekanik raporu henüz alınmadı. Derleme başarısı bütün oyunun çalıştığı anlamına gelmez.','scope'));article.append(box);return;}
 const {s,counts}=info;
 if(!s.cases.length)box.append(element('p','Ölçülebilir senaryo oluşturulamadı veya ücretsiz bütçe yetmedi. Mekanik başarısı doğrulanmadı.','scope'));
 else{
  const badges=element('div',undefined,'gameplayBadges');
  badges.append(element('span',counts.passed+' başarılı','badge verified'),element('span',counts.failed+' başarısız','badge failed'),element('span',counts.unverified+' doğrulanamadı','badge waiting_quota'));box.append(badges);
  const results=element('details',undefined,'gameplayCases');results.append(element('summary','Ölçülen test sonuçları'));
  for(const c of s.cases){
   const row=element('div',undefined,'gameplayRow');
   row.append(element('strong',c.name.slice(0,80)),element('span',({passed:'Başarılı',failed:'Başarısız',partial_blocked:'Kısmi / engellendi',unverified:'Doğrulanamadı'})[c.result],'badge '+({passed:'verified',failed:'failed',unverified:'waiting_quota'})[c.result]));
   if(c.result!=='unverified')row.append(element('small','Önce: '+String(c.before).slice(0,100)+' · Sonra: '+String(c.after).slice(0,100),'scope'));
   results.append(row);
  }
  box.append(results);
 }
 const repairLabels={accepted:'Aynı testler yeniden geçti; düzeltilen aday seçildi.',rejected:'Onarım doğrulanmadı; önceki kaynak ve APK korundu.',not_available:'Onarım için uygun düzeltme veya ücretsiz bütçe bulunamadı.',not_needed:'Ölçülen hatalı senaryo yok; onarım gerekmedi.',not_attempted:'Bu çalışma için otomatik onarım yapılmadı.'};
 if(s.repair&&Object.hasOwn(repairLabels,s.repair.state))box.append(element('p','Onarım: '+repairLabels[s.repair.state],'scope'));
 box.append(element('small','GitHub denemesi '+s.run_attempt+' · Bu, sınırlı oyun testidir; fiziksel cihaz ve tüm oynanış doğrulanmadı.','scope'));article.append(box);
}
function renderCompleted(){
 const box=$('completedRows'),more=$('completedMore');
 const builds=latestJobs.filter(j=>j.status==='verified'&&validRun(j.run_url));
 $('completedCount').textContent=builds.length+' doğrulanmış kaynak';
 more.hidden=builds.length<=1;more.textContent=completedExpanded?'Daha az göster':'Tüm '+builds.length+' derlemeyi göster';
 box.replaceChildren();
 if(!builds.length){box.append(element('p','Son yüklenen görevlerde doğrulanmış bir kaynak bulunamadı.','empty'));return;}
 const grid=element('div',undefined,'buildGrid');
 for(const job of completedExpanded?builds:builds.slice(0,1)){
  const card=element('div',undefined,'buildCard'+(resume?.id===job.id?' selected':''));
  card.append(element('span','Derleme doğrulandı','badge verified'),element('h3',job.project_id||'Kayıtsız oyun derlemesi'),element('p',String(job.idea||'Talimat kaydı yok').slice(0,180),'buildIdea'));
  const engine=job.engine==='godot'?'Godot 4 / Android':String(job.engine);
  card.append(element('small',engine+' · '+(job.created||'Tarih bilinmiyor')+' · Çalışma '+job.run_url.split('/').at(-1),'buildMeta'));
  const measured=gameplayInfo(job);if(measured)card.append(element('small',measured.s.cases.length?'Mekanik: '+measured.counts.passed+' başarılı · '+measured.counts.failed+' başarısız · '+measured.counts.unverified+' belirsiz':'Mekanik senaryosu doğrulanmadı','scope'));
  const foot=element('div',undefined,'buildFoot'),select=button(resume?.id===job.id?'Kaynak seçildi':'Geliştirmeye devam et',()=>setResume(job),'button');
  select.setAttribute('aria-pressed',String(resume?.id===job.id));foot.append(select);
  const links=element('div',undefined,'links'),run=element('a','GitHub çalışması');run.href=job.run_url;run.rel='noopener noreferrer';links.append(run);
  if(validGitHub(job.apk_url)){const apk=element('a','APK');apk.href=job.apk_url;apk.rel='noopener noreferrer';links.append(apk);}
  foot.append(links);card.append(foot);grid.append(card);
 }
 box.append(grid);
}
$('completedMore').onclick=()=>{completedExpanded=!completedExpanded;renderCompleted();};
function archiveStatus(job){return job.status==='waiting_quota'&&job.recovered_by?'continued':job.status;}
function isArchived(job){return ['failed','cancelled','cancel_requested','continued','partial_blocked'].includes(archiveStatus(job));}
function showJobs(){
 renderJobList($('jobs'),latestJobs.filter(job=>!isArchived(job)&&(!$('jobFilter').value||job.status===$('jobFilter').value)));
 renderJobList($('archiveJobs'),archivedJobs.filter(job=>isArchived(job)&&(!$('archiveFilter').value||archiveStatus(job)===$('archiveFilter').value)));
}
const errorKindLabels={gdscript_parse:'GDScript sözdizimi',missing_resource:'Eksik kaynak',build_export:'Derleme / dışa aktarma',signature:'APK imzası',network:'Ağ bağlantısı',quota:'Model kotası',timeout:'Zaman aşımı',scope:'Görev kapsamı',runtime:'Çalışma zamanı',toolchain:'Araç zinciri',unknown:'Belirlenemedi'};
const reportFields=job=>[
 ['Durum',String(job.status||'unknown')],
 ['Durulan aşama',job.stopped_step||(job.status==='verified'&&job.gate_verified?'Yeşil APK kapısı tamamlandı':'Belirlenmedi')+(job.error_kind&&Object.hasOwn(errorKindLabels,job.error_kind)?' ('+errorKindLabels[job.error_kind]+')':'')],
 ['APK SHA-256',/^[a-f0-9]{64}$/.test(job.apk_sha256||'')&&job.status==='verified'?job.apk_sha256:'Doğrulanmış APK hash kaydı yok'],
 ['Tekrarlanan hata',job.repeated_error===1?'Evet':job.repeated_error===0?'Hayır':'Kayıt yok']
];
function appendStandardReport(article,job){
 if(!['verified','failed','partial_blocked','cancelled','waiting_quota'].includes(job.status))return;
 const box=element('div',undefined,'progressBox');
 box.append(element('strong','Görev raporu'));
 for(const [name,value] of reportFields(job))box.append(element('p',name+': '+value,'step'));
 article.append(box);
}
async function copyJobError(job){
 let progress;try{progress=JSON.parse(job.progress_json||'null')}catch{}
 const content=[...reportFields(job).map(([k,v])=>k+': '+v),String(job.detail||''),...(progress?.failed||[]),job.run_url||''].filter(Boolean).join('\\n');
 try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(content);else throw Error('Clipboard unavailable');$('message').textContent='Hata panoya kopyalandı.';}
 catch{const fallback=document.createElement('textarea');fallback.value=content;document.body.append(fallback);fallback.select();try{if(!document.execCommand('copy'))throw Error('copy');$('message').textContent='Hata panoya kopyalandı.';fallback.remove();}catch{$('message').textContent='Hata metni seçildi; kopyalayabilirsin.';}}
}
function renderJobList(box,shown){
 box.replaceChildren();
 for(const job of shown){
  const a=element('article',undefined,['queued','dispatching','dispatched','running','static_pass','cancel_requested'].includes(job.status)?'active':'');
  const heading=element('div',undefined,'jobHeading'),status=element('span',archiveStatus(job)==='continued'?'Devam edilmiş eski kayıt':label(job.status),'badge '+(Object.hasOwn(statusLabels,job.status)?job.status:''));
  heading.append(element('strong',job.engine==='godot'?'Android / Godot 4':String(job.engine)),status);a.append(heading,element('p',String(job.idea||'').slice(0,160)+(String(job.idea||'').length>160?'…':''),'jobIdea'));
  a.append(element('small',job.created+(job.project_id?' · '+job.project_id:'')+(job.parent_job_id?' · Kaynak: '+job.parent_job_id+' ('+job.resume_mode+')':''),'jobMeta'));


  appendGameplay(a,job);
  appendStandardReport(a,job);
  appendAgentProgress(a,job);
  appendProgress(a,job);
  const main=element('div',undefined,'primaryTools'),extra=element('details',undefined,'jobTools'),group=element('div',undefined,'buttonRow');
  extra.open=openTools.has(job.id);extra.ontoggle=()=>{if(extra.open)openTools.add(job.id);else openTools.delete(job.id);};extra.append(element('summary','Ayrıntılar ve görev araçları'));if(job.detail)extra.append(element('p',job.detail,'scope'));if(job.idea)extra.append(element('p',job.idea,'jobIdea'));
  if(job.engine==='godot'&&job.status==='verified'&&job.gate_verified===true&&job.run_url)main.append(button('Özel APK arşivini indir',()=>action(()=>downloadPrivate(job)),'button'));
  if(job.status==='verified'&&job.run_url)main.append(button('Bu kaynaktan geliştir',()=>setResume(job)));
  if(job.status==='waiting_quota'&&job.cancel_requested_at==null){
   a.append(element('p',job.recovered_by?'Bu kayıt artık aktif kota beklemiyor. Devam görevi: '+job.recovered_by:'Saklanan görevlerden devam edilebilir. Uzak kota düşükse ücretsiz CPU modeli denenir. Otomatik yeni görev oluşturulmaz.','scope'));
   if(job.run_url&&!job.recovered_by){const retry=button('Kaldığı görevden devam et (ücretsiz)',()=>action(async()=>{retry.disabled=true;try{if(!quotaRequests.has(job.id))quotaRequests.set(job.id,crypto.randomUUID());const result=await api('/api/jobs/'+job.id+'/resume-quota','POST',{request_id:quotaRequests.get(job.id)});$('message').textContent=result.dispatched?'Saklanan görevler devam ediyor.':'Devam isteği kaydedildi; eşitleme bekliyor.';await refresh();}finally{retry.disabled=false;}}),'button');main.append(retry);}
  }
  let failedGeneration=false;try{const progress=JSON.parse(job.progress_json||'null');failedGeneration=(progress?.steps||[]).some(stage=>stage.name==='generate'&&stage.status==='failure'&&(stage.steps||[]).some(step=>step.name==='Generate scoped patches'&&step.status==='failure'));}catch{}
  if(job.status==='failed'&&failedGeneration&&job.run_url&&!job.recovered_by&&job.cancel_requested_at==null){
   const resumeCode=button('Kalan kod adımlarına devam et',()=>action(async()=>{resumeCode.disabled=true;try{if(!failedCodeRequests.has(job.id))failedCodeRequests.set(job.id,crypto.randomUUID());const result=await api('/api/jobs/'+job.id+'/resume-failed','POST',{request_id:failedCodeRequests.get(job.id)});$('message').textContent=result.dispatched?'Kayıtlı kaynak ve kalan kod adımları işleniyor.':'Devam isteği kaydedildi; eşitleme bekliyor.';await refresh();}finally{resumeCode.disabled=false;}}),'button');main.append(resumeCode);
  }
  if(job.status==='failed'&&!failedGeneration&&job.engine==='godot' &&job.run_url&&!job.recovered_by&&job.cancel_requested_at==null){const repair=button('AI ile derleme hatasını onar',()=>action(async()=>{repair.disabled=true;try{if(!repairRequests.has(job.id))repairRequests.set(job.id,crypto.randomUUID());const result=await api('/api/jobs/'+job.id+'/repair-failed','POST',{request_id:repairRequests.get(job.id)});$('message').textContent=result.dispatched?'Saklanan hata kayıtlarıyla onarım talep edildi.':'Onarım isteği kaydedildi; eşitleme bekliyor.';await refresh();}finally{repair.disabled=false;}}),'button');main.append(repair);}
  if(['failed','cancelled'].includes(job.status)&&!failedGeneration&&job.run_url&&!job.recovered_by&&job.cancel_requested_at==null)main.append(button('Kaynak arşivinden kurtar',()=>action(async()=>{await api('/api/jobs/'+job.id+'/recover','POST');await refresh();})));
  if(job.auto_resume_budget>0&&!job.recovered_by&&job.cancel_requested_at==null&&['queued','dispatching','dispatched','running','static_pass','waiting_quota'].includes(job.status)){
   const autoBox=element('div',undefined,'progressBox');
   const expired=Number(job.auto_resume_until)<=Date.now();
   autoBox.append(element('p',expired?'Otomatik devamın 24 saatlik süresi doldu.':'Otomatik devam açık · '+job.auto_resume_budget+' hak kaldı','step'));
   if(job.auto_resume_detail)autoBox.append(element('p',job.auto_resume_detail,'scope'));
   if(!expired&&job.status==='waiting_quota'&&job.auto_resume_due_at)autoBox.append(element('small','En erken sonraki denetim: '+new Date(job.auto_resume_due_at).toLocaleString('tr-TR')+' (kesin başlama saati değil).','scope'));
   if(!expired)autoBox.append(button('Otomatik devamı kapat',()=>action(async()=>{await api('/api/jobs/'+job.id+'/auto-resume-stop','POST');$('message').textContent='Otomatik devam kapatıldı; mevcut görev iptal edilmedi.';await refresh();})));
   a.append(autoBox);
  }else if(job.status==='waiting_quota'&&job.auto_resume_detail)a.append(element('p',job.auto_resume_detail,'scope'));
  if(job.status==='cancel_requested')a.append(element('p',job.run_url?'İptal isteği kaydedildi. GitHub sonucu doğrulanana kadar arşivde bekler.':'İptal isteği kaydedildi ancak kesin GitHub çalışma kimliği bulunamadı. Yeni iş başlatılmaz; kayıt burada bekler.','scope'));
  if(['queued','dispatching','dispatched','running','static_pass','waiting_quota'].includes(job.status)&&job.cancel_requested_at==null&&!(job.status==='waiting_quota'&&job.recovered_by)){
   const cancel=button('Görevi iptal et',()=>action(async()=>{cancel.disabled=true;try{const result=await api('/api/jobs/'+job.id+'/cancel','POST');$('message').textContent=result.status==='cancelled'?'Görev iptal edildi.':result.status==='cancel_requested'?'İptal talebi kaydedildi; GitHub sonucu bekleniyor.':'Çalışma iptalden önce sonuçlandı.';await refresh();}finally{cancel.disabled=false;}}),'danger');main.append(cancel);
  }
  if(['failed','cancelled','waiting_quota','partial_blocked'].includes(job.status))main.append(button('Hatayı kopyala',()=>copyJobError(job)));if(main.childElementCount)a.append(main);
  const links=element('div',undefined,'links');
  for(const [url,text] of [[job.apk_url,job.apk_url?.endsWith('/game-arm64-release.apk')?'Doğrudan APK (yapılandırılmış imza)':'Doğrudan APK (test imzalı)'],[job.engine==='godot'?null:job.artifact_url,'GitHub kaynak arşivi'],[job.diagnostics_url,'Hata günlükleri'],[job.run_url,'GitHub çalışması']])if(validGitHub(url)){const l=element('a',text);l.href=url;l.rel='noopener noreferrer';links.append(l);}
  if(links.childElementCount)a.append(links);
  group.append(button('GitHub ile eşitle',()=>action(async()=>{await api('/api/jobs/'+job.id+'/sync','POST');await refresh();})),button('Talimatı tekrar kullan',()=>{clearResume();$('idea').value=job.idea;$('engine').value=job.engine;$('idea').focus();}));
  if(!job.run_url)group.append(button('GitHub çalışma kimliğini doğrula',()=>{const run_id=window.prompt('GitHub Actions sayfasındaki sayısal çalışma kimliği');if(!run_id)return;action(async()=>{const result=await api('/api/jobs/'+job.id+'/link','POST',{run_id:run_id.trim()});$('message').textContent=result.found?'Gerçek çalışma doğrulandı.':result.throttled?'Eşitleme aralığı dolunca yeniden deneyin.':'Çalışma eşleşmedi.';await refresh();});}));
  if(job.status==='verified'&&job.engine==='godot'&&job.run_url&&!job.recovered_by){const b=button('AI kullanmadan yeniden paketle',()=>action(async()=>{b.disabled=true;try{if(!rebuildRequests.has(job.id))rebuildRequests.set(job.id,crypto.randomUUID());const r=await api('/api/jobs/'+job.id+'/rebuild-verified','POST',{request_id:rebuildRequests.get(job.id)});$('message').textContent=r.existing?'Yeniden paketleme zaten kaydedildi.':'Aynı doğrulanmış kaynakla yeni test APK isteniyor. AI kotası kullanılmaz.';await refresh();}finally{b.disabled=false;}}));group.append(b);}
  const eventBody=element('pre',eventCache.get(job.id)||'');
  eventBody.hidden=!eventCache.has(job.id);
  group.append(button('Geçmiş ve hata aşamalarını getir',()=>action(async()=>{const data=await api('/api/jobs/'+job.id+'/events');const contents=data.events.map(e=>e.created_at+' · '+label(e.status)+' · '+e.detail).join('\\n')||'Henüz ilerleme kaydı yok.';eventCache.set(job.id,contents);eventBody.textContent=contents;eventBody.hidden=false;extra.open=true;})));
  extra.append(group,eventBody);a.append(extra);box.append(a);
 }
 if(!shown.length)box.append(element('p','Bu durumda görev yok.','empty'));
}
function renderAcceptance(data){
 const body=$('acceptanceBody');body.replaceChildren();
 if(data?.scope!=='isolated_acceptance')return;
 const card=element('article',undefined,data.status==='running'||data.status==='static_pass'?'active':'');
 const heading=element('div',undefined,'jobHeading');heading.append(element('strong',data.title),element('span',label(data.status),'badge '+data.status));card.append(heading);
 card.append(element('p','Kilitli 2D oyun: gerçek oynanış, imzalı ARM64 APK ve D1 SHA-256 kapısı.','scope'));
 card.append(element('p',data.status==='verified'?'Dört yeşil kapı doğrulandı. Fiziksel telefon testi ayrıca yapılmalı.':'Henüz doğrulanmış APK yok.','scope'));
 appendProgress(card,data);
 if(validGitHub(data.run_url)){const l=element('a','GitHub canlı çalışma');l.href=data.run_url;l.rel='noopener noreferrer';card.append(l);}
 if(data.status==='verified'&&validGitHub(data.artifact_url)){const l=element('a','Doğrulanmış APK arşivi');l.href=data.artifact_url;l.rel='noopener noreferrer';const links=element('div',undefined,'links');links.append(l);card.append(links);}
 card.append(element('small','Son kontrol: '+new Date(data.checked_at).toLocaleTimeString('tr-TR'),'scope'));
 body.append(card);$('acceptanceCard').hidden=false;
}
async function refreshAcceptance(force=false){
 if(acceptancePending||(!force&&Date.now()-acceptanceChecked<60000))return;
 const epoch=sessionEpoch;acceptancePending=true;acceptanceChecked=Date.now();
 try{const data=await api('/api/green/latest');if(epoch===sessionEpoch)renderAcceptance(data);}
 catch(e){if(epoch===sessionEpoch&&(!$('acceptanceCard').hidden||remembered||$('token').value)){$('acceptanceCard').hidden=false;const b=$('acceptanceBody');b.replaceChildren(element('p','Son üretim testi durumu şu anda okunamadı. Yenile ile yeniden dene.','scope'));}}
 finally{if(epoch===sessionEpoch)acceptancePending=false;}
}
$('acceptanceRefresh').onclick=()=>refreshAcceptance(true);
async function refresh(){
 const epoch=sessionEpoch;const [j,summary,projectData,readiness,quality]=await Promise.all([api('/api/jobs?view=panel'),api('/api/summary?view=panel'),api('/api/projects'),api('/api/provider-readiness').catch(()=>({available:false})),api('/api/quality-metrics').catch(()=>null)]);if(epoch!==sessionEpoch)return;
 showReadiness(readiness);showMetrics(summary);showQualityMetrics(quality);
 const selected=$('project').value;$('project').replaceChildren(new Option('Yeni oyun',''));for(const p of projectData.projects)$('project').append(new Option(p.id+' · '+p.repository,p.id));$('project').value=selected;
 $('project').onchange=()=>{$('sourceMode').textContent=$('project').value?'Kayıtlı proje':'Yeni oyun / kayıtlı proje';const p=projectData.projects.find(x=>x.id===$('project').value);$('repositoryBase').checked=false;$('projectSourceBox').hidden=!p;if(p&&p.last_verified_engine)$('engine').value=p.last_verified_engine;if(p){$('projectId').value=p.id;$('repository').value=p.repository;$('branch').value=p.branch;$('memory').value=p.memory;}};
 latestJobs=j.jobs.filter(job=>!isArchived(job));archivedJobs=(Array.isArray(j.archive)?j.archive:j.jobs).filter(isArchived);renderCompleted();showJobs();$('lastSync').textContent='Son güncelleme: '+new Date().toLocaleTimeString('tr-TR');void refreshAcceptance();
}
async function action(fn){$('submit').disabled=true;$('refresh').disabled=true;try{await fn();}catch(e){$('message').textContent=e.message;try{await refresh()}catch{}}finally{$('submit').disabled=false;$('refresh').disabled=false;}}
let refreshing=false;
async function poll(){if(refreshing||document.hidden||(!remembered&&!$('token').value)||$('submit').disabled)return;refreshing=true;try{await refresh();}catch(e){$('message').textContent='Canlı takip: '+e.message;}finally{refreshing=false;}}
setInterval(poll,15000);
let syncing=false;
async function liveSync(){if(syncing||document.hidden||(!remembered&&!$('token').value)||$('submit').disabled)return;syncing=true;try{const result=await api('/api/sync','POST');if(result.checked)await refresh();}catch(e){$('message').textContent='GitHub eşitleme: '+e.message;}finally{syncing=false;}}
setInterval(liveSync,60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)liveSync()});
$('saveProject').onclick=()=>action(async()=>{await api('/api/projects','POST',{id:$('projectId').value,repository:$('repository').value,branch:$('branch').value,memory:$('memory').value});await refresh();if(!resume)$('project').value=$('projectId').value;$('message').textContent='Proje notları kaydedildi.'});
$('projectHistory').onclick=()=>action(async()=>{const id=$('projectId').value||$('project').value;if(!id)throw Error('Önce bir proje seç.');const data=await api('/api/projects/'+encodeURIComponent(id)+'/jobs');const box=$('projectHistoryRows');box.replaceChildren();for(const job of data.jobs){const item=document.createElement('p');item.textContent=job.created+' · '+job.status+' · '+job.idea;box.append(item);if(job.status==='verified'&&job.run_url){const b=document.createElement('button');b.className='secondary';b.textContent='Bu kaynaktan geliştir';b.onclick=()=>setResume(job);box.append(b);}}if(!data.jobs.length)box.textContent='Bu projede görev yok.';});
$('jobFilter').onchange=showJobs;$('archiveFilter').onchange=showJobs;$('archiveLink').onclick=()=>{$('archiveDetails').open=true;};
$('refresh').onclick=()=>action(refresh);
$('checkQuota').onclick=()=>action(async()=>{const r=await api('/api/provider-readiness/check','POST');$('message').textContent=r.requested?'Kota denetimi GitHub’da başlatıldı. Son durum geldiğinde burada görünecek.':'Kota denetimi zaten istendi.';});
$('submit').onclick=()=>action(async()=>{let j;const idea=$('idea').value,publish=$('publish').checked,autoResume=$('autoResume').checked;if(resume){if(resume.idea!==null&&(resume.idea!==idea||resume.publish!==publish||resume.autoResume!==autoResume))throw Error('Önce önceki devam isteğini eşitle veya kaynak seçimini kaldır.');resume.idea=idea;resume.publish=publish;resume.autoResume=autoResume;j=await api('/api/jobs/'+resume.id+'/continue','POST',{request_id:resume.request_id,idea,publish_apk:publish,auto_resume:autoResume});clearResume();}else{const body={engine:$('engine').value,idea,...($('project').value?{project_id:$('project').value,use_repository_base:$('repositoryBase').checked}:{}),publish_apk:publish,auto_resume:autoResume};const request_id=await createRequestKey(body);j=await api('/api/jobs','POST',{...body,request_id});clearCreateRequest();}$('message').textContent=j.dispatched?'GitHub çalıştırması talep edildi.':'Görev kaydedildi; GitHub bağlantısı bekleniyor.';$('idea').value='';await refresh();});
restorePanelLogin();
fetch('/health').then(r=>r.json()).then(j=>{$('liveVersion').textContent=typeof j.version==='string'&&/^\\d+(?:\\.\\d+){1,3}(?:[-+][A-Za-z0-9.-]+)?$/.test(j.version)?'Canlı v'+j.version:'Sürüm bilinmiyor';$('health').textContent=j.configured?(j.dispatch&&j.runner?'Görev sistemi hazır':'GitHub / Runner kurulumu bekliyor'):'Kurulum bekliyor';}).catch(()=>{$('health').textContent='Bağlantı yok';$('liveVersion').textContent='Sürüm bilinmiyor';});
</script></body></html>`;
