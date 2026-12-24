# DemirGame — Bağımsız oyun üretim yol haritası (Pro)
Hedef: Telefon üzerinden yalnızca DemirGame'e oyun talimatı vererek kendi kendine planlayan, kodlayan, doğrulayan, gerekirse güvenle onaran ve imzalı oynanabilir Android APK teslim eden ajan. Dot, ChatGPT, Claude veya başka sohbetin elle müdahalesi çalışma şartı değildir. Mevcut ücretsiz altyapı, güvenlik, hesap verileri, 2D/3D şablonlar, D1 kayıtları, kalıcı imza ve Yeşil APK Kapısı korunur. Ücretli altyapı veya otomatik demo yoktur.

| Aşama | Geliştirme | Kabul kanıtı |
|---|---|---|
| 1 | Güvenli giriş ve oturum | Yeniden açılışta güvenli oturum, çıkışta anahtar temizliği |
| 2 | Bağımsız görev kuyruğu | Uygulama kapalıyken ilerleme, kesin iptal ve kaynak kimliği |
| 3 | Hata hafızası ve kurtarma | Aynı hata için kapsam/revizyon kontrolü; en fazla üç onarım; kesin checkpoint ve otomatik devam |
| 4 | Ücretsiz model yönlendirme | Kota yoksa ücretsiz alternatif veya güvenli bekleme; ücret yok |
| 5 | Talimattan doğrulanabilir plan | Gereksinimler, kapsama ayrılmış görevler ve kaynak dosyası ilişkisi |
| 6 | Özgün Godot kodu | Boş 3D başlangıçtan gerçek model kodu ve bağımsız çalışma testi |
| 7 | Oyun dünyası ve sistemleri | İstenen türde harita, fizik, girdi, durum, karakter/araç etkileşimleri |
| 8 | Görsel kalite | Lisanslı varlık, tutarlı HUD, kamera, animasyon ve mobil kontroller |
| 9 | Oynanış kabulü | Gerçek kullanıcı girişleriyle hedef, kayıp/kazanma ve istenen mekanikler |
| 10 | Derleyici/çalışma onarımı | İzole ortamda gerçek hata üzerinden en fazla üç deneme, son geçerli kaynak korunur |
| 11 | Performans | Ölçülmüş FPS, RAM, tekrarlanabilir cihaz profili; fiziksel cihaz sonucu ayrı |
| 12 | Yeşil APK Kapısı | Godot, sahne, input, Android ARM64 imza/uyum ve D1 SHA-256 |
| 13 | APK teslimi | Yalnız doğrulanmış dosya; gerçek indirme ve kurulum |
| 14 | Android bildirimleri | Telefon ve arka plan teslimi ayrı doğrulanır |
| 15 | Kalıcı proje hafızası | Tamamlanan kaynaktan devam, görevler arası bağımsızlık, geçmiş/geri alma |
| 16 | Bağımsız uçtan uca kabul | Yalnız DemirGame talimatıyla özgün oyun, otomatik kurtarma, APK ve gerçek cihaz oynanışı |

Her aşama yalnız kabul kanıtı bulunursa tamamlanmış sayılır. Derleyici geçmesi oynanış kalitesi değildir; test fixtürü kullanıcı oyunu değildir. Doğrulanmamış veya kota nedeniyle bekleyen işler açıkça raporlanır. Kaynak veya D1 kayıtları silinmez. Öncelik 5–10: özgün üretim, gerçek mekanik ve güvenilir kurtarma.
