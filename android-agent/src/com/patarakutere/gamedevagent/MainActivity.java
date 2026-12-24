package com.patarakutere.gamedevagent;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.text.InputType;
import android.view.ViewGroup;
import android.view.View;
import android.view.Gravity;
import android.graphics.Typeface;
import android.content.res.ColorStateList;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.webkit.*;
import android.widget.*;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
 private WebView web;
 private TextView status,versions;
 private LinearLayout signedOut;
 private Button resultsButton,settingsButton,loginButton;
 private String apkVersion="bilinmiyor",agentVersion="kontrol ediliyor";
 private static final int SURFACE=0xff111a28, BASE_COLOR=0xff0c111b, TEXT=0xffe8edf8, MUTED=0xffbccbde, ACCENT=0xff83dfc5;
 private final ExecutorService healthNetwork=Executors.newSingleThreadExecutor();
 private String session;
 private boolean pageLoaded;
 private boolean logoutNavigation;
 private volatile int generation;
 private final ExecutorService network = Executors.newSingleThreadExecutor();
 private volatile boolean destroyed;
 private ApkDelivery.Result pendingApk;
 private boolean downloadBusy;
 private volatile int downloadGeneration;
 private boolean authenticating,notificationEnabling,resumeReady,showResultsOnLogin;
 private int notificationGeneration;
 private int permissionGeneration=-1;
 static final String ACTION_RESULTS="com.patarakutere.gamedevagent.RESULTS";
 private static final int NOTIFICATION_REQUEST = 53;
 @Override public void onCreate(Bundle state){
  super.onCreate(state);
  try{String v=getPackageManager().getPackageInfo(getPackageName(),0).versionName;if(v!=null&&!v.isEmpty())apkVersion=v;}catch(PackageManager.NameNotFoundException ignored){}
  LinearLayout frame=new LinearLayout(this);frame.setOrientation(LinearLayout.VERTICAL);frame.setBackgroundColor(BASE_COLOR);
  getWindow().setStatusBarColor(SURFACE);getWindow().setNavigationBarColor(BASE_COLOR);
  LinearLayout header=new LinearLayout(this);header.setOrientation(LinearLayout.VERTICAL);header.setPadding(dp(14),dp(6),dp(10),dp(8));header.setBackgroundColor(SURFACE);
  LinearLayout bar=new LinearLayout(this);bar.setGravity(Gravity.CENTER_VERTICAL);
  TextView title=new TextView(this);title.setText("DemirGame");title.setTextColor(TEXT);title.setTextSize(19);title.setTypeface(Typeface.DEFAULT,Typeface.BOLD);
  bar.addView(title,new LinearLayout.LayoutParams(0,ViewGroup.LayoutParams.WRAP_CONTENT,1));
  resultsButton=toolButton("APK'lar",true);resultsButton.setContentDescription("Doğrulanmış APK sonuçları");resultsButton.setOnClickListener(v->{if(pendingApk!=null&&pendingApk.file.isFile())offerInstall(pendingApk);else showResults();});
  settingsButton=toolButton("⋮",false);settingsButton.setContentDescription("Uygulama ayarları ve çıkış");settingsButton.setOnClickListener(v->showSettings());settingsButton.setTextSize(24);settingsButton.setMinWidth(dp(48));
  bar.addView(resultsButton,new LinearLayout.LayoutParams(-2,dp(48)));LinearLayout.LayoutParams settingsLayout=new LinearLayout.LayoutParams(-2,dp(48));settingsLayout.setMarginStart(dp(6));bar.addView(settingsButton,settingsLayout);
  header.addView(bar);
  versions=new TextView(this);versions.setTextSize(12);versions.setTextColor(MUTED);header.addView(versions);renderVersions();
  status=new TextView(this);status.setTextSize(13);status.setTextColor(ACCENT);status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
  LinearLayout.LayoutParams stateLayout=new LinearLayout.LayoutParams(-1,-2);stateLayout.topMargin=dp(4);header.addView(status,stateLayout);
  frame.addView(header);
  android.widget.FrameLayout content=new android.widget.FrameLayout(this);frame.addView(content,new LinearLayout.LayoutParams(-1,0,1));
  web=new WebView(this);web.setBackgroundColor(BASE_COLOR);content.addView(web,new android.widget.FrameLayout.LayoutParams(-1,-1));
  signedOut=new LinearLayout(this);signedOut.setOrientation(LinearLayout.VERTICAL);signedOut.setGravity(Gravity.CENTER_VERTICAL);signedOut.setPadding(dp(24),dp(16),dp(24),dp(16));signedOut.setBackgroundColor(BASE_COLOR);
  TextView heading=new TextView(this);heading.setText("Geliştirme alanın");heading.setTextSize(26);heading.setTextColor(TEXT);heading.setTypeface(Typeface.DEFAULT,Typeface.BOLD);signedOut.addView(heading);
  TextView hint=new TextView(this);hint.setText("Görevlerini, projelerini ve doğrulanmış APK'larını görmek için güvenli giriş yap.");hint.setTextColor(MUTED);hint.setTextSize(15);hint.setPadding(0,dp(10),0,dp(18));signedOut.addView(hint);
  loginButton=toolButton("Güvenli giriş",true);loginButton.setOnClickListener(v->login());signedOut.addView(loginButton,new LinearLayout.LayoutParams(-1,-2));
  content.addView(signedOut,new android.widget.FrameLayout.LayoutParams(-1,-1));
  setContentView(frame);setStatus("Giriş bekleniyor");refreshAgentVersion();
  // Explicit edge-to-edge insets for Android 15/16, including gesture navigation, cutouts and IME.
  if(Build.VERSION.SDK_INT>=30){frame.setOnApplyWindowInsetsListener((view,insets)->{android.graphics.Insets bars=insets.getInsets(android.view.WindowInsets.Type.systemBars()|android.view.WindowInsets.Type.displayCutout()|android.view.WindowInsets.Type.ime());view.setPadding(bars.left,bars.top,bars.right,bars.bottom);return insets;});frame.requestApplyInsets();}
  else {frame.setFitsSystemWindows(true);}
  WebSettings settings=web.getSettings();
  settings.setJavaScriptEnabled(true);
  settings.setSaveFormData(false);
  if(Build.VERSION.SDK_INT>=26)web.setImportantForAutofill(android.view.View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
  settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);
  settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
    Uri u=request.getUrl();
    if(AgentSession.isPanel(u)) return false;
    if(request.isForMainFrame() && NativePolicy.isAllowedExternal(u.toString())){
     try{startActivity(new Intent(Intent.ACTION_VIEW,u));}catch(android.content.ActivityNotFoundException ignored){}
    }
    return true;
   }
   @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap favicon){pageLoaded=false;}
   @Override public void onPageFinished(WebView view,String url){pageLoaded=AgentSession.isPanel(Uri.parse(url));if(logoutNavigation){web.clearHistory();logoutNavigation=false;}fillPanel();}
  });
  web.loadUrl(AgentSession.BASE+"/");
  showResultsOnLogin=ACTION_RESULTS.equals(getIntent().getAction());
  resumeReady=true;
  restoreLogin();
 }
 private int dp(int v){return Math.round(v*getResources().getDisplayMetrics().density);}
 private Button toolButton(String label,boolean primary){
  Button b=new Button(this);b.setText(label);b.setAllCaps(false);b.setTextSize(14);b.setTypeface(Typeface.DEFAULT,Typeface.BOLD);b.setMinHeight(dp(48));b.setMinimumHeight(dp(48));b.setMinWidth(dp(48));b.setMinimumWidth(dp(48));b.setPadding(dp(10),0,dp(10),0);
  int fill=primary?ACCENT:0xff26364a,ink=primary?0xff072622:TEXT;b.setTextColor(ink);GradientDrawable bg=new GradientDrawable();bg.setColor(fill);bg.setCornerRadius(dp(10));b.setBackground(new RippleDrawable(ColorStateList.valueOf(primary?0x40000000:0x40ffffff),bg,null));return b;
 }
 private void renderVersions(){versions.setText("APK "+apkVersion+"  ·  Ajan "+agentVersion);}
 private void refreshAgentVersion(){
  agentVersion="kontrol ediliyor";renderVersions();
  healthNetwork.execute(()->{String label;try{label=AgentSession.healthVersion();}catch(Exception e){label="doğrulanamadı";}final String actual=label;runOnUiThread(()->{if(!destroyed){agentVersion=actual;renderVersions();}});});
 }
 private void setStatus(String message){status.setText(message);updateShell();}
 private void updateShell(){
  if(loginButton==null)return;boolean signedIn=session!=null&&!authenticating;
  web.setVisibility(signedIn?View.VISIBLE:View.GONE);signedOut.setVisibility(signedIn?View.GONE:View.VISIBLE);
  resultsButton.setVisibility(signedIn?View.VISIBLE:View.GONE);settingsButton.setVisibility(signedIn?View.VISIBLE:View.GONE);
  loginButton.setEnabled(!authenticating);loginButton.setText(authenticating?"Giriş doğrulanıyor…":"Güvenli giriş");
  if(signedIn&&pendingApk!=null&&pendingApk.file.isFile())resultsButton.setText("Kurulum");else resultsButton.setText("APK'lar");
 }
 private void showSettings(){
  if(session==null)return;android.app.NotificationManager nm=getSystemService(android.app.NotificationManager.class);
  boolean wanted=AgentSession.preferences(this).getBoolean("notify",false);
  String label=notificationEnabling?"Bildirim açma işlemini iptal et":wanted?"Bildirimleri kapat":"Bildirimleri aç";
  if(wanted&&!AgentSession.notificationDeliveryEnabled(this,nm))label="Bildirim isteği açık (Android izni kapalı) · Kapat";
  PopupMenu menu=new PopupMenu(this,settingsButton);menu.getMenu().add(0,1,0,label);menu.getMenu().add(0,2,1,"Android bildirim ayarları");menu.getMenu().add(0,3,2,"Ajan sürümünü doğrula");menu.getMenu().add(0,4,3,"Oturumu kapat");
  menu.setOnMenuItemClickListener(item->{switch(item.getItemId()){case 1:toggleNotifications();return true;case 2:try{startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,getPackageName()));}catch(Exception e){startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName())));}return true;case 3:refreshAgentVersion();return true;case 4:logout();return true;default:return false;}});menu.show();
 }
 @Override protected void onResume(){super.onResume();if(resumeReady&&session==null&&!authenticating)restoreLogin();}
 @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);if(ACTION_RESULTS.equals(intent.getAction())){if(session!=null)showResults();else showResultsOnLogin=true;}}
 private void restoreLogin(){
  try{String saved=AgentSession.load(this);if(saved!=null)authenticate(saved,true,true);}catch(Exception e){AgentSession.clear(this);setStatus("Güvenli giriş geri yüklenemedi. Yeniden giriş yapın.");}
 }
 private void login(){
  EditText input=new EditText(this);input.setSingleLine(true);input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);if(Build.VERSION.SDK_INT>=26)input.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
  CheckBox remember=new CheckBox(this);remember.setText("Bu cihazda güvenli sakla (otomatik giriş)");
  LinearLayout box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);box.setPadding(24,8,24,8);box.addView(input);box.addView(remember);
  AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Panel erişim anahtarı").setView(box).setNegativeButton("İptal",null).setPositiveButton("Giriş",(d,w)->{
   String token=input.getText().toString();input.setText("");if(token.isEmpty()||token.length()>4096||token.contains("\r")||token.contains("\n")){setStatus("Geçerli bir anahtar girin.");return;}authenticate(token,remember.isChecked(),false);
  }).create();dialog.show();if(dialog.getWindow()!=null)dialog.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
 }
 private void authenticate(String token,boolean remember,boolean restoring){
  notificationGeneration++;notificationEnabling=false;cancelDownload();int attempt=++generation;authenticating=true;setStatus("Giriş doğrulanıyor…");
  network.execute(()->{
   try{AgentSession.jobs(token);runOnUiThread(()->{
    if(destroyed||attempt!=generation)return;
    authenticating=false;
    if(!restoring){AgentSession.clear(this);if(remember){try{AgentSession.save(this,token);}catch(Exception e){session=token;setStatus("Güvenli saklama başarısız; yalnız bu oturumda kullanılacak.");fillPanel();if(showResultsOnLogin){showResultsOnLogin=false;showResults();}return;}}}
    session=token;
    boolean notificationsWanted=AgentSession.preferences(this).getBoolean("notify",false);
    boolean scheduled=!notificationsWanted||AgentSession.restoreNotificationSchedule(this);
    setStatus(scheduled?"Giriş doğrulandı":"Giriş doğrulandı; bildirim zamanlaması kurulamadı");fillPanel();if(showResultsOnLogin){showResultsOnLogin=false;showResults();}
   });}catch(AgentSession.AuthException e){runOnUiThread(()->{if(destroyed||attempt!=generation)return;logout();setStatus("Anahtar geçersiz. Yeniden giriş yapın.");});}
   catch(Exception e){runOnUiThread(()->{if(destroyed||attempt!=generation)return;authenticating=false;setStatus("Bağlantı kurulamadı. Uygulamaya dönünce tekrar denenebilir.");});}
  });
 }
 private void fillPanel(){
  if(session==null||!pageLoaded||web.getUrl()==null||!AgentSession.isPanel(Uri.parse(web.getUrl())))return;
  web.evaluateJavascript("(function(){if(location.origin!=="+JSONObject.quote(AgentSession.BASE)+")return;var t=document.getElementById('token'),r=document.getElementById('refresh');if(t&&r){document.documentElement.classList.add('gda-native');t.value="+JSONObject.quote(session)+";r.click();}})()",null);
 }
 private void logout(){cancelDownload();generation++;notificationGeneration++;notificationEnabling=false;authenticating=false;showResultsOnLogin=false;session=null;AgentSession.clear(this);setStatus("Çıkış yapıldı");web.stopLoading();web.clearHistory();logoutNavigation=true;web.loadUrl(AgentSession.BASE+"/");}
 private void openExternal(String url){if(!NativePolicy.isAllowedExternal(url))return;try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)));}catch(android.content.ActivityNotFoundException ignored){setStatus("Bağlantıyı açacak tarayıcı bulunamadı.");}}
 private void showResults(){
  final String token=session;if(token==null){setStatus("Sonuçları görmek için giriş yapın.");return;}final int attempt=generation;setStatus("Görev ve kabul APK sonuçları alınıyor…");
  network.execute(()->{try{
   org.json.JSONArray data=AgentSession.jobs(token),accepted;boolean acceptanceUnavailable=false;
   try{accepted=AgentSession.acceptanceApks(token);}catch(AgentSession.AuthException e){throw e;}catch(Exception e){accepted=new org.json.JSONArray();acceptanceUnavailable=true;}
   final org.json.JSONArray acceptanceData=accepted;final boolean acceptanceError=acceptanceUnavailable;
   runOnUiThread(()->{
    if(destroyed||attempt!=generation)return;
    java.util.ArrayList<String> labels=new java.util.ArrayList<>(),urls=new java.util.ArrayList<>(),jobIds=new java.util.ArrayList<>();
    java.util.ArrayList<JSONObject> acceptances=new java.util.ArrayList<>();
    for(int i=0;i<acceptanceData.length();i++){
     JSONObject result=acceptanceData.optJSONObject(i);if(result==null||!"isolated_acceptance".equals(result.optString("scope"))||!"verified".equals(result.optString("status"))||!NativePolicy.isAcceptanceArtifact(result.optString("run_id"),result.optString("artifact_url"))||!NativePolicy.isFingerprint(result.optString("apk_sha256"))||!NativePolicy.isFingerprint(result.optString("archive_sha256"))||result.optLong("apk_bytes")<=0||result.optLong("archive_bytes")<=0)continue;
     labels.add(NativePolicy.compact(result.optString("title"),90)+"\nDoğrulanmış kabul APK'sı · test imzası");urls.add(result.optString("artifact_url"));jobIds.add(null);acceptances.add(result);
    }
    for(int i=0;i<data.length();i++){
     JSONObject j=data.optJSONObject(i);if(j==null||!NativePolicy.isVerifiedDownload(j.optString("status"),j.optString("apk_url"),j.optString("artifact_url")))continue;
     String id=j.optString("id");if(!NativePolicy.isJobId(id))continue;
     String url=j.optString("apk_url"),label="Yayın APK doğrula ve indir";boolean privateArtifact=false;
     if(!NativePolicy.isDownload(url)){url=j.optString("artifact_url");if(!NativePolicy.isArtifact(url))continue;privateArtifact="godot".equals(j.optString("engine"));label=privateArtifact?"Özel APK arşivini doğrula ve indir (test)":"GitHub doğrulanmış arşivi (ZIP)";}
     labels.add(NativePolicy.resultLabel(j.optString("idea"),j.optString("project_id"),j.optString("created"),label,id));urls.add(url);jobIds.add(privateArtifact?id:null);acceptances.add(null);
    }
    setStatus(labels.isEmpty()?(acceptanceError?"Kabul APK listesi alınamadı; tekrar deneyin.":"Henüz doğrulanmış indirilebilir sonuç yok."):(acceptanceError?"Görev sonuçları hazır; kabul listesi şu an okunamadı.":"Doğrulanmış sonuçlar hazır"));
    if(!labels.isEmpty())new AlertDialog.Builder(this).setTitle("Doğrulanmış sonuçlar").setItems(labels.toArray(new String[0]),(d,i)->{
     if(!destroyed&&attempt==generation){String selected=urls.get(i);JSONObject acceptance=acceptances.get(i);if(acceptance!=null)confirmDownload(selected,null,acceptance);else if(NativePolicy.isDownload(selected)||jobIds.get(i)!=null)confirmDownload(selected,jobIds.get(i));else openExternal(selected);}
    }).setNegativeButton("Kapat",null).show();
   });
  }catch(AgentSession.AuthException e){runOnUiThread(()->{if(!destroyed&&attempt==generation)logout();});}catch(Exception e){runOnUiThread(()->{if(!destroyed&&attempt==generation)setStatus("Sonuçlar alınamadı; tekrar deneyin.");});}});
 }
 private void cancelDownload(){downloadGeneration++;downloadBusy=false;pendingApk=null;ApkDelivery.purge(this);}
 private void confirmDownload(String url,String privateJob){confirmDownload(url,privateJob,null);}
 private void confirmDownload(String url,String privateJob,JSONObject acceptance){
  if(downloadBusy){setStatus("APK indirme sürüyor");return;}
  new AlertDialog.Builder(this).setTitle("APK indir ve doğrula").setMessage(privateJob!=null||acceptance!=null?"Doğrulanmış özel GitHub arşivi Worker üzerinden indirilecek; herkese açık yayın gerekmez. APK, SHA256 ve test imzası denetlenecek. En çok 512 MB arşiv. Kurulum ayrıca onayınızla açılır.":"GitHub üzerinden oyun APK’sı ve doğrulama dosyaları indirilecek. En çok 512 MB. Panel anahtarı GitHub’a gönderilmez. Kurulum ancak tekrar onayınızla açılır.").setNegativeButton("İptal",null).setPositiveButton("İndir",(d,w)->startDownload(url,privateJob,acceptance)).show();
 }
 private void startDownload(String url,String privateJob,JSONObject acceptance){
  if(session==null||downloadBusy||(acceptance!=null?!NativePolicy.isAcceptanceArtifact(acceptance.optString("run_id"),url):privateJob==null?!NativePolicy.isDownload(url):!NativePolicy.isJobId(privateJob)||!NativePolicy.isArtifact(url)))return;
  final String token=session;
  cancelDownload();final int attempt=generation,download=++downloadGeneration;downloadBusy=true;setStatus("APK indiriliyor, SHA256 ve sertifika karşılaştırılıyor…");
  network.execute(()->{try{ApkDelivery.Consent consent=()->!destroyed&&attempt==generation&&download==downloadGeneration;ApkDelivery.Result result=acceptance!=null?ApkDelivery.downloadAcceptance(this,acceptance.optString("run_id"),url,acceptance.optString("apk_sha256"),acceptance.optLong("apk_bytes"),acceptance.optString("archive_sha256"),acceptance.optLong("archive_bytes"),token,consent):privateJob!=null?ApkDelivery.downloadPrivate(this,privateJob,token,consent):ApkDelivery.download(this,url,consent);runOnUiThread(()->{
   if(destroyed||attempt!=generation||download!=downloadGeneration){result.file.delete();return;}downloadBusy=false;pendingApk=result;setStatus("APK indirildi; kurulum onayınıza hazır");offerInstall(result);
  });}catch(Exception e){runOnUiThread(()->{if(destroyed||attempt!=generation||download!=downloadGeneration)return;downloadBusy=false;if(e instanceof AgentSession.AuthException){logout();setStatus("Oturum sona erdi. Yeniden giriş yapın.");return;}String message=e instanceof SecurityException?e.getMessage():"APK veya doğrulama dosyası indirilemedi; GitHub bağlantısını ve erişimi kontrol edin.";setStatus(message);new AlertDialog.Builder(this).setTitle("APK işlemi tamamlanamadı").setMessage(message).setPositiveButton("Kapat",null).setNeutralButton("GitHub’da aç",(d,w)->openExternal(url)).show();});}});
 }
 private void offerInstall(ApkDelivery.Result result){
  if(session==null||pendingApk!=result||!result.file.isFile())return;
  String label="configured-stable-key".equals(result.signing)?"Yapılandırılmış imza":"Test imzası; sonraki sürümün üzerine kurulması garanti değil";
  new AlertDialog.Builder(this).setTitle("APK doğrulandı").setMessage("Paket: "+result.packageName+"\nSürüm kodu: "+result.version+"\nİmza: "+label+"\nSHA256 sertifika: "+result.certificate+"\n"+result.diagnostic+"\nFiziksel kurulum henüz doğrulanmadı. Uygulama Android kurulum ekranını açacaktır.").setNegativeButton("Sonra",null).setPositiveButton("Kurulumu aç",(d,w)->openInstaller(result)).setNeutralButton("İndirilen dosyayı sil",(d,w)->{cancelDownload();setStatus("APK dosyası silindi");}).show();
 }
 private void openInstaller(ApkDelivery.Result result){
  if(session==null||pendingApk!=result||!result.file.isFile())return;
  if(Build.VERSION.SDK_INT>=26&&!getPackageManager().canRequestPackageInstalls()){
   new AlertDialog.Builder(this).setTitle("Android kurulum izni gerekli").setMessage("Sadece bu uygulama için bilinmeyen uygulama yükleme izni Android ayarlarında sizin seçiminizle açılabilir. Döndüğünüzde Kurulum düğmesinden işlemi tekrar açın.").setNegativeButton("İptal",null).setPositiveButton("İzin ayarını aç",(d,w)->{try{startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName())));}catch(android.content.ActivityNotFoundException e){setStatus("Android izin ekranı açılamadı");}}).show();return;
  }
  try{ApkDelivery.installedCompatibility(this,result.packageName,result.certificate,result.version);}catch(Exception e){setStatus(e instanceof SecurityException?e.getMessage():"Kurulu paket uyumluluğu doğrulanamadı.");return;}
  Uri uri=Uri.parse("content://"+VerifiedApkProvider.authority(this)+"/"+result.file.getName());
  Intent install=new Intent(Intent.ACTION_VIEW).setDataAndType(uri,VerifiedApkProvider.MIME).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
  install.setClipData(android.content.ClipData.newRawUri("Game APK",uri));
  try{startActivity(install);setStatus("Android kurulum ekranı açıldı; kurulumu siz onaylayın.");}catch(android.content.ActivityNotFoundException|SecurityException e){setStatus("Android kurulum ekranı açılamadı");}
 }
 private void toggleNotifications(){
  if(notificationEnabling){notificationGeneration++;notificationEnabling=false;AgentSession.disableNotifications(this);setStatus("Bildirim açma iptal edildi");return;}
  if(AgentSession.preferences(this).getBoolean("notify",false)){AgentSession.disableNotifications(this);setStatus("Bildirimler kapatıldı");return;}
  try{if(session==null||!session.equals(AgentSession.load(this))){setStatus("Bildirim için güvenli otomatik giriş açık olmalı.");return;}}catch(Exception e){setStatus("Önce yeniden giriş yapın.");return;}
  if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){permissionGeneration=generation;requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},NOTIFICATION_REQUEST);return;}
  android.app.NotificationManager nm=getSystemService(android.app.NotificationManager.class);if(!AgentSession.notificationDeliveryEnabled(this,nm)){setStatus("Android bildirimleri veya görev sonuçları kanalı kapalı. Uygulama ayarlarından açabilirsiniz.");return;}
  startNotifications();
 }
 private void startNotifications(){
  final String token=session;final int attempt=generation,request=++notificationGeneration;if(token==null)return;notificationEnabling=true;setStatus("Bildirim başlangıç durumu alınıyor…");
  network.execute(()->{try{org.json.JSONArray baseline=AgentSession.jobs(token);runOnUiThread(()->{if(destroyed||attempt!=generation||request!=notificationGeneration)return;notificationEnabling=false;try{if(!token.equals(AgentSession.load(this)))throw new IllegalStateException();setStatus(AgentSession.enableNotifications(this,baseline)?"Bildirimler açık (yaklaşık 15 dk veya daha geç)":"Bildirim başlatılamadı");}catch(Exception e){setStatus("Bildirim başlatılamadı.");}});}catch(Exception e){runOnUiThread(()->{if(destroyed||attempt!=generation||request!=notificationGeneration)return;notificationEnabling=false;setStatus("Bildirim başlatılamadı; bağlantıyı tekrar deneyin.");});}});
 }
 @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] grants){super.onRequestPermissionsResult(request,permissions,grants);if(request==NOTIFICATION_REQUEST){if(grants.length>0&&grants[0]==PackageManager.PERMISSION_GRANTED&&session!=null&&permissionGeneration==generation)startNotifications();else setStatus("Bildirim izni verilmedi");}}
 @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else super.onBackPressed();}
 @Override public void onDestroy(){destroyed=true;generation++;downloadGeneration++;session=null;network.shutdownNow();healthNetwork.shutdownNow();web.stopLoading();web.destroy();super.onDestroy();}
}
