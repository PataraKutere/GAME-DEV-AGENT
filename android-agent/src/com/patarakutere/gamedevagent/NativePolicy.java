package com.patarakutere.gamedevagent;
import java.net.URI;
final class NativePolicy {
 private static final String REPO="/PataraKutere/GAME-DEV-AGENT";
 static boolean isTerminal(String s){return "verified".equals(s)||"failed".equals(s)||"cancelled".equals(s);}
 static boolean isActive(String s){return "queued".equals(s)||"dispatching".equals(s)||"dispatched".equals(s)||"running".equals(s)||"static_pass".equals(s);}
 static boolean isGateReady(boolean gate,String engine,String state,String hash,long bytes,long attempt,String run,String artifact){
  return gate&&"godot".equals(engine)&&"verified".equals(state)&&isFingerprint(hash)&&bytes>0&&bytes<=512L*1024*1024&&attempt>0&&attempt<=10000&&isRun(run)&&isArtifact(artifact)&&artifact.startsWith(run+"/artifacts/");
 }
 static boolean isQuotaPaused(String s){return "waiting_quota".equals(s);}
 static boolean isVerifiedDownload(String s,String apk,String artifact){return "verified".equals(s)&&(isDownload(apk)||isArtifact(artifact));}
 static boolean shouldSync(String s,String engine,String apk,String artifact){return isActive(s)||("verified".equals(s)&&"godot".equals(engine)&&!isDownload(apk)&&!isArtifact(artifact));}
 static boolean isAgentVersion(String value){return value!=null&&value.length()<=40&&value.matches("[0-9]+\\.[0-9]+\\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?");}
 static String compact(String value,int max){String clean=value==null?"":value.replaceAll("[\\p{Cc}\\p{Cf}\\s]+"," ").trim();if(clean.length()<=max)return clean;int end=max;while(end>0&&Character.isHighSurrogate(clean.charAt(end-1)))end--;return clean.substring(0,end)+"…";}
 static String resultLabel(String idea,String project,String created,String kind,String id){
  String title=compact(idea,90);if(title.isEmpty())title="Görev "+(isJobId(id)?id.substring(0,8):"");
  String projectName=compact(project,35),date=compact(created,20);
  return title+"\n"+(projectName.isEmpty()?"":projectName+" · ")+kind+(date.isEmpty()?"":" · "+date);
 }
 static String apkTitle(String idea,String id){
  String title=compact(idea==null?"":idea.replaceAll("(?i)[a-f0-9]{64}","…"),90);
  return title.isEmpty()?(isJobId(id)?"Görev "+id.substring(0,8):"APK"):title;
 }
 // Use server timestamps for ordering, not a fabricated local date. Accept only canonical
 // date/time shapes; do not display arbitrary user-controlled strings from a timestamp.
 static String apkDateKey(String value){
  if(value==null)return "";
  java.util.regex.Matcher m=java.util.regex.Pattern.compile("([0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01]))(?:[ T]([01][0-9]|2[0-3]):([0-5][0-9])(?::([0-5][0-9])(?:[.]([0-9]{1,9}))?)?Z?)?").matcher(value);
  if(!m.matches())return "";
  String fractional=m.group(5)==null?"":m.group(5);
  return m.group(1)+"T"+(m.group(2)==null?"00":m.group(2))+":"+(m.group(3)==null?"00":m.group(3))+":"+(m.group(4)==null?"00":m.group(4))+"."+(fractional+"000000000").substring(0,9);
 }
 static String apkDate(String value){
  String key=apkDateKey(value);if(key.isEmpty())return "Tarih belirtilmedi";
  return key.substring(8,10)+"."+key.substring(5,7)+"."+key.substring(0,4);
 }
 static String apkSize(long bytes){
  if(bytes<=0)return "Boyut belirtilmedi";
  if(bytes<1000)return bytes+" B";
  if(bytes<1000000)return String.format(java.util.Locale.forLanguageTag("tr-TR"),"%.1f KB",bytes/1000.0);
  return String.format(java.util.Locale.forLanguageTag("tr-TR"),"%.1f MB",bytes/1000000.0);
 }
 static boolean isRecoveryRun(String run){return "51676401929".equals(run);}
 static boolean isAcceptanceRun(String run){return "51589728319".equals(run)||isRecoveryRun(run);}
 static boolean isAcceptanceArtifact(String run,String url){return isAcceptanceRun(run)&&("https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/"+run+"/artifacts/"+(isRecoveryRun(run)?"17805665188":"17768779260")).equals(url);}
 // Strict same-origin navigation command; no JS bridge, no arbitrary URL.
 static String nativeApkTarget(String value){
  try{URI u=new URI(value);if(!"https".equals(u.getScheme())||!"game-dev-agent.28berat28.workers.dev".equals(u.getHost())||u.getRawUserInfo()!=null||(u.getPort()!=-1&&u.getPort()!=443)||u.getRawQuery()!=null||u.getRawFragment()!=null)return null;
   String p=u.getRawPath();if(p==null)return null;
   String job="/native/apk/job/",acceptance="/native/apk/acceptance/";
   if(p.startsWith(job)&&isJobId(p.substring(job.length())))return "job:"+p.substring(job.length());
   if(p.startsWith(acceptance)&&isAcceptanceRun(p.substring(acceptance.length())))return "acceptance:"+p.substring(acceptance.length());
   return null;
  }catch(Exception e){return null;}
 }
 static long verifiedArchiveLength(String declared,long transport){
  if(declared==null||!declared.matches("[1-9][0-9]{0,9}"))return -1;
  try{long n=Long.parseLong(declared);return n<=512L*1024*1024&&(transport==-1||transport==n)?n:-1;}catch(NumberFormatException e){return -1;}
 }
 static boolean isJobId(String s){return s!=null&&s.matches("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");}
 private static URI github(String value){
  try{URI u=new URI(value);if(!"https".equals(u.getScheme())||!"github.com".equals(u.getHost())||u.getRawUserInfo()!=null||(u.getPort()!=-1&&u.getPort()!=443)||u.getRawQuery()!=null||u.getRawFragment()!=null)return null;return u;}catch(Exception e){return null;}
 }
 static boolean isDownload(String u){URI uri=github(u);return uri!=null&&uri.getRawPath().matches(REPO+"/releases/download/game-[0-9]{1,20}-[0-9]{1,20}/game-arm64-(?:debug|release)\\.apk");}
 static boolean isReleaseAsset(String u){
  if(isDownload(u))return true;
  if(u!=null&&u.endsWith(".sha256"))return isDownload(u.substring(0,u.length()-7));
  if(u!=null&&u.endsWith(".signing.json"))return isDownload(u.substring(0,u.length()-13));
  return false;
 }
 static boolean isAssetRedirect(String value){
  try{URI u=new URI(value);String host=u.getHost();return "https".equals(u.getScheme())&&u.getRawUserInfo()==null&&(u.getPort()==-1||u.getPort()==443)&&u.getRawFragment()==null&&("release-assets.githubusercontent.com".equals(host)||"objects.githubusercontent.com".equals(host));}catch(Exception e){return false;}
 }
 static boolean isFingerprint(String s){return s!=null&&s.matches("[0-9a-fA-F]{64}");}
 static String expectedHash(String line,String filename){
  if(line==null||filename==null)return null;
  String[] pieces=line.trim().split("\\s+",2);
  return pieces.length==2&&isFingerprint(pieces[0])&&(filename.equals(pieces[1])||("*"+filename).equals(pieces[1]))?pieces[0].toLowerCase(java.util.Locale.ROOT):null;
 }
 static boolean isCacheName(String name){return name!=null&&name.matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\\.apk");}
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
  return after.startsWith("verified:")||isTerminal(after)||isQuotaPaused(after);}
}
