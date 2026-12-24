package com.patarakutere.gamedevagent;

import android.app.Activity;
import android.app.Instrumentation;
import android.app.NotificationManager;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.Context;
import android.os.Bundle;
import org.json.JSONArray;

/** Test-only APK, never compiled into the production application. */
public final class NotificationScheduleProbe extends Instrumentation {
 @Override public void onCreate(Bundle arguments){super.onCreate(arguments);start();}
 @Override public void onStart(){
  Bundle evidence=new Bundle();
  Context c=getTargetContext();
  try{
   // Isolated emulator only, synthetic token never sent to the network.
   AgentSession.clear(c);
   AgentSession.save(c,"fixture-not-a-real-token");
   AgentSession.NotificationSetup setup=AgentSession.enableNotifications(c,new JSONArray());
   if(setup!=AgentSession.NotificationSetup.READY)throw new AssertionError(setup.name());
   JobScheduler scheduler=c.getSystemService(JobScheduler.class);
   JobInfo job=scheduler.getPendingJob(AgentSession.JOB_ID);
   if(job==null||!job.isPeriodic()||!job.isPersisted()||job.getRequiredNetwork()==null)throw new AssertionError("Missing persisted network job");
   NotificationManager nm=c.getSystemService(NotificationManager.class);
   if(nm.getNotificationChannel(JobNotifications.CHANNEL)==null)throw new AssertionError("Missing task channel");
   if(!AgentSession.restoreNotificationSchedule(c))throw new AssertionError("Schedule reconciliation failed");
   AgentSession.disableNotifications(c);
   if(scheduler.getPendingJob(AgentSession.JOB_ID)!=null)throw new AssertionError("Opt-out did not cancel");
   evidence.putString("stream","PASS notification scheduler accepted persisted network-constrained work and opt-out cancelled it (no real delivery).\n");
   AgentSession.clear(c);
   finish(Activity.RESULT_OK,evidence);
  }catch(Throwable failure){
   evidence.putString("stream","FAIL notification scheduler: "+failure.getClass().getSimpleName()+" "+failure.getMessage()+"\n");
   try{AgentSession.clear(c);}catch(Throwable ignored){}
   finish(Activity.RESULT_CANCELED,evidence);
  }
 }
}
