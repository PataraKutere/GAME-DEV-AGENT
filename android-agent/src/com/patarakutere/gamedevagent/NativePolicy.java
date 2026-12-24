package com.patarakutere.gamedevagent;
import java.net.URI;
final class NativePolicy {
 private static final String REPO="/PataraKutere/GAME-DEV-AGENT";
 static boolean isTerminal(String s){return "verified".equals(s)||"failed".equals(s)||"cancelled".equals(s);}
 static boolean isActive(String s){return "queued".equals(s)||"dispatching".equals(s)||"dispatched".equals(s)||"running".equals(s)||"static_pass".equals(s);}
 static boolean isJobId(String s){return s!=null&&s.matches("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");}
 private static URI github(String value){
  try{URI u=new URI(value);if(!"https".equals(u.getScheme())||!"github.com".equals(u.getHost())||u.getRawUserInfo()!=null||(u.getPort()!=-1&&u.getPort()!=443)||u.getRawQuery()!=null||u.getRawFragment()!=null)return null;return u;}catch(Exception e){return null;}
 }
 static boolean isDownload(String u){URI uri=github(u);return uri!=null&&uri.getRawPath().matches(REPO+"/releases/download/game-[0-9]{1,20}-[0-9]{1,20}/game-arm64-(?:debug|release)\\.apk");}
 static boolean isArtifact(String u){URI uri=github(u);return uri!=null&&uri.getRawPath().matches(REPO+"/actions/runs/[0-9]{1,20}/artifacts/[0-9]{1,20}");}
 static boolean isRun(String u){URI uri=github(u);return uri!=null&&uri.getRawPath().matches(REPO+"/actions(?:/runs/[0-9]{1,20})?");}
 static boolean isAllowedExternal(String u){return isDownload(u)||isArtifact(u)||isRun(u);}
 static String snapshot(String state,String apk,String artifact){
  if(!"verified".equals(state))return state;
  return state+(isDownload(apk)?":apk":isArtifact(artifact)?":artifact":"");
 }
 static boolean changed(String before,String after){if(after==null||after.equals(before))return false;
  if("verified".equals(after)&&before!=null&&before.startsWith("verified:"))return false;
  if("verified:artifact".equals(after)&&"verified:apk".equals(before))return false;
  return after.startsWith("verified:")||isTerminal(after);}
}
