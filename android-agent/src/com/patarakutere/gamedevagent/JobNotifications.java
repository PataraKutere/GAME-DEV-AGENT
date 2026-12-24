package com.patarakutere.gamedevagent;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobParameters;
import android.app.job.JobService;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;

public class JobNotifications extends JobService {
 private volatile JobParameters active;
 private static final String CHANNEL="gda_jobs";
 @Override public boolean onStartJob(JobParameters p){
  active=p;new Thread(()->{String polledToken=null;try{
   SharedPreferences prefs=AgentSession.preferences(this);if(!prefs.getBoolean("notify",false))return;
   String token=AgentSession.load(this);polledToken=token;if(token==null)return;
   JSONArray jobs=AgentSession.jobs(token);
   if(active==p&&prefs.getBoolean("notify",false)){
    java.util.ArrayList<Integer> candidates=new java.util.ArrayList<>();
    for(int i=0;i<jobs.length();i++){String status=jobs.getJSONObject(i).optString("status");JSONObject row=jobs.getJSONObject(i);if(NativePolicy.isActive(status)||("verified".equals(status)&&"godot".equals(row.optString("engine"))&&!NativePolicy.isDownload(row.optString("apk_url"))&&!NativePolicy.isArtifact(row.optString("artifact_url"))))candidates.add(i);}
    if(!candidates.isEmpty()){int index=candidates.get((int)((System.currentTimeMillis()/900000L)%candidates.size()));try{JSONObject result=AgentSession.sync(token,jobs.getJSONObject(index).optString("id"));JSONObject updated=result.optJSONObject("job");if(updated!=null&&updated.optString("id").equals(jobs.getJSONObject(index).optString("id")))jobs.put(index,updated);}catch(AgentSession.AuthException e){throw e;}catch(Exception ignored){}}
   }
   synchronized(AgentSession.class){
    if(active!=p||!prefs.getBoolean("notify",false)||!token.equals(AgentSession.load(this)))return;
    if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)return;
    NotificationManager manager=getSystemService(NotificationManager.class);if(manager==null||(Build.VERSION.SDK_INT>=24&&!manager.areNotificationsEnabled()))return;
    String last=prefs.getString("seen",null);JSONObject before=last==null?new JSONObject():new JSONObject(last),now=AgentSession.snapshot(jobs);int changes=0;
    java.util.Iterator<String> ids=now.keys();while(ids.hasNext()){String id=ids.next();if(last!=null&&NativePolicy.changed(before.optString(id),now.optString(id)))changes++;}
    if(!prefs.edit().putString("seen",now.toString()).commit())return;
    if(changes>0&&active==p)notifyUpdate(changes);
   }
  }catch(AgentSession.AuthException e){synchronized(AgentSession.class){try{if(active==p&&polledToken!=null&&polledToken.equals(AgentSession.load(this)))AgentSession.disableNotifications(this);}catch(Exception ignored){}}}catch(Exception ignored){}finally{if(active==p){active=null;jobFinished(p,false);}}},"gda-job-check").start();return true;
 }
 private void notifyUpdate(int count){
  NotificationManager manager=getSystemService(NotificationManager.class);if(manager==null||(Build.VERSION.SDK_INT>=24&&!manager.areNotificationsEnabled()))return;
  if(Build.VERSION.SDK_INT>=26)manager.createNotificationChannel(new NotificationChannel(CHANNEL,"Görev sonuçları",NotificationManager.IMPORTANCE_DEFAULT));
  PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,MainActivity.class).setAction(MainActivity.ACTION_RESULTS).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
  Notification.Builder builder=Build.VERSION.SDK_INT>=26?new Notification.Builder(this,CHANNEL):new Notification.Builder(this);
  manager.notify(8001,builder.setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Game Dev Agent").setContentText(count+" görev sonucu güncellendi. Ayrıntı için dokunun.").setContentIntent(open).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE).build());
 }
 @Override public boolean onStopJob(JobParameters p){if(active==p)active=null;return false;}
}
