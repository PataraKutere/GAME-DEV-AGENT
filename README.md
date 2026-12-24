# DemirGame — bulut tabanlı oyun geliştirme ajanı

Güncel marka **DemirGame**. Kullanıcının Türkçe doğal dil talimatından gerçek kaynak, bağımsız doğrulama ve Android APK üretmeyi hedefler. Cloudflare Worker/D1 ve GitHub Actions mevcut altyapıdır. Ücretli hizmet veya otomatik demo üretimi etkinleştirilmez. Teknik uyumluluk için eski GitHub depo yolu, Worker adresleri, Android paket kimliği ve güvenli oturum tanımlayıcıları korunur. Gerçek karmaşık oyun üretiminin bütünleşik başarı kanıtı hâlâ bekleniyor.

## v0.1.0 tarihsel başlangıç notları

Bu sürüm, gerçek AI sağlayıcı adaptörleri, sınırlı plan/bağlam/patch motoru, statik doğrulama ve geri alma döngüsü içerir. Canlı AI yanıtıyla uçtan uca çalıştırma ve gerçek APK henüz doğrulanmamıştır. Her AI görevi için yeni bir oyun şablonu açılır. Mevcut oyunlarda oturumlar arası devam etme henüz yoktur.

## Telefon üzerinden

1. https://game-dev-agent.pages.dev/ adresinde panel anahtarınızla görev kaydedin. Worker alternatif adresi: https://game-dev-agent.28berat28.workers.dev/
2. GitHub'da PataraKutere/GAME-DEV-AGENT özel deposunu oluşturun; bu kaynak arşivini aktarın (zip dosyasını tek dosya olarak değil, içindeki kaynakları yükleyin).
3. GitHub Actions > Settings / Secrets and variables / Actions: kullanacağınız tek ücretsiz sağlayıcıya ait secret ekleyin: GEMINI_API_KEY, OPENROUTER_API_KEY veya NVIDIA_API_KEY. Ollama yerel kullanım içindir. Ücretli faturalandırmayı etkinleştirmeyin. Ücretsiz kullanım uygunluğunu hesabınızda doğrulayın.
4. Actions variables: AI_PROVIDER (gemini/openrouter/nvidia), PLANNER_MODEL, CODER_MODEL (sağlayıcı hesabınızda uygun ücretsiz tam model adları), PANEL_URL (Worker adresi).
5. Panelden GitHub başlatma için yalnızca bu depoda Actions write yetkili fine-grained token oluşturun ve Cloudflare Worker settings > Variables and Secrets altında GITHUB_TOKEN olarak ekleyin. Token'ı kaynak dosyasına veya URL'ye yazmayın.
6. Bağımsız rastgele RUNNER_TOKEN belirleyin. Hem GitHub Actions secret hem de Worker secret olarak kaydedin. Panel anahtarından ayrı tutun.
7. GitHub Actions > Oyun geliştir > Run workflow ile elle başlatabilir veya yeni görevi panelden gönderebilirsiniz. Önceden bağlantısız kuyruklanan görevler otomatik başlamaz; bağlantı kurulunca yeni görev oluşturun.
8. Actions çıktısında üretilen kaynak, rapor ve varsa doğrulanan oyun/APK artifact bulunur. İş akışları ücretsiz kota bitince durabilecek şekilde kendi hesabınızın harcama sınırını sıfırda tutun. Otomatik zamanlanmış çalıştırma yok.

## Mimari

- Planner: en fazla 5 sıralı görev, en fazla 5 izinli dosya/görev.
- Coder: JSON tam eşleşen blok değiştirme; git diff ve git apply --check. Yeni dosyalar için boş old alanı.
- Context: sadece görev dosyaları ve dosya ağacı; 24K karakter bütçesi.
- Self-heal: hata stderr/context ile en fazla 3 deneme; başarısız düzenlemeler Git ile geri alınır. En fazla 25 AI çağrısı.
- Model Router: plan ve kod rolleri için farklı model adları, otomatik ücretli fallback yok. OpenRouter yalnızca :free modeller. Gemini/NVIDIA fiyat durumunu hesap sahibi garanti etmelidir.
- AI içeren işte JS syntax kontrolü çalışır; yeni kod doğrudan çalıştırılmaz. Ayrı secrets olmayan ve yazma yetkisiz CI job'ında tarayıcı smoke testleri veya Godot headless/export yapılması amaçlanır. Oyunların mekanik kabul kriterleri henüz otomatik ölçülmez.
- Her başarılı statik değişiklik geçici oyun Git deposuna commit edilir. Üretilen proje artifact olarak taşınır; uzak oyun repo commit/push henüz yoktur.
- Cloudflare D1 kayıtları, Worker kimlik doğrulaması, Pages sabit Worker proxy, Türkçe mobil panel. Panel ve runner anahtarları ayrı tutulur.

## Test
`python -m unittest discover -s tests -v`
`node --test tests/worker.test.mjs`

Godot şablonu yerel headless Godot 4.8 ile açıldı. Android ARM64 export preset ve CI denemesi vardır, gerçek export için SDK ve matching templates gerekir. Three.js bağımlılıkları ve Playwright CI testi henüz gerçek Actions üzerinde çalıştırılmadı. Geliştirme ortamında Chromium binary mevcut olmadığından tarayıcı smoke çalıştırılamadı.

## Kısıtlar

Bu profesyonel ajan için erken MVP'dir. Uzaktaki GitHub repo ve API secrets kurulmadan otomatik oyun üretimi başlamaz. Kullanıcının PC'si gerekmez. Üretilen oyun çıktısında güvenilirliği artırmak için ayrı izolasyon, runtime hata geri beslemesi, gerçek gameplay testleri, sürüm devamlılığı, otomatik commit/push ve varlık lisans kontrolü ileride eklenmelidir. Kaynak kodu kontrol edilmeden halka açık web'e yayınlama yok. Debug APK üretim için uygun değildir.

## 0.1.7 güvenli bağlantı ve teslimat
- Runner doğrudan Worker veya aynı uygulamanın sabit Pages proxy adresine bağlanır; başka adreslere ya da HTTP yönlendirmelerine kimlik bilgisi göndermez. `Runner bağlantı kontrolü` iş akışı oyun üretmeden yalnızca kimlik doğrulama ve GitHub okuma erişimini sınar.
- Varsayılan mevcut `GITHUB_TOKEN` bağlantısı korunur. GitHub App kullanılacaksa yalnızca GAME-DEV-AGENT deposuna kurulmuş bir özel App oluşturup Actions: write, Contents: read ve Metadata: read izinlerini kullanın. Worker secret olarak `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY` tanımlayın (PKCS#1 veya PKCS#8 PEM). `GITHUB_AUTH_MODE=app` ayarı açıkça etkinleştirildiğinde kısa ömürlü kurulum token'ı kullanılır; eksik yapılandırmada kişisel token'a otomatik dönülmez.
- Sonuç raporu için isteğe bağlı OIDC: Worker ve GitHub Actions değişkenlerinde `RUNNER_OIDC_ENABLED=1` tanımlandıktan sonra yalnızca main dalındaki develop.yml son rapor işi GitHub tarafından imzalı kısa ömürlü token kullanabilir. Worker sabit issuer/audience, imza, repository ID, owner ID, workflow/ref/event/run ID ve eşleşen görev başlığını doğrular. Başka iş akışları yetkili değildir. Gerçek App kurulumu ve OIDC üretim testi yapılmadan eski tokenları kaldırmayın.
- Geri alma: App ve OIDC seçeneklerini kapatınca eski token tabanlı bağlantı kullanılabilir. D1 ilerleme tabloları eklemelidir; eski Worker sürümü bunları kullanmadan çalışır. Yalnızca doğrulanan indirmeler gösterilir; test imzalı APK üretim imzası veya cihazda kurulum garantisi değildir.

- 0.1.7: Worker, mevcut Cloudflare uyumluluk tarihiyle desteklenen manual redirect modunda GitHub yanıtlarını işler; yönlendirmeler izlenmez. APK sertifika doğrulaması yeni ve eski Android build-tools çıktı biçimlerini destekler.

## OIDC canlı bağlantı denetimi
`Runner bağlantı kontrolü` içindeki ayrı `oidc-check` işi, uzun ömürlü RUNNER_TOKEN kullanmadan GitHub imzalı kısa ömürlü kimliği doğrular. Denetim kimliği rapor yazamaz, görev başlatamaz, yalnızca en fazla iki mevcut görevin GitHub durumunu kontrol eder; özel görev içeriği yerine toplam sayıları döndürür. Sonuç raporu için ayrı workflow/audience kuralı geçerlidir.

0.1.8: Worker OIDC doğrulaması ve ayrı gerçek Runner denetimi etkin. Sonuç raporunda kısa ömürlü OIDC varsayılan; yalnız `RUNNER_OIDC_ENABLED=0` Actions değişkeni açıkça seçilirse eski RUNNER_TOKEN kullanılır. İlk çalışıyor raporu hâlâ eski bağlantıya veya durum eşitlemesine dayanır. GitHub App kurulumu ve cihaz testleri ayrı kabul koşullarıdır.

## 0.1.9 doğrulanmış özel APK teslimi
- Doğrulanmış Godot görevinde `GET /api/jobs/<uuid>/artifact-download` yalnız panel kimliği, kesin GitHub görevi eşleşmesi, başarılı üretim/doğrulama ve süresi dolmamış arşiv ile açılır. Worker yönlendirmeyi kendisi işler; GitHub/panel anahtarları veya imzalı depolama URL'si tarayıcıya gönderilmez.
- Android Agent APK'yı özel önbelleğe akışla alır, ZIP üye adlarını ve boyutlarını sınırlar, APK SHA-256 ve sertifikasını kontrol eder, önceki kurulu paket ile karşılaştırır ve yükleme için açık kullanıcı onayı bekler. Doğrudan herkese açık yayın zorunlu değildir. Geçici imza üretim imzası değildir.
- CI, önceki doğrulanmış ve AI kullanılmadan kurtarılan gerçek APK arşivini ayrı kısa ömürlü OIDC kimliğiyle Worker üzerinden indirerek bütünlüğünü sınar. Bu kimlik oyun üretemez ve görev kaydı değiştiremez.
- Yeni bağımsız Android oyunlarına benzersiz paket kimliği verilir; doğrulanmış kaynaktan yeni sürüm oluştururken mevcut paket korunur ve sürüm kodu artırılır. Eski debug anahtarlar yeni sürümün güncelleme uyumluluğunu garanti etmez. Kalıcı yayın imzası için kullanıcıya ait mevcut/pinlenmiş anahtarın yapılandırılması gerekir.

## Tek seferlik gerçek uçtan uca doğrulama
- Ayrı `e2e-recovered.yml` kabul işi, yalnız kısa ömürlü özel OIDC kimliği ve `RUNNER_E2E_ENABLED=1` sunucu ayarı ile sabit tanı kaydını başlatabilir.
- Kaynak, önceki başarılı 51523132293 çalışmasının onarılmış oyunudur. Mod `rebuild`: AI oluşturma/onarım çağrısı, yeni demo, herkese açık APK yayını ve oyun deposuna push yoktur.
- Tanı kaydı gündelik görev listesi, proje geçmişi ve bildirimlerden ayrıdır; aynı kayıt ikinci kez gönderilmez. Gerçek workflow, callback ve D1 durumu, ardından özel arşiv SHA256 doğrulaması ölçülür. Kabul bitince ayar kapatılır. Fiziksel Android kurulumu bunun dışında ayrı bir testtir.

**Kabul sonucu:** 51541173292 gerçek geliştirme iş akışı ve 51541026715 kabul iş akışı başarılı tamamlandı. Tanı kaydı D1 üzerinde dispatched → static_pass → verified olarak ilerledi, gerçek OIDC callback doğrulandı ve 27.538.472 bayt APK özel arşivden SHA256 ile doğrulandı. AI üretim, repo push ve herkese açık APK yayını atlandı. Kabul sonrası e2e workflow yalnız elle çalıştırılabilir ve Worker denetim kapısı kapalıdır.

## Tek seferlik gerçek AI devam kabulü
Önceki gerçek, AI kullanılmadan doğrulanmış 51541173292 işinden devam eden bu test yalnız ayrı kısa ömürlü OIDC kimliği, sabit tanı görevi ve `RUNNER_AI_E2E_ENABLED=1` ayarı ile başlatılır. Kullanıcı arşivi veya hedefi değiştirilemez. Yeni oyun oluşturulmaz; yalnız mevcut Crystal Run'ın görev göstergesi ve bitiş durumu geliştirilir. Ücretli model, yayın, repo push ve otomatik tekrar yoktur; ücretsiz model kullanılamazsa işlem durur. Gerçek Godot kabul koşulları ve paket kimliği doğrulanmadan sonuç başarılı sayılmaz. Kabul işi bitince sunucu kapısı kapatılır.

**İlk gerçek AI kabul denemesi (51542761190):** önceki doğrulanmış oyun kaynağı geri alındı ve işlem başlatıldı; ücretsiz model kotası doğrulanamadığı için AI çağrısından önce güvenli biçimde durdu. Sonuç başarısız olarak OIDC ile raporlandı. Kota denetimi artık bilinen sayaç, eksik sayaç, HTTP ve ağ hatalarını ayırır; OpenRouter isteklerinde azami giriş/çıkış/istek ücreti 0 ve başka sağlayıcıya yönlendirme yoktur. Otomatik kabul tetikleyicisi kaldırıldı.

## Ücretsiz kota bekleme ve bağlantı özeti
Kota nedeniyle yarıda kalan işler `waiting_quota` durumunda korunur; yeniden çalıştırma kendiliğinden yapılmaz. Kullanıcı devam seçeneğini verdiğinde mevcut arşiv ve görevin kaydedilmiş bağlamı kullanılır. Kota denetimi yeni model çağrısı yapmadan, ayrı OIDC kimliği üzerinden yalnız ücretsiz istek durumunu ve (varsa) Gemini/NVIDIA yapılandırma uygunluğunu özel Agent paneline kaydeder. Kimlik doğrulama anahtarları bu özetin parçası değildir; yapılandırma tek başına diğer sağlayıcıların faturalandırılmadığına kanıt sayılmaz.

### Free CPU inference fallback

The ordinary API provider remains preferred. For a standard GitHub runner, the
runner prepares the Apache-2.0
[Qwen2.5-Coder-1.5B-Instruct GGUF](https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF)
with pinned SHA256, CPU-only llama.cpp Python runtime, a bounded context, call
and time budgets, and no AI API key. No model request is sent to a hosted
inference service. The workflow does not prepare it for pure APK rebuilds,
diagnostic AI tests or automatic demo generation. Code patches still pass the
same scope and verification gates. The independent local CPU acceptance workflow
passed real planning and an exact scoped source edit in Actions run 51547360710. For actual work, the free quota is checked first and the CPU model is prepared if the balance is below four requests or cannot be verified; opt out with `LOCAL_CPU_AI=0`. No hosted pay-per-token fallback is introduced.
Small local models cannot promise equivalent quality to larger hosted models.

### Real existing-game acceptance
Actions run 51554869404 restored the exact model-generated Crystal Run source
from a failed build (51553568130), used the verified compiler-diagnostic
conditional-expression conversion, passed independent gameplay acceptance and
produced Android ARM64 build code 2. The 7B Qwen2.5-Coder CPU variant is now the
default low-quota preparation on public standard runners; override with
LOCAL_CPU_MODEL_VARIANT=1.5b for small tasks, or LOCAL_CPU_AI=0 to disable.
No automatic demo generation or paid inference was enabled. The prior APK
manifest repair was installed/launched in API 36 emulator run 51554353715;
physical device testing still remains.

## 0.3.0: agent core quality and recovery

- Godot planner and coder see existing resource paths, real scene layout (read-only)
  and mandatory dependency diagnostics. New text scenes and resources are permitted
  only within the existing `src/` edit boundary.
- Missing literal preloads/external scene resources are rejected before build.
  Existing gaps may only shrink; the final static gate cannot pass with gaps.
- Larger explicit missions can plan up to six bounded ordered tasks; tiny edits
  retain the smaller budget. Checkpoints are atomic and preserve task history,
  split depth and pending work. Free CPU work-budget exhaustion defers rather
  than discarding completed work or claiming success.
- The build repair prompt is based on the actual compiler output, not a sample
  game. Router size/truncation failures reach the task splitter rather than being
  misreported as remote quota exhaustion.
- The panel labels successful build verification separately from complete
  gameplay acceptance and physical-phone performance.

These are infrastructure tests; no additional game generation or paid inference
is started automatically.

## 0.3.1: independent runtime evidence
The Godot runner now executes a tool-owned launch probe after import/smoke:
the main scene must stay active for 12 frames, and actual node inventory,
mesh instances, cameras, controls, collision objects and input actions are
recorded. Missing, duplicate, inconsistent or engine-error observations fail.
The APK provenance cryptographically binds the report; the report must not
claim full gameplay or physical-phone verification. Older artifacts remain
readable. A separate fixture CI runs the existing template only (no generated
game or APK).
Planner and coder receive bounded read-only symbol declarations from related
source files; the actual original mission is preserved for compiler repair.

## 0.3.2: read-only AI critic
Actual new/continued generation tasks run one independent advisory reviewer
prompt on the existing free planner model after scoped code edits. It sees
the concrete source, original mission, completed task scope, scene information
and declarations. It cannot alter files, approve releases, claim runtime
verification or spend extra retries if free budget is unavailable. The report
is bound to the generation candidate tree and packaged with verification
provenance; any later compiler repair may alter the final source, so it is
not considered final gameplay acceptance. No automatic demo job was added.

## 0.3.3: explicit AI build repair
A failed Godot build may be repaired through the authenticated, idempotent
repair action only when the original workflow identity, generation success,
actual verification failure and source/repair/diagnostics artifacts are
verified. The original instruction and game identity are retained. A genuine
Godot source diagnostic is required; infrastructure/network failures do not
trigger arbitrary game-code changes. No automatic new game, public release,
or unrelated retry is created.

## 0.3.4: bounded review-driven repair and quota efficiency
After a valid advisory review, the agent may attempt one correction of a
concrete high-priority finding limited to an existing reviewed file. It checks
candidate identity and a clean workspace, exact visible blocks and static
verification. Failure or unavailable compute leaves the source unchanged;
success records a source-tree change and model receipts, not a claim that the
finding or gameplay was independently verified. The real 7B reviewer fixture
also checks the exact AI repair outcome. The free OpenRouter quota snapshot
is bounded to 45 seconds and decremented for each attempted request; a real
429 switches to the other configured free option instead of repeated calls.
No paid fallback or automatic game generation is enabled.

## 0.3.5: verified project continuity
Selecting a registered project now defaults to its most recent exact verified
artifact instead of silently reopening the original repository branch. The
agent checks the project repository/branch lineage, engine, canonical run,
verified jobs and expiration. The original instruction, bounded project notes
and previous verified build context are persisted in the dispatched mission.
If a previous build is unavailable or belongs to another source, the user can
explicitly select the repository baseline. A running task on that project
prevents an accidental second continuation from a stale source. New-task UUIDs
are retained across ambiguous dispatch retries to avoid duplicate work. No
previous failed production game is restarted automatically.

## 0.3.6: isolated Godot verification and native APK smoke
Production Godot verification prepares official engine archives before
execution, then runs the candidate under UID/GID 65534 with no new privileges,
a separate PID and network namespace, and an allowlisted clean environment.
The API credentials used by the model repair step are not inherited by the
generated-code process. Isolation is mandatory for production; if unavailable,
the build stops instead of falling back. After execution, the trusted wrapper
checks that all original source/config/asset bytes stay unchanged, validates
the expected output hashes and copies only the known APK/evidence artifacts.
This is defense in depth, not a claim of complete OS/container security.
The fixed existing Android Agent 0.1.7 test APK also has a real API 36
emulator launch/version-header test without entering credentials or creating
a game. Physical installation and signer compatibility remain separate.

## 0.3.7: real live AI task progress
Generation emits a bounded sequence of authenticated, private progress
observations (planning, scoped code attempts, completed commits, splits,
review and generation result). It reports actual completed task counts,
not a percentage or elapsed-time estimate. The Worker binds the first
observation to the canonical GitHub run and rejects stale/terminal updates.
The separate D1 field preserves the GitHub workflow-stage snapshot;
callback unavailability cools down without aborting generation. No user
game or diagnostic task is automatically started.

## 0.3.8: ordered mission batches and quota-safe continuation
Explicit missions with seven or more feature lines are planned in ordered
batches of four lines (up to 32 lines), keeping the entire original mission
and all remaining requirements intact. Each later batch plans against the
actual source after earlier commits. The checkpoint persists the batch
cursor, pending tasks, completed commit receipts and the original mission.
If free inference stops while planning a later batch, a continuation plans
only that batch; if it stops while coding, the pending task resumes without
replanning. Short missions retain their existing path and budgets. Batches
represent planned work, not proof of full feature coverage or gameplay.
The runner also checks the authenticated live progress route via both
allowlisted origins using an invalid empty body (does not create or update
a job). No automatic generation was enabled.

Godot runtime evidence now separately observes an idle interval and an
18-physics-frame movement-input interval using a tool-owned action.
It records measured positional changes (including newly moving nodes),
or an explicit unavailable observation. This is not proof of game-specific
mechanics, touch compatibility or causal movement for arbitrary games.
The trusted existing engine template is the positive fixture; the same
fixture with keyboard translation removed is the negative control.
Old launch-only receipts remain valid.

## 0.3.9: bounded data-only gameplay acceptance
After generation/review, at most one additional free planner call proposes
up to three source-linked scalar transition checks (score, health, completion,
win/loss). No generated test scripts, direct state modification, or arbitrary
method calls are accepted. The trusted Godot runner reloads the main scene,
sends real InputMap actions or waits for bounded frames, then observes actual
before/after scalar values. Python independently computes passed, failed and
unverified results. The proposal is hashed against source (excluding derived
Android packaging identity) and stale proposals are discarded. Quota, missing
node/action, changed scene and incomplete engine log are explicitly unverified.
An otherwise valid APK is not rejected solely because an advisory proposed
check is unsuitable. Its evidence is separately hash-bound in build provenance
and does not certify full gameplay, physical installation or FPS.
The existing template is tested with a disposable one-crystal/short-timer
fixture: score and victory pass when movement works, fail when movement is
disabled; timeout remains observable in both. No user game or demo generation
is launched by this test.

## 0.4.0: regressive gameplay repair
If a completed isolated Godot build has a measured failed expectation, the
agent makes at most one additional free coder request for an exact scoped
change to existing visible GDScript. The original candidate and APK are kept.
Only the trusted harness rebinds the **same** test cases to the candidate;
the candidate is rebuilt in isolation and selected only if all previously
observed checks now pass, initial observed state is unchanged and no new
failed observation appears. A failed build, invalid response, quota exhaustion
or regression preserves the original source and APK with an honest receipt.
Rebuild-only jobs and the old one-shot diagnostic do not invoke the coder.
The automated fixture uses a deterministic stand-in for the coder response,
but both the positive fix and rejected timer regression run in actual Godot.
This is not evidence of a successful new user-game AI correction or full
gameplay acceptance.

Task cancellation has an authenticated, idempotent panel action. A durable
intent blocks dispatch, deferred recovery and late progress before GitHub
cancellation is reconciled against the precise run. Pending intent and actual
confirmed cancellation are distinct states; completed work is not falsely
reported as cancelled. The runner also checks the exact intent before model
calls, build attempts and external publication; unknown intent fails closed.
Migration 0011 adds only three nullable columns to existing job data.

## 0.4.1: verified gameplay results in the task panel
After source/APK provenance validation, the verify job derives a small
display-only summary from the exact selected evidence. The final signed
GitHub OIDC callback binds this to the canonical job, run and run attempt,
and the Worker also verifies actual successful generation/verification and
the evidence-summary step. A repeated or stale attempt cannot replace an
existing same-attempt report; cancelled jobs cannot receive late evidence.
The panel shows actual passed, failed and unverified cases with observed
before/after values and repair outcome, and clearly labels an absent report.
Existing task rows are unchanged by additive migration 0012. This report is
not a full game acceptance or physical Android performance assessment.

## 0.4.2: opt-in bounded automatic quota continuation
New tasks started with the visible automatic-continuation option get up to
two automatic continuations within a fixed 24-hour window. Existing jobs
remain unenrolled. A real per-run local CPU budget exhaustion (typed in the
signed final callback) can retry on a fresh runner after 15 minutes; remote
quota waits for a recent positive free quota counter measured after deferral.
Only eligible opted-in waiting tasks trigger a read-only quota probe (at
most once per two hours for automatic checks). There is no paid fallback.
A cron lease plus atomic recovered-by claim prevent duplicate dispatch. The
same exact source checkpoint and original context are required, the retry
budget and expiry are inherited by the child, and automatic continuation
waits if a user task is queued/running or Actions state cannot be verified.
A missing source blocks automatic retry rather than creating a new game.
Cancellation and the separate stop-auto-resume button prevent future
automatic starts; existing active work is not cancelled by the latter.
Continuation uses private verified output, not an automatic public release.
Migration 0013 defaults all existing tasks to zero automatic retries.

## 0.4.3: recover a failed scoped generation from the exact pending task
Single-file tasks now accept path-free exact edit blocks; trusted code binds
them to the sole planned file. Explicit wrong paths are still rejected, and
scope-error retries no longer show unrelated neighbouring declarations.
The bounded split planner gets one corrective retry with the exact reason
it was rejected. Existing scope, resource and Git checkpoint protections stay.
A separate explicit failed-generation recovery action checks the exact failed
GitHub generation step, excludes quota/cancellation/build failures, downloads
only the retained original source, verifies the failed task and pending mission
plus exact Git tree before any model call, then continues remaining tasks.
No new game or automatic restart of a failed user task is authorized.

## 0.4.4: separate failed/cancelled jobs and resolve planned prerequisites
The main task list displays non-archived jobs only. A separate collapsed
archive retains failed and cancelled records, diagnostics and eligible explicit
recovery controls. Confirmed cancellations move automatically on refresh;
unconfirmed cancellation stays active. Panel reads have independent 50-record
windows, so a large failure history cannot hide older active tasks. Legacy
clients retain their existing response shape. No job is deleted.

When Godot static verification detects a newly introduced missing mandatory
resource, the controller can move the unique already-planned, narrowly scoped
prerequisite before the dependent task (within the current batch only). The
rejected candidate is rolled back before reordering. No new scope is granted,
no task is dropped, and repeated or excessive moves are blocked by a persisted
budget. Exact task order and the original mission survive a quota interruption.

## 0.4.5: compact code edits after truncated inference
Existing single-file Godot tasks can retry with numbered, bounded source
ranges after truncated inference. Explicit failed-generation recovery starts
with this compact form for its first compatible pending task. The model
returns only new code and visible range numbers; trusted code resolves the
exact old text and file, rejects overlaps, unseen lines, oversized results
and scope changes, and retains normal patch/resource/build gates. A compact one-line substitution preserves its observed original indentation (a missing leading tab is restored); structural changes require a multi-line range. Local CPU
uses a constrained JSON object. Actual cumulative local compute exhaustion
takes precedence over an earlier truncated remote response, preserving the
exact checkpoint rather than treating it as a generic generation failure.

## 0.4.6: archive pending cancellations
Jobs with recorded cancellation intent also leave the main work list and
remain labelled as pending in the archive until a matching GitHub run has a
verified terminal result. Unlinked old cancellations are checked at most
hourly by the background sync rather than competing with new active tasks;
manual sync stays available. No cancellation is inferred from a missing run
or an unverified title, and no user record is deleted or falsely completed.

## 0.4.7: real export responsibilities
The code planner is instructed to produce implementation tasks, not pretend
that writing code builds an APK or proves physical-device FPS. An exact
legacy APK-packaging-only task is retained in the report as
`pipeline_pending` and handed to the existing isolated build/export stage.
It consumes no AI request and is not counted as a passed code task. Mixed
implementation requirements are never dropped. Packaging-only plans do not
pass generation without actual source work.
