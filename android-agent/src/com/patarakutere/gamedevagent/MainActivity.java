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
 private int generation;
 private final ExecutorService network = Executors.newSingleThreadExecutor();
 private boolean destroyed;
 private static final int NOTIFICATION_REQUEST = 53;
 @Override public void onCreate(Bundle state){
  super.onCreate(state);
  LinearLayout frame = new LinearLayout(this); frame.setOrientation(LinearLayout.VERTICAL);
  LinearLayout bar = new LinearLayout(this);
  Button login = new Button(this); login.setText("Giriş"); login.setOnClickListener(v -> login());
  Button notifications = new Button(this); notifications.setText("Bildirim"); notifications.setOnClickListener(v -> toggleNotifications());
  Button logout = new Button(this); logout.setText("Çıkış"); logout.setOnClickListener(v -> logout());
  for(Button b : new Button[]{login,notifications,logout}) bar.addView(b,new LinearLayout.LayoutParams(0,ViewGroup.LayoutParams.WRAP_CONTENT,1));
  status = new TextView(this); status.setText("Giriş bekleniyor");
  frame.addView(bar); frame.addView(status);
  web=new WebView(this); frame.addView(web,new LinearLayout.LayoutParams(-1,0,1));setContentView(frame);
  WebSettings settings=web.getSettings();
  settings.setJavaScriptEnabled(true);
  settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);
  settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
    Uri u=request.getUrl();
    if(AgentSession.isPanel(u)) return false;
    if(request.isForMainFrame() && "https".equals(u.getScheme()) && "github.com".equals(u.getHost()) && u.getUserInfo()==null){
     try{startActivity(new Intent(Intent.ACTION_VIEW,u));}catch(android.content.ActivityNotFoundException ignored){}
    }
    return true;
   }
   @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap favicon){pageLoaded=false;}
   @Override public void onPageFinished(WebView view,String url){pageLoaded=AgentSession.isPanel(Uri.parse(url));if(logoutNavigation){web.clearHistory();logoutNavigation=false;}fillPanel();}
  });
  web.loadUrl(AgentSession.BASE+"/");
  try{String saved=AgentSession.load(this);if(saved!=null) authenticate(saved,true,true);}catch(Exception ignored){status.setText("Güvenli giriş geri yüklenemedi. Yeniden giriş yapın.");}
 }
 private void login(){
  EditText input=new EditText(this);input.setSingleLine(true);input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);
  CheckBox remember=new CheckBox(this);remember.setText("Bu cihazda güvenli sakla (otomatik giriş)");
  LinearLayout box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);box.setPadding(24,8,24,8);box.addView(input);box.addView(remember);
  new AlertDialog.Builder(this).setTitle("Panel erişim anahtarı").setView(box).setNegativeButton("İptal",null).setPositiveButton("Giriş",(d,w)->{
   String token=input.getText().toString();input.setText("");if(token.isEmpty()||token.length()>4096||token.contains("\r")||token.contains("\n")){status.setText("Geçerli bir anahtar girin.");return;}authenticate(token,remember.isChecked(),false);
  }).show();
 }
 private void authenticate(String token,boolean remember,boolean restoring){
  int attempt=++generation;status.setText("Giriş doğrulanıyor…");
  network.execute(()->{
   try{AgentSession.jobs(token);runOnUiThread(()->{
    if(destroyed||attempt!=generation)return;
    if(!restoring){AgentSession.clear(this);if(remember){try{AgentSession.save(this,token);}catch(Exception e){status.setText("Güvenli saklama başarısız; yalnız bu oturumda kullanılacak.");session=token;fillPanel();return;}}}
    session=token;status.setText("Giriş doğrulandı");fillPanel();
   });}catch(AgentSession.AuthException e){runOnUiThread(()->{if(destroyed||attempt!=generation)return;logout();status.setText("Anahtar geçersiz. Yeniden giriş yapın.");});}
   catch(Exception e){runOnUiThread(()->{if(destroyed||attempt!=generation)return;status.setText("Bağlantı kurulamadı. Giriş tekrar denenebilir.");});}
  });
 }
 private void fillPanel(){
  if(session==null||!pageLoaded||web.getUrl()==null||!AgentSession.isPanel(Uri.parse(web.getUrl())))return;
  web.evaluateJavascript("(function(){if(location.origin!=="+JSONObject.quote(AgentSession.BASE)+")return;var t=document.getElementById('token'),r=document.getElementById('refresh');if(t&&r){t.value="+JSONObject.quote(session)+";r.click();}})()",null);
 }
 private void logout(){generation++;session=null;AgentSession.clear(this);status.setText("Çıkış yapıldı");web.stopLoading();web.clearHistory();web.loadUrl(AgentSession.BASE+"/");logoutNavigation=true;}
 private void toggleNotifications(){
  if(AgentSession.preferences(this).getBoolean("notify",false)){AgentSession.disableNotifications(this);status.setText("Bildirimler kapatıldı");return;}
  try{if(session==null||AgentSession.load(this)==null){status.setText("Bildirim için güvenli otomatik giriş açık olmalı.");return;}}catch(Exception e){status.setText("Önce yeniden giriş yapın.");return;}
  if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},NOTIFICATION_REQUEST);return;}
  startNotifications();
 }
 private void startNotifications(){status.setText(AgentSession.enableNotifications(this)?"Bildirimler açık (yaklaşık 15 dk veya daha geç)":"Bildirim başlatılamadı");}
 @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] grants){super.onRequestPermissionsResult(request,permissions,grants);if(request==NOTIFICATION_REQUEST){if(grants.length>0&&grants[0]==PackageManager.PERMISSION_GRANTED&&session!=null)startNotifications();else status.setText("Bildirim izni verilmedi");}}
 @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else super.onBackPressed();}
 @Override public void onDestroy(){destroyed=true;generation++;session=null;network.shutdownNow();web.stopLoading();web.destroy();super.onDestroy();}
}
