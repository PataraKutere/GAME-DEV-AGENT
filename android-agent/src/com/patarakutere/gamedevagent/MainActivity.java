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
import android.webkit.*;
import android.widget.*;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
 private WebView web;
 private TextView status;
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
  LinearLayout frame = new LinearLayout(this); frame.setOrientation(LinearLayout.VERTICAL);
  LinearLayout bar = new LinearLayout(this);
  Button login = new Button(this); login.setText("Giriş"); login.setOnClickListener(v -> login());
  Button notifications = new Button(this); notifications.setText("Bildirim"); notifications.setOnClickListener(v -> toggleNotifications());
  Button logout = new Button(this); logout.setText("Çıkış"); logout.setOnClickListener(v -> logout());
  Button results=new Button(this);results.setText("Sonuç");results.setOnClickListener(v->{if(pendingApk!=null&&pendingApk.file.isFile())offerInstall(pendingApk);else showResults();});
  for(Button b : new Button[]{login,notifications,results,logout}) {b.setTextSize(12);bar.addView(b,new LinearLayout.LayoutParams(0,ViewGroup.LayoutParams.WRAP_CONTENT,1));}
  status = new TextView(this); status.setText("Giriş bekleniyor");
  frame.addView(bar); frame.addView(status);
  web=new WebView(this); frame.addView(web,new LinearLayout.LayoutParams(-1,0,1));setContentView(frame);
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
 @Override protected void onResume(){super.onResume();if(resumeReady&&session==null&&!authenticating)restoreLogin();}
 @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);if(ACTION_RESULTS.equals(intent.getAction())){if(session!=null)showResults();else showResultsOnLogin=true;}}
 private void restoreLogin(){
  try{String saved=AgentSession.load(this);if(saved!=null)authenticate(saved,true,true);}catch(Exception e){AgentSession.clear(this);status.setText("Güvenli giriş geri yüklenemedi. Yeniden giriş yapın.");}
 }
 private void login(){
  EditText input=new EditText(this);input.setSingleLine(true);input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);if(Build.VERSION.SDK_INT>=26)input.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
  CheckBox remember=new CheckBox(this);remember.setText("Bu cihazda güvenli sakla (otomatik giriş)");
  LinearLayout box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);box.setPadding(24,8,24,8);box.addView(input);box.addView(remember);
  AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Panel erişim anahtarı").setView(box).setNegativeButton("İptal",null).setPositiveButton("Giriş",(d,w)->{
   String token=input.getText().toString();input.setText("");if(token.isEmpty()||token.length()>4096||token.contains("\r")||token.contains("\n")){status.setText("Geçerli bir anahtar girin.");return;}authenticate(token,remember.isChecked(),false);
  }).create();if(dialog.getWindow()!=null)dialog.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);dialog.show();
 }
 private void authenticate(String token,boolean remember,boolean restoring){
  notificationGeneration++;notificationEnabling=false;cancelDownload();int attempt=++generation;authenticating=true;status.setText("Giriş doğrulanıyor…");
  network.execute(()->{
   try{AgentSession.jobs(token);runOnUiThread(()->{
    if(destroyed||attempt!=generation)return;
    authenticating=false;
    if(!restoring){AgentSession.clear(this);if(remember){try{AgentSession.save(this,token);}catch(Exception e){status.setText("Güvenli saklama başarısız; yalnız bu oturumda kullanılacak.");session=token;fillPanel();if(showResultsOnLogin){showResultsOnLogin=false;showResults();}return;}}}
    session=token;
    boolean notificationsWanted=AgentSession.preferences(this).getBoolean("notify",false);
    boolean scheduled=!notificationsWanted||AgentSession.restoreNotificationSchedule(this);
    status.setText(scheduled?"Giriş doğrulandı":"Giriş doğrulandı; bildirim zamanlaması kurulamadı");fillPanel();if(showResultsOnLogin){showResultsOnLogin=false;showResults();}
   });}catch(AgentSession.AuthException e){runOnUiThread(()->{if(destroyed||attempt!=generation)return;logout();status.setText("Anahtar geçersiz. Yeniden giriş yapın.");});}
   catch(Exception e){runOnUiThread(()->{if(destroyed||attempt!=generation)return;authenticating=false;status.setText("Bağlantı kurulamadı. Uygulamaya dönünce tekrar denenebilir.");});}
  });
 }
 private void fillPanel(){
  if(session==null||!pageLoaded||web.getUrl()==null||!AgentSession.isPanel(Uri.parse(web.getUrl())))return;
  web.evaluateJavascript("(function(){if(location.origin!=="+JSONObject.quote(AgentSession.BASE)+")return;var t=document.getElementById('token'),r=document.getElementById('refresh');if(t&&r){t.value="+JSONObject.quote(session)+";r.click();}})()",null);
 }
 private void logout(){cancelDownload();generation++;notificationGeneration++;notificationEnabling=false;authenticating=false;showResultsOnLogin=false;session=null;AgentSession.clear(this);status.setText("Çıkış yapıldı");web.stopLoading();web.clearHistory();logoutNavigation=true;web.loadUrl(AgentSession.BASE+"/");}
 private void openExternal(String url){if(!NativePolicy.isAllowedExternal(url))return;try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)));}catch(android.content.ActivityNotFoundException ignored){status.setText("Bağlantıyı açacak tarayıcı bulunamadı.");}}
 private void showResults(){
  final String token=session;if(token==null){status.setText("Sonuçları görmek için giriş yapın.");return;}final int attempt=generation;status.setText("Görev sonuçları alınıyor…");
  network.execute(()->{try{org.json.JSONArray data=AgentSession.jobs(token);runOnUiThread(()->{if(destroyed||attempt!=generation)return;java.util.ArrayList<String> labels=new java.util.ArrayList<>(),urls=new java.util.ArrayList<>(),jobIds=new java.util.ArrayList<>();for(int i=0;i<data.length();i++){JSONObject j=data.optJSONObject(i);if(j==null||!NativePolicy.isVerifiedDownload(j.optString("status"),j.optString("apk_url"),j.optString("artifact_url")))continue;String id=j.optString("id");if(!NativePolicy.isJobId(id))continue;String url=j.optString("apk_url"),label="Yayın APK doğrula ve indir";boolean privateArtifact=false;if(!NativePolicy.isDownload(url)){url=j.optString("artifact_url");if(!NativePolicy.isArtifact(url))continue;privateArtifact="godot".equals(j.optString("engine"));label=privateArtifact?"Özel APK arşivini doğrula ve indir (test)":"GitHub doğrulanmış arşivi (ZIP)";}labels.add(label+" · "+id.substring(0,8));urls.add(url);jobIds.add(privateArtifact?id:null);}status.setText(labels.isEmpty()?"Henüz doğrulanmış indirilebilir sonuç yok.":"Doğrulanmış sonuçlar hazır");if(!labels.isEmpty())new AlertDialog.Builder(this).setTitle("Doğrulanmış sonuçlar").setItems(labels.toArray(new String[0]),(d,i)->{if(!destroyed&&attempt==generation){String selected=urls.get(i);if(NativePolicy.isDownload(selected)||jobIds.get(i)!=null)confirmDownload(selected,jobIds.get(i));else openExternal(selected);}}).setNegativeButton("Kapat",null).show();});}catch(AgentSession.AuthException e){runOnUiThread(()->{if(!destroyed&&attempt==generation)logout();});}catch(Exception e){runOnUiThread(()->{if(!destroyed&&attempt==generation)status.setText("Sonuçlar alınamadı; tekrar deneyin.");});}});
 }
 private void cancelDownload(){downloadGeneration++;downloadBusy=false;pendingApk=null;ApkDelivery.purge(this);}
 private void confirmDownload(String url,String privateJob){
  if(downloadBusy){status.setText("APK indirme sürüyor");return;}
  new AlertDialog.Builder(this).setTitle("APK indir ve doğrula").setMessage(privateJob!=null?"Doğrulanmış özel GitHub arşivi Worker üzerinden indirilecek; herkese açık yayın gerekmez. APK, SHA256 ve test imzası denetlenecek. En çok 512 MB arşiv. Kurulum ayrıca onayınızla açılır.":"GitHub üzerinden oyun APK’sı ve doğrulama dosyaları indirilecek. En çok 512 MB. Panel anahtarı GitHub’a gönderilmez. Kurulum ancak tekrar onayınızla açılır.").setNegativeButton("İptal",null).setPositiveButton("İndir",(d,w)->startDownload(url,privateJob)).show();
 }
 private void startDownload(String url,String privateJob){
  if(session==null||downloadBusy||(privateJob==null?!NativePolicy.isDownload(url):!NativePolicy.isJobId(privateJob)||!NativePolicy.isArtifact(url)))return;
  final String token=session;
  cancelDownload();final int attempt=generation,download=++downloadGeneration;downloadBusy=true;status.setText("APK indiriliyor, SHA256 ve sertifika karşılaştırılıyor…");
  network.execute(()->{try{ApkDelivery.Consent consent=()->!destroyed&&attempt==generation&&download==downloadGeneration;ApkDelivery.Result result=privateJob!=null?ApkDelivery.downloadPrivate(this,privateJob,token,consent):ApkDelivery.download(this,url,consent);runOnUiThread(()->{
   if(destroyed||attempt!=generation||download!=downloadGeneration){result.file.delete();return;}downloadBusy=false;pendingApk=result;status.setText("APK indirildi; kurulum onayınıza hazır");offerInstall(result);
  });}catch(Exception e){runOnUiThread(()->{if(destroyed||attempt!=generation||download!=downloadGeneration)return;downloadBusy=false;if(e instanceof AgentSession.AuthException){logout();status.setText("Oturum sona erdi. Yeniden giriş yapın.");return;}String message=e instanceof SecurityException?e.getMessage():"APK veya doğrulama dosyası indirilemedi; GitHub bağlantısını ve erişimi kontrol edin.";status.setText(message);new AlertDialog.Builder(this).setTitle("APK işlemi tamamlanamadı").setMessage(message).setPositiveButton("Kapat",null).setNeutralButton("GitHub’da aç",(d,w)->openExternal(url)).show();});}});
 }
 private void offerInstall(ApkDelivery.Result result){
  if(session==null||pendingApk!=result||!result.file.isFile())return;
  String label="configured-stable-key".equals(result.signing)?"Yapılandırılmış imza":"Test imzası; sonraki sürümün üzerine kurulması garanti değil";
  new AlertDialog.Builder(this).setTitle("APK doğrulandı").setMessage("Paket: "+result.packageName+"\nSürüm kodu: "+result.version+"\nİmza: "+label+"\nSHA256 sertifika: "+result.certificate+"\n"+result.diagnostic+"\nFiziksel kurulum henüz doğrulanmadı. Uygulama Android kurulum ekranını açacaktır.").setNegativeButton("Sonra",null).setPositiveButton("Kurulumu aç",(d,w)->openInstaller(result)).setNeutralButton("İndirilen dosyayı sil",(d,w)->{cancelDownload();status.setText("APK dosyası silindi");}).show();
 }
 private void openInstaller(ApkDelivery.Result result){
  if(session==null||pendingApk!=result||!result.file.isFile())return;
  if(Build.VERSION.SDK_INT>=26&&!getPackageManager().canRequestPackageInstalls()){
   new AlertDialog.Builder(this).setTitle("Android kurulum izni gerekli").setMessage("Sadece bu uygulama için bilinmeyen uygulama yükleme izni Android ayarlarında sizin seçiminizle açılabilir. Döndüğünüzde Sonuç düğmesinden kurulumu tekrar açın.").setNegativeButton("İptal",null).setPositiveButton("İzin ayarını aç",(d,w)->{try{startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName())));}catch(android.content.ActivityNotFoundException e){status.setText("Android izin ekranı açılamadı");}}).show();return;
  }
  Uri uri=Uri.parse("content://"+VerifiedApkProvider.AUTHORITY+"/"+result.file.getName());
  Intent install=new Intent(Intent.ACTION_VIEW).setDataAndType(uri,VerifiedApkProvider.MIME).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
  install.setClipData(android.content.ClipData.newRawUri("Game APK",uri));
  try{startActivity(install);status.setText("Android kurulum ekranı açıldı; kurulumu siz onaylayın.");}catch(android.content.ActivityNotFoundException|SecurityException e){status.setText("Android kurulum ekranı açılamadı");}
 }
 private void toggleNotifications(){
  if(notificationEnabling){notificationGeneration++;notificationEnabling=false;AgentSession.disableNotifications(this);status.setText("Bildirim açma iptal edildi");return;}
  if(AgentSession.preferences(this).getBoolean("notify",false)){AgentSession.disableNotifications(this);status.setText("Bildirimler kapatıldı");return;}
  try{if(session==null||!session.equals(AgentSession.load(this))){status.setText("Bildirim için güvenli otomatik giriş açık olmalı.");return;}}catch(Exception e){status.setText("Önce yeniden giriş yapın.");return;}
  if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){permissionGeneration=generation;requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},NOTIFICATION_REQUEST);return;}
  android.app.NotificationManager nm=getSystemService(android.app.NotificationManager.class);if(!AgentSession.notificationDeliveryEnabled(this,nm)){status.setText("Android bildirimleri veya görev sonuçları kanalı kapalı. Uygulama ayarlarından açabilirsiniz.");return;}
  startNotifications();
 }
 private void startNotifications(){
  final String token=session;final int attempt=generation,request=++notificationGeneration;if(token==null)return;notificationEnabling=true;status.setText("Bildirim başlangıç durumu alınıyor…");
  network.execute(()->{try{org.json.JSONArray baseline=AgentSession.jobs(token);runOnUiThread(()->{if(destroyed||attempt!=generation||request!=notificationGeneration)return;notificationEnabling=false;try{if(!token.equals(AgentSession.load(this)))throw new IllegalStateException();status.setText(AgentSession.enableNotifications(this,baseline)?"Bildirimler açık (yaklaşık 15 dk veya daha geç)":"Bildirim başlatılamadı");}catch(Exception e){status.setText("Bildirim başlatılamadı.");}});}catch(Exception e){runOnUiThread(()->{if(destroyed||attempt!=generation||request!=notificationGeneration)return;notificationEnabling=false;status.setText("Bildirim başlatılamadı; bağlantıyı tekrar deneyin.");});}});
 }
 @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] grants){super.onRequestPermissionsResult(request,permissions,grants);if(request==NOTIFICATION_REQUEST){if(grants.length>0&&grants[0]==PackageManager.PERMISSION_GRANTED&&session!=null&&permissionGeneration==generation)startNotifications();else status.setText("Bildirim izni verilmedi");}}
 @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else super.onBackPressed();}
 @Override public void onDestroy(){destroyed=true;generation++;downloadGeneration++;session=null;network.shutdownNow();web.stopLoading();web.destroy();super.onDestroy();}
}
