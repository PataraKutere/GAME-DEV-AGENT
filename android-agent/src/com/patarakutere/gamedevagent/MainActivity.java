package com.patarakutere.gamedevagent;
import android.app.Activity;
import android.os.Bundle;
import android.webkit.*;
import android.content.Intent;
import android.net.Uri;
public class MainActivity extends Activity {
 private WebView web;
 private static final String HOST="game-dev-agent.28berat28.workers.dev";
 @Override public void onCreate(Bundle state){
 super.onCreate(state);
 web=new WebView(this);setContentView(web);
 WebSettings settings=web.getSettings();
 settings.setJavaScriptEnabled(true);
 settings.setAllowFileAccess(false);
 settings.setAllowContentAccess(false);
 settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
 web.setWebViewClient(new WebViewClient(){
 @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
 Uri u=request.getUrl();
 if("https".equals(u.getScheme())&&HOST.equals(u.getHost()))return false;
 if("https".equals(u.getScheme())&&"github.com".equals(u.getHost()))startActivity(new Intent(Intent.ACTION_VIEW,u));
 return true;
 }});
 web.loadUrl("https://"+HOST+"/");
 }
 @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else super.onBackPressed();}
}
