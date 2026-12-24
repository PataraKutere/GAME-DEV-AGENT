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
 private boolean downloadBusy,downloadLookupBusy;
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
  settingsButton=toolButton("Ayarlar",false);settingsButton.setContentDescription("Uygulama ayarları ve çıkış");settingsButton.setOnClickListener(v->showSettings());
  bar.addView(resultsButton,new LinearLayout.LayoutParams(-2,dp(48)));LinearLayout.LayoutParams settingsLayout=new LinearLayout.LayoutParams(-2,dp(48));settingsLayout.setMarginStart(dp(6));bar.addView(settingsButton,settingsLayout);
  header.addView(bar);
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
  // Live version is a quiet native footer rather than a duplicate dashboard heading.
  versions=new TextView(this);versions.setTextSize(12);versions.setTextColor(MUTED);versions.setGravity(Gravity.CENTER);versions.setBackgroundColor(SURFACE);versions.setPadding(dp(10),dp(7),dp(10),dp(7));
  versions.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);frame.addView(versions,new LinearLayout.LayoutParams(-1,-2));renderVersions();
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
    if(AgentSession.isPanel(u)&&u.getPath()!=null&&u.getPath().startsWith("/native/apk/")){
     String target=NativePolicy.nativeApkTarget(u.toString());
     if(request.isForMainFrame()&&"GET".equals(request.getMethod())&&target!=null&&pageLoaded&&view.getUrl()!=null&&AgentSession.isPanel(Uri.parse(view.getUrl())))openPanelDownload(target);
     else setStatus("Güvenli APK adresi doğrulanamadı.");
     return true;
    }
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
 private void renderVersions(){versions.setText("APK "+apkVersion+"  ·  Ajan "+agentVersion+"  ·  Pages / Worker");versions.setContentDescription("Uygulama alt bilgisi: "+versions.getText());}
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
  String message=status.getText().toString();status.setVisibility(signedIn&&("Giriş doğrulandı".equals(message)||"Doğrulanmış sonuçlar hazır".equals(message))?View.GONE:View.VISIBLE);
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
  web.evaluateJavascript("(function(){if(location.origin!=="+JSONObject.quote(AgentSession.BASE)+")return;var t=document.getElementById('token'),r=document.getElementById('refresh');if(t&&r){document.documentElement.classList.add('gda-native');document.documentElement.dataset.gdaNativeDownload='1';t.value="+JSONObject.quote(session)+";r.click();}})()",null);
 }
 private void logout(){cancelDownload();generation++;notificationGeneration++;notificationEnabling=false;authenticating=false;showResultsOnLogin=false;session=null;AgentSession.clear(this);setStatus("Çıkış yapıldı");web.stopLoading();web.clearHistory();logoutNavigation=true;web.loadUrl(AgentSession.BASE+"/");}
 private void openExternal(String url){if(!NativePolicy.isAllowedExternal(url))return;try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)));}catch(android.content.ActivityNotFoundException ignored){setStatus("Bağlantıyı açacak tarayıcı bulunamadı.");}}
 // No hashes or internal URLs are rendered as card text. Each button retains the
 // exact server proof and the same session generation as the original secure flow.
 private static final class ApkCard {
  final String title,date,url,jobId,hash;final long bytes;final JSONObject acceptance,proof;
  ApkCard(String title,String date,String url,String jobId,String hash,long bytes,JSONObject acceptance,JSONObject proof){
   this.title=title;this.date=date;this.url=url;this.jobId=jobId;this.hash=hash;this.bytes=bytes;this.acceptance=acceptance;this.proof=proof;
  }
 }
 private TextView cardText(String text,int size,int color,boolean bold){
  TextView t=new TextView(this);t.setText(text);t.setTextColor(color);t.setTextSize(size);if(bold)t.setTypeface(Typeface.DEFAULT,Typeface.BOLD);return t;
 }
 private GradientDrawable shape(int fill,int radius){GradientDrawable bg=new GradientDrawable();bg.setColor(fill);bg.setCornerRadius(dp(radius));return bg;}
 private void copyHash(String hash,int attempt){
  if(destroyed||generation!=attempt||session==null||!NativePolicy.isFingerprint(hash))return;
  android.content.ClipboardManager clipboard=(android.content.ClipboardManager)getSystemService(CLIPBOARD_SERVICE);
  if(clipboard==null)return;clipboard.setPrimaryClip(android.content.ClipData.newPlainText("APK SHA-256",hash));Toast.makeText(this,"Hash kopyalandı",Toast.LENGTH_SHORT).show();
 }
 private View resultCard(ApkCard item,int attempt,AlertDialog[] dialog){
  LinearLayout card=new LinearLayout(this);card.setOrientation(LinearLayout.VERTICAL);card.setPadding(dp(14),dp(14),dp(14),dp(14));card.setBackground(shape(SURFACE,12));
  card.addView(cardText(item.title,18,TEXT,true));
  TextView badge=cardText("Doğrulandı",13,ACCENT,true);badge.setPadding(dp(10),dp(5),dp(10),dp(5));badge.setBackground(shape(0xff17352e,8));
  LinearLayout.LayoutParams badgeParams=new LinearLayout.LayoutParams(-2,-2);badgeParams.topMargin=dp(8);card.addView(badge,badgeParams);
  TextView meta=cardText(NativePolicy.apkSize(item.bytes)+"  ·  "+NativePolicy.apkDate(item.date),13,MUTED,false);
  LinearLayout.LayoutParams metaParams=new LinearLayout.LayoutParams(-1,-2);metaParams.topMargin=dp(10);metaParams.bottomMargin=dp(12);card.addView(meta,metaParams);
  LinearLayout actions=new LinearLayout(this);actions.setOrientation(LinearLayout.VERTICAL);
  Button download=toolButton("İndir",true);download.setOnClickListener(v->{if(destroyed||attempt!=generation||session==null)return;if(dialog[0]!=null)dialog[0].dismiss();confirmDownload(item.url,item.jobId,item.acceptance,item.proof);});
  Button copy=toolButton("Hash Kopyala",false);copy.setOnClickListener(v->copyHash(item.hash,attempt));
  actions.addView(download,new LinearLayout.LayoutParams(-1,-2));LinearLayout.LayoutParams cp=new LinearLayout.LayoutParams(-1,-2);cp.topMargin=dp(8);actions.addView(copy,cp);card.addView(actions);
  return card;
 }
 private void showResultCards(java.util.ArrayList<ApkCard> cards,int attempt){
  if(cards.isEmpty())return;
  java.util.Collections.sort(cards,(a,b)->NativePolicy.apkDateKey(b.date).compareTo(NativePolicy.apkDateKey(a.date)));
  ScrollView scroll=new ScrollView(this);scroll.setFillViewport(false);scroll.setBackgroundColor(BASE_COLOR);
  LinearLayout body=new LinearLayout(this);body.setOrientation(LinearLayout.VERTICAL);body.setPadding(dp(16),dp(10),dp(16),dp(16));scroll.addView(body);
  final AlertDialog[] dialog={null};body.addView(resultCard(cards.get(0),attempt,dialog));
  if(cards.size()>1){
   LinearLayout previous=new LinearLayout(this);previous.setOrientation(LinearLayout.VERTICAL);previous.setVisibility(View.GONE);
   Button toggle=toolButton("Önceki APK'lar ("+(cards.size()-1)+")",false);LinearLayout.LayoutParams params=new LinearLayout.LayoutParams(-1,-2);params.topMargin=dp(12);body.addView(toggle,params);
   for(int i=1;i<cards.size();i++){LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.topMargin=dp(10);previous.addView(resultCard(cards.get(i),attempt,dialog),lp);}
   toggle.setOnClickListener(v->{boolean show=previous.getVisibility()!=View.VISIBLE;previous.setVisibility(show?View.VISIBLE:View.GONE);toggle.setText(show?"Önceki APK'ları gizle":"Önceki APK'lar ("+(cards.size()-1)+")");});body.addView(previous);
  }
  dialog[0]=new AlertDialog.Builder(this).setTitle("Son doğrulanmış APK").setView(scroll).setNegativeButton("Kapat",null).create();dialog[0].show();dialog[0].getButton(AlertDialog.BUTTON_NEGATIVE).setMinHeight(dp(48));
 }
 private void showResults(){
  final String token=session;if(token==null){setStatus("Sonuçları görmek için giriş yapın.");return;}final int attempt=generation;setStatus("Doğrulanmış APK'lar alınıyor…");
  network.execute(()->{try{
   org.json.JSONArray data=AgentSession.jobs(token),accepted;boolean acceptanceUnavailable=false;
   try{accepted=AgentSession.acceptanceApks(token);}catch(AgentSession.AuthException e){throw e;}catch(Exception e){accepted=new org.json.JSONArray();acceptanceUnavailable=true;}
   final org.json.JSONArray acceptanceData=accepted;final boolean acceptanceError=acceptanceUnavailable;
   runOnUiThread(()->{
    if(destroyed||attempt!=generation)return;
    java.util.ArrayList<ApkCard> cards=new java.util.ArrayList<>();
    for(int i=0;i<acceptanceData.length();i++){
     JSONObject result=acceptanceData.optJSONObject(i);if(result==null||!"isolated_acceptance".equals(result.optString("scope"))||!"verified".equals(result.optString("status"))||!NativePolicy.isAcceptanceArtifact(result.optString("run_id"),result.optString("artifact_url"))||!NativePolicy.isFingerprint(result.optString("apk_sha256"))||!NativePolicy.isFingerprint(result.optString("archive_sha256"))||result.optLong("apk_bytes")<=0||result.optLong("archive_bytes")<=0)continue;
     cards.add(new ApkCard(NativePolicy.apkTitle(result.optString("title"),""),result.optString("verified_at"),result.optString("artifact_url"),null,result.optString("apk_sha256"),result.optLong("apk_bytes"),result,null));
    }
    for(int i=0;i<data.length();i++){
     JSONObject j=data.optJSONObject(i);if(j==null||!AgentSession.gateReady(j))continue;
     String id=j.optString("id"),url=j.optString("artifact_url");if(!NativePolicy.isJobId(id))continue;
     String date=j.optString("gate_verified_at");if(NativePolicy.apkDateKey(date).isEmpty())date=j.optString("created");
     cards.add(new ApkCard(NativePolicy.apkTitle(j.optString("idea"),id),date,url,id,j.optString("gate_apk_sha256"),j.optLong("gate_apk_bytes"),null,j));
    }
    setStatus(cards.isEmpty()?(acceptanceError?"Kabul APK listesi alınamadı; tekrar deneyin.":"Henüz doğrulanmış indirilebilir sonuç yok."):(acceptanceError?"Görev sonuçları hazır; kabul listesi şu an okunamadı.":"Doğrulanmış sonuçlar hazır"));
    if(!cards.isEmpty())showResultCards(cards,attempt);
   });
  }catch(AgentSession.AuthException e){runOnUiThread(()->{if(!destroyed&&attempt==generation)logout();});}catch(Exception e){runOnUiThread(()->{if(!destroyed&&attempt==generation)setStatus("Sonuçlar alınamadı; tekrar deneyin.");});}});
 }
 private void openPanelDownload(String target){
  final String token=session;final int attempt=generation;
  if(token==null){setStatus("APK indirmek için giriş yapın.");return;}
  if(downloadBusy||downloadLookupBusy){setStatus("APK indirme hazırlanıyor veya sürüyor.");return;}
  downloadLookupBusy=true;setStatus("Doğrulanmış APK kaydı alınıyor…");
  network.execute(()->{try{
    boolean acceptance=target.startsWith("acceptance:");String key=target.substring(target.indexOf(':')+1);
    org.json.JSONArray data=acceptance?AgentSession.acceptanceApks(token):AgentSession.jobs(token);JSONObject match=null;
    for(int i=0;i<data.length();i++){JSONObject item=data.optJSONObject(i);if(item!=null&&key.equals(item.optString(acceptance?"run_id":"id"))&&(acceptance?("verified".equals(item.optString("status"))&&NativePolicy.isAcceptanceArtifact(key,item.optString("artifact_url"))&&NativePolicy.isFingerprint(item.optString("apk_sha256"))&&NativePolicy.isFingerprint(item.optString("archive_sha256"))):AgentSession.gateReady(item))){match=item;break;}}
    final JSONObject proof=match;
    runOnUiThread(()->{if(destroyed||attempt!=generation||session==null)return;downloadLookupBusy=false;if(proof==null){setStatus("Doğrulanmış APK bulunamadı; görevleri yenileyin.");return;}confirmDownload(proof.optString("artifact_url"),acceptance?null:key,acceptance?proof:null,acceptance?null:proof);});
  }catch(AgentSession.AuthException e){runOnUiThread(()->{if(!destroyed&&attempt==generation){logout();setStatus("Oturum sona erdi. Yeniden giriş yapın.");}});}catch(Exception e){runOnUiThread(()->{if(!destroyed&&attempt==generation){downloadLookupBusy=false;setStatus("APK kaydı alınamadı; tekrar deneyin.");}});}});
 }
 private void cancelDownload(){downloadGeneration++;downloadBusy=false;downloadLookupBusy=false;pendingApk=null;ApkDelivery.purge(this);}
 private void confirmDownload(String url,String privateJob,JSONObject acceptance,JSONObject proof){
  if(downloadBusy){setStatus("APK indirme sürüyor");return;}
  new AlertDialog.Builder(this).setTitle("APK indir ve doğrula").setMessage(privateJob!=null||acceptance!=null?"Doğrulanmış özel GitHub arşivi Worker üzerinden indirilecek; herkese açık yayın gerekmez. APK, SHA256 ve test imzası denetlenecek. En çok 512 MB arşiv. Kurulum ayrıca onayınızla açılır.":"GitHub üzerinden oyun APK’sı ve doğrulama dosyaları indirilecek. En çok 512 MB. Panel anahtarı GitHub’a gönderilmez. Kurulum ancak tekrar onayınızla açılır.").setNegativeButton("İptal",null).setPositiveButton("İndir",(d,w)->startDownload(url,privateJob,acceptance,proof)).show();
 }
 private void startDownload(String url,String privateJob,JSONObject acceptance,JSONObject proof){
  if(session==null||downloadBusy||(acceptance!=null?!NativePolicy.isAcceptanceArtifact(acceptance.optString("run_id"),url):!NativePolicy.isJobId(privateJob)||!AgentSession.gateReady(proof)||!privateJob.equals(proof.optString("id"))||!url.equals(proof.optString("artifact_url")))){setStatus("APK doğrulama bilgisi eksik veya değişmiş; APK’lar listesini yenileyin.");return;}
  final String token=session;
  cancelDownload();final int attempt=generation,download=++downloadGeneration;downloadBusy=true;setStatus("APK indiriliyor, SHA256 ve sertifika karşılaştırılıyor…");
  network.execute(()->{try{ApkDelivery.Consent consent=()->!destroyed&&attempt==generation&&download==downloadGeneration;ApkDelivery.Result result=acceptance!=null?ApkDelivery.downloadAcceptance(this,acceptance.optString("run_id"),url,acceptance.optString("apk_sha256"),acceptance.optLong("apk_bytes"),acceptance.optString("archive_sha256"),acceptance.optLong("archive_bytes"),token,consent):ApkDelivery.downloadPrivate(this,privateJob,proof.optString("gate_apk_sha256"),proof.optLong("gate_apk_bytes"),proof.optLong("gate_run_attempt"),token,consent);runOnUiThread(()->{
   if(destroyed||attempt!=generation||download!=downloadGeneration){result.file.delete();return;}downloadBusy=false;pendingApk=result;setStatus("APK indirildi; kurulum onayınıza hazır");offerInstall(result);
  });}catch(Exception e){runOnUiThread(()->{if(destroyed||attempt!=generation||download!=downloadGeneration)return;downloadBusy=false;if(e instanceof AgentSession.AuthException){logout();setStatus("Oturum sona erdi. Yeniden giriş yapın.");return;}String problem=e.getMessage();String message=e instanceof SecurityException?problem:problem!=null&&problem.matches("Özel arşiv HTTP [0-9]{3}|Arşiv boyut sınırı|Özel arşiv boyutu eksik veya farklı")?problem:"APK veya doğrulama dosyası indirilemedi; GitHub bağlantısını ve erişimi kontrol edin.";setStatus(message);new AlertDialog.Builder(this).setTitle("APK işlemi tamamlanamadı").setMessage(message).setPositiveButton("Kapat",null).setNeutralButton("GitHub’da aç",(d,w)->openExternal(url)).show();});}});
 }
 private void offerInstall(ApkDelivery.Result result){
  if(session==null||pendingApk!=result||!result.file.isFile())return;
  String label="configured-stable-key".equals(result.signing)?"Yapılandırılmış imza":"Test imzası; sonraki sürümün üzerine kurulması garanti değil";
  LinearLayout details=new LinearLayout(this);details.setOrientation(LinearLayout.VERTICAL);details.setPadding(dp(20),dp(8),dp(20),dp(8));
  details.addView(cardText("Paket: "+result.packageName+"\nSürüm kodu: "+result.version+"\nİmza: "+label+"\n"+result.diagnostic.replaceAll("(?i)[a-f0-9]{64}","[hash]")+"\nAndroid kurulum ekranı ayrıca onayınızı isteyecektir.",14,TEXT,false));
  int attempt=generation;Button copy=toolButton("Sertifika Hash Kopyala",false);copy.setOnClickListener(v->copyHash(result.certificate,attempt));LinearLayout.LayoutParams cp=new LinearLayout.LayoutParams(-1,-2);cp.topMargin=dp(10);details.addView(copy,cp);
  AlertDialog install=new AlertDialog.Builder(this).setTitle("APK doğrulandı").setView(details).setNegativeButton("Sonra",null).setPositiveButton("Kurulumu aç",(d,w)->openInstaller(result)).setNeutralButton("Dosyayı sil",(d,w)->{cancelDownload();setStatus("APK dosyası silindi");}).create();install.show();for(int id:new int[]{AlertDialog.BUTTON_NEGATIVE,AlertDialog.BUTTON_POSITIVE,AlertDialog.BUTTON_NEUTRAL})install.getButton(id).setMinHeight(dp(48));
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
  network.execute(()->{try{org.json.JSONArray baseline=AgentSession.jobs(token);runOnUiThread(()->{if(destroyed||attempt!=generation||request!=notificationGeneration)return;notificationEnabling=false;try{if(!token.equals(AgentSession.load(this))){setStatus("Bildirimler açılamadı: güvenli giriş değişti.");return;}setStatus(AgentSession.enableNotifications(this,baseline).message);}catch(Exception e){setStatus("Bildirimler açılamadı: cihaz ayarları kaydedilemedi.");}});}catch(Exception e){runOnUiThread(()->{if(destroyed||attempt!=generation||request!=notificationGeneration)return;notificationEnabling=false;setStatus("Bildirimler açılamadı: görev başlangıç verisi alınamadı; bağlantıyı tekrar deneyin.");});}});
 }
 @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] grants){super.onRequestPermissionsResult(request,permissions,grants);if(request==NOTIFICATION_REQUEST){if(grants.length>0&&grants[0]==PackageManager.PERMISSION_GRANTED&&session!=null&&permissionGeneration==generation)startNotifications();else setStatus("Bildirim izni verilmedi");}}
 @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else super.onBackPressed();}
 @Override public void onDestroy(){destroyed=true;generation++;downloadGeneration++;session=null;network.shutdownNow();healthNetwork.shutdownNow();web.stopLoading();web.destroy();super.onDestroy();}
}
