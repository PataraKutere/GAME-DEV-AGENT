package com.patarakutere.gamedevagent;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URL;
import java.security.KeyStore;
import java.nio.charset.StandardCharsets;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

final class AgentSession {
 static final String HOST="game-dev-agent.28berat28.workers.dev",BASE="https://"+HOST;
 private static final String ALIAS="gda.panel.aes.v1";
 static final int JOB_ID=7932;
 static SharedPreferences preferences(Context c){return c.getSharedPreferences("gda_secure",Context.MODE_PRIVATE);}
 static boolean isPanel(Uri u){return "https".equals(u.getScheme())&&HOST.equals(u.getHost())&&u.getUserInfo()==null&&(u.getPort()==-1||u.getPort()==443);}
 private static SecretKey key(boolean create)throws Exception{
  KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);
  SecretKey current=(SecretKey)store.getKey(ALIAS,null);if(current!=null)return current;
  if(!create)throw new IllegalStateException("Anahtar yok");
  KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
  generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
  return generator.generateKey();
 }
 static synchronized void save(Context c,String token)throws Exception{
  Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key(true));
  cipher.updateAAD(BASE.getBytes(StandardCharsets.UTF_8));
  byte[] bytes=cipher.doFinal(token.getBytes(StandardCharsets.UTF_8));
  if(!preferences(c).edit().putString("iv",Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)).putString("cipher",Base64.encodeToString(bytes,Base64.NO_WRAP)).commit())throw new IllegalStateException("Saklama başarısız");
 }
 static synchronized String load(Context c)throws Exception{
  SharedPreferences p=preferences(c);String iv=p.getString("iv",null),encrypted=p.getString("cipher",null);if(iv==null||encrypted==null)return null;
  Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,Base64.decode(iv,Base64.NO_WRAP)));
  cipher.updateAAD(BASE.getBytes(StandardCharsets.UTF_8));return new String(cipher.doFinal(Base64.decode(encrypted,Base64.NO_WRAP)),StandardCharsets.UTF_8);
 }
 static synchronized void clear(Context c){disableNotifications(c);preferences(c).edit().clear().commit();try{KeyStore s=KeyStore.getInstance("AndroidKeyStore");s.load(null);s.deleteEntry(ALIAS);}catch(Exception ignored){}}
 static synchronized boolean enableNotifications(Context c,JSONArray baseline)throws Exception{
  if(!preferences(c).edit().putBoolean("notify",true).putString("seen",snapshot(baseline).toString()).commit())return false;
  if(!restoreNotificationSchedule(c)){disableNotifications(c);return false;}return true;
 }
 // Reconcile an opted-in schedule after package update/process restart without erasing its seen baseline.
 // Never recreate a schedule for a logged-out or opted-out device.
 static synchronized boolean restoreNotificationSchedule(Context c){
  if(!preferences(c).getBoolean("notify",false))return false;
  try{
   if(load(c)==null)return false;
   JobScheduler scheduler=(JobScheduler)c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
   if(scheduler==null)return false;
   for(JobInfo job:scheduler.getAllPendingJobs())if(job.getId()==JOB_ID)return true;
   return scheduler.schedule(new JobInfo.Builder(JOB_ID,new ComponentName(c,JobNotifications.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(15*60*1000L).setPersisted(true).build())==JobScheduler.RESULT_SUCCESS;
  }catch(Exception e){return false;}
 }
 static boolean notificationDeliveryEnabled(Context c,android.app.NotificationManager manager){
  if(manager==null)return false;
  if(android.os.Build.VERSION.SDK_INT>=33&&c.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=android.content.pm.PackageManager.PERMISSION_GRANTED)return false;
  if(android.os.Build.VERSION.SDK_INT>=24&&!manager.areNotificationsEnabled())return false;
  if(android.os.Build.VERSION.SDK_INT>=26){
   android.app.NotificationChannel channel=manager.getNotificationChannel(JobNotifications.CHANNEL);
   if(channel!=null&&channel.getImportance()==android.app.NotificationManager.IMPORTANCE_NONE)return false;
  }
  return true;
 }
 static synchronized void disableNotifications(Context c){preferences(c).edit().putBoolean("notify",false).remove("seen").commit();JobScheduler js=(JobScheduler)c.getSystemService(Context.JOB_SCHEDULER_SERVICE);if(js!=null)js.cancel(JOB_ID);android.app.NotificationManager nm=c.getSystemService(android.app.NotificationManager.class);if(nm!=null)nm.cancel(8001);}
 static boolean gateReady(JSONObject j){
  return j!=null&&Boolean.TRUE.equals(j.opt("gate_verified"))&&NativePolicy.isGateReady(true,j.optString("engine"),j.optString("status"),j.optString("gate_apk_sha256"),j.optLong("gate_apk_bytes"),j.optLong("gate_run_attempt"),j.optString("run_url"),j.optString("artifact_url"));
 }
 static JSONObject snapshot(JSONArray jobs)throws Exception{
  JSONObject seen=new JSONObject();for(int i=0;i<jobs.length();i++){JSONObject row=jobs.getJSONObject(i);String id=row.optString("id");if(NativePolicy.isJobId(id)){boolean allow=!"godot".equals(row.optString("engine"))||gateReady(row);seen.put(id,NativePolicy.snapshot(row.optString("status"),allow?row.optString("apk_url"):"",allow?row.optString("artifact_url"):""));}}return seen;
 }
 static final class AuthException extends Exception{}
 static String healthVersion()throws Exception{
  JSONObject health=request(null,"/health",false);
  String version=health.optString("version");
  if(!"game-dev-agent".equals(health.optString("service"))||!NativePolicy.isAgentVersion(version))throw new IllegalStateException("Geçersiz servis sürümü");
  return version;
 }
 static JSONArray acceptanceApks(String token)throws Exception{return request(token,"/api/acceptance-apks",false).getJSONArray("acceptances");}
 static JSONArray jobs(String token)throws Exception{return request(token,"/api/jobs",false).getJSONArray("jobs");}
 static JSONObject sync(String token,String id)throws Exception{if(!NativePolicy.isJobId(id))throw new IllegalArgumentException("Geçersiz görev");return request(token,"/api/jobs/"+id+"/sync",true);}
 private static JSONObject request(String token,String path,boolean post)throws Exception{
  HttpsURLConnection c=(HttpsURLConnection)new URL(BASE+path).openConnection();if(post)c.setRequestMethod("POST");
  c.setConnectTimeout(10000);c.setReadTimeout(15000);c.setInstanceFollowRedirects(false);c.setUseCaches(false);if(token!=null)c.setRequestProperty("Authorization","Bearer "+token);c.setRequestProperty("Accept","application/json");
  try{int status=c.getResponseCode();if(status==401)throw new AuthException();if(status!=200)throw new IllegalStateException("HTTP "+status);
   try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] buf=new byte[4096];int count;while((count=in.read(buf))!=-1){if(out.size()+count>1024*1024)throw new IllegalStateException("Yanıt büyük");out.write(buf,0,count);}return new JSONObject(new String(out.toByteArray(),StandardCharsets.UTF_8));}
  }finally{c.disconnect();}
 }
}
