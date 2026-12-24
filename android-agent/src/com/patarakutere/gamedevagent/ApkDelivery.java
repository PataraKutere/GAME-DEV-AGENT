package com.patarakutere.gamedevagent;

import android.content.Context;
import android.content.pm.*;
import android.os.Build;
import java.io.*;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

/** Only explicit foreground requests are handled; no panel token is sent to GitHub. */
final class ApkDelivery {
 private static final long MAX_APK=512L*1024*1024;
 private static final int MAX_METADATA=64*1024;
 interface Consent { boolean active(); }
 static final class Result {
  final File file; final String packageName,certificate,signing,diagnostic; final long version;
  Result(File f,String p,String c,String s,long v,String d){file=f;packageName=p;certificate=c;signing=s;version=v;diagnostic=d;}
 }
 static File directory(Context c)throws IOException{
  File d=new File(c.getCacheDir(),"verified-apks");
  if(!d.isDirectory()&&!d.mkdirs())throw new IOException("APK klasörü açılamadı");return d;
 }
 static void purge(Context c){
  try{File[] files=directory(c).listFiles();if(files!=null)for(File f:files){String name=f.getName();if(NativePolicy.isCacheName(name)||name.endsWith(".part")||name.endsWith(".zip.part"))f.delete();}}catch(IOException ignored){}
 }
 private static void ensure(Consent consent)throws IOException{if(!consent.active()||Thread.currentThread().isInterrupted())throw new IOException("İşlem iptal edildi");}
 private static HttpsURLConnection open(String url)throws Exception{
  if(!NativePolicy.isReleaseAsset(url))throw new SecurityException("APK bağlantısı geçersiz");
  String current=url;
  for(int i=0;i<5;i++){
   HttpsURLConnection c=(HttpsURLConnection)new URL(current).openConnection();
   c.setInstanceFollowRedirects(false);c.setUseCaches(false);c.setConnectTimeout(15000);c.setReadTimeout(20000);
   c.setRequestProperty("Accept","application/octet-stream");c.setRequestProperty("User-Agent","GameDevAgent-Android");
   int status=c.getResponseCode();
   if(status==200)return c;
   String location=c.getHeaderField("Location");c.disconnect();
   if(status!=301&&status!=302&&status!=303&&status!=307&&status!=308)throw new IOException("GitHub HTTP "+status);
   if(location==null)throw new IOException("GitHub yönlendirmesi eksik");
   String next=new URI(current).resolve(location).toString();if(!NativePolicy.isReleaseAsset(next)&&!NativePolicy.isAssetRedirect(next))throw new SecurityException("Güvenilmeyen yönlendirme");
   current=next;
  }
  throw new IOException("GitHub yönlendirme sınırı");
 }
 private static String readText(String url,Consent consent)throws Exception{
  HttpsURLConnection c=open(url);
  try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
   byte[] buf=new byte[4096];int n;while((n=in.read(buf))!=-1){ensure(consent);if(out.size()+n>MAX_METADATA)throw new IOException("APK manifest boyutu geçersiz");out.write(buf,0,n);}return new String(out.toByteArray(),StandardCharsets.UTF_8);
  }finally{c.disconnect();}
 }
 private static String hex(byte[] bytes){StringBuilder s=new StringBuilder(64);for(byte b:bytes)s.append(String.format(Locale.ROOT,"%02x",b&255));return s.toString();}
 static String signingCertificate(PackageInfo info)throws Exception{
  Signature[] list;
  if(Build.VERSION.SDK_INT>=28){if(info.signingInfo==null||info.signingInfo.hasMultipleSigners())throw new SecurityException("Tek APK imzası doğrulanamadı");list=info.signingInfo.getApkContentsSigners();}
  else list=info.signatures;
  if(list==null||list.length!=1)throw new SecurityException("APK sertifikası eksik veya birden fazla");
  return hex(MessageDigest.getInstance("SHA-256").digest(list[0].toByteArray()));
 }
 private static int flags(){return Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;}
 private static long version(PackageInfo info){return Build.VERSION.SDK_INT>=28?info.getLongVersionCode():info.versionCode;}
 static Result download(Context context,String url,Consent consent)throws Exception{
  if(!NativePolicy.isDownload(url))throw new SecurityException("Doğrulanmış APK bağlantısı yok");
  ensure(consent);String name=url.substring(url.lastIndexOf('/')+1);
  String expected=NativePolicy.expectedHash(readText(url+".sha256",consent),name);
  JSONObject signing=new JSONObject(readText(url+".signing.json",consent));
  String cert=signing.optString("certificate_sha256"),kind=signing.optString("signing");
  if(expected==null||!NativePolicy.isFingerprint(cert)||kind.isEmpty())throw new SecurityException("APK hash veya imza bildirimi eksik");
  boolean release=name.endsWith("-release.apk");
  if((release&&!"configured-stable-key".equals(kind))||(!release&&!"debug-test".equals(kind)))throw new SecurityException("Release imza bildirimi doğrulanmadı");
  if(signing.has("apk_sha256")&&(!NativePolicy.isFingerprint(signing.optString("apk_sha256"))||!expected.equalsIgnoreCase(signing.optString("apk_sha256"))))throw new SecurityException("İmza bildirimi APK hash eşleşmiyor");
  for(String key:new String[]{"pre_resign_apk_sha256","source_apk_sha256"})if(signing.has(key)&&!NativePolicy.isFingerprint(signing.optString(key)))throw new SecurityException("Kaynak APK hash geçersiz");
  JSONObject identity=signing.has("identity")?signing.getJSONObject("identity"):signing;
  if(identity!=signing&&(signing.has("package_name")||signing.has("version_code")||signing.has("version_name")))throw new SecurityException("Tekrarlanan paket bilgisi");
  String pkg=identity.has("package")?identity.getString("package"):identity.has("package_name")?identity.getString("package_name"):null,verName=identity.has("version_name")?identity.getString("version_name"):null;
  Long verCode=null;if(identity.has("version_code")){Object raw=identity.get("version_code");if(!(raw instanceof Integer)&&!(raw instanceof Long))throw new SecurityException("Sürüm kodu geçersiz");verCode=((Number)raw).longValue();}
  if(identity!=signing&&(pkg==null||verName==null||verCode==null))throw new SecurityException("Paket bilgisi eksik");
  PrivateArtifactZip.validatePackageMetadata(pkg,verCode,verName);
  ensure(consent);File dir=directory(context);String id=UUID.randomUUID().toString();File part=new File(dir,id+".part"),target=new File(dir,id+".apk");
  boolean success=false;
  try{
   MessageDigest sha=MessageDigest.getInstance("SHA-256");long total=0;
   HttpsURLConnection c=open(url);
   try(InputStream in=c.getInputStream();FileOutputStream out=new FileOutputStream(part)){
    byte[] buf=new byte[32768];int n;while((n=in.read(buf))!=-1){ensure(consent);total+=n;if(total>MAX_APK)throw new IOException("APK boyut sınırı");sha.update(buf,0,n);out.write(buf,0,n);}
   }finally{c.disconnect();}
   if(total==0||!expected.equals(hex(sha.digest())))throw new SecurityException("APK SHA256 eşleşmiyor");
   if(!part.renameTo(target))throw new IOException("APK dosyası kaydedilemedi");
   Result result=verify(context,target,cert,kind,pkg,verCode,verName,consent);success=true;return result;
  }finally{part.delete();if(!success)target.delete();}
 }
 private static HttpsURLConnection openArchive(String path,String token)throws Exception{
  if(token==null||token.isEmpty()||token.length()>4096||token.indexOf('\r')>=0||token.indexOf('\n')>=0)throw new SecurityException("Özel arşiv oturumu geçersiz");
  HttpsURLConnection c=(HttpsURLConnection)new URL(AgentSession.BASE+path).openConnection();
  c.setInstanceFollowRedirects(false);c.setUseCaches(false);c.setConnectTimeout(15000);c.setReadTimeout(20000);
  c.setRequestProperty("Authorization","Bearer "+token);c.setRequestProperty("Accept","application/zip");c.setRequestProperty("Accept-Encoding","identity");
  int status=c.getResponseCode();if(status!=200){c.disconnect();if(status==401)throw new AgentSession.AuthException();throw new IOException("Özel arşiv HTTP "+status);}
  String type=c.getContentType();if(type==null||!type.toLowerCase(Locale.ROOT).split(";",2)[0].trim().equals("application/zip")){c.disconnect();throw new SecurityException("Özel arşiv içerik türü geçersiz");}
  long size=NativePolicy.verifiedArchiveLength(c.getHeaderField("X-GDA-Artifact-Bytes"),Build.VERSION.SDK_INT>=24?c.getContentLengthLong():c.getContentLength());if(size<=0){c.disconnect();throw new IOException("Arşiv boyut sınırı");}
  return c;
 }
 static Result downloadPrivate(Context context,String job,String apkHash,long apkBytes,long attempt,String token,Consent consent)throws Exception{
  if(!NativePolicy.isJobId(job)||!NativePolicy.isFingerprint(apkHash)||apkBytes<=0||apkBytes>MAX_APK||attempt<1||attempt>10000)throw new SecurityException("Özel arşiv D1 doğrulaması eksik");
  return downloadArchive(context,"/api/jobs/"+job+"/artifact-download",token,apkHash,null,apkBytes,0,attempt,consent);
 }
 static Result downloadAcceptance(Context context,String run,String artifact,String apkHash,long apkBytes,String archiveHash,long archiveBytes,String token,Consent consent)throws Exception{
  if(!NativePolicy.isAcceptanceArtifact(run,artifact)||!NativePolicy.isFingerprint(apkHash)||!NativePolicy.isFingerprint(archiveHash)||apkBytes<=0||apkBytes>MAX_APK||archiveBytes<=0||archiveBytes>PrivateArtifactZip.MAX_ZIP)throw new SecurityException("Kabul APK kimliği veya doğrulama bilgisi geçersiz");
  return downloadArchive(context,"/api/acceptance-apks/"+run+"/artifact-download",token,apkHash,archiveHash,apkBytes,archiveBytes,0,consent);
 }
 private static Result downloadArchive(Context context,String path,String token,String apkHash,String archiveHash,long apkBytes,long archiveBytes,long runAttempt,Consent consent)throws Exception{
  ensure(consent);File dir=directory(context);String id=UUID.randomUUID().toString();File archive=new File(dir,id+".zip.part"),part=new File(dir,id+".part"),target=new File(dir,id+".apk");boolean success=false;
  try{
   HttpsURLConnection c=openArchive(path,token);
   try{
    long expected=NativePolicy.verifiedArchiveLength(c.getHeaderField("X-GDA-Artifact-Bytes"),Build.VERSION.SDK_INT>=24?c.getContentLengthLong():c.getContentLength());if(expected<=0)throw new SecurityException("Arşiv boyut bildirimi değişti");
    String transportHash=c.getHeaderField("X-GDA-Artifact-Sha256");
    if(!NativePolicy.isFingerprint(transportHash)||!apkHash.equalsIgnoreCase(c.getHeaderField("X-GDA-APK-Sha256"))||!Long.toString(apkBytes).equals(c.getHeaderField("X-GDA-APK-Bytes"))||(runAttempt>0&&!Long.toString(runAttempt).equals(c.getHeaderField("X-GDA-Run-Attempt")))||(archiveHash!=null&&(!archiveHash.equalsIgnoreCase(transportHash)||archiveBytes!=expected)))throw new SecurityException("APK D1 doğrulama kaydı veya arşiv bildirimi değişti");
    MessageDigest digest=MessageDigest.getInstance("SHA-256");
    try(InputStream in=c.getInputStream();FileOutputStream file=new FileOutputStream(archive);java.security.DigestOutputStream out=new java.security.DigestOutputStream(file,digest)){
     long received=PrivateArtifactZip.copyBounded(in,out,expected,consent::active);if(received!=expected)throw new IOException("Özel arşiv boyutu eksik veya farklı");
    }
    if(!transportHash.equalsIgnoreCase(hex(digest.digest())))throw new SecurityException("Arşiv SHA256 eşleşmiyor");
   }finally{c.disconnect();}
   PrivateArtifactZip.Metadata meta=PrivateArtifactZip.extract(archive,part,consent::active,path.equals("/api/acceptance-apks/51676401929/artifact-download"));
   if(apkHash!=null&&(!apkHash.equalsIgnoreCase(meta.hash)||apkBytes!=part.length()))throw new SecurityException("APK D1 yeşil kapısı SHA256 veya boyut eşleşmiyor");
   if(!part.renameTo(target))throw new IOException("APK dosyası kaydedilemedi");
   Result result=verify(context,target,meta.certificate,meta.kind,meta.packageName,meta.versionCode,meta.versionName,consent);success=true;return result;
  }finally{archive.delete();part.delete();if(!success)target.delete();}
 }
 private static Result verify(Context context,File target,String cert,String kind,String pkg,Long verCode,String verName,Consent consent)throws Exception{
   PackageManager pm=context.getPackageManager();PackageInfo archive=pm.getPackageArchiveInfo(target.getAbsolutePath(),flags());
   if(archive==null||archive.applicationInfo==null)throw new SecurityException("Android APK paketini okuyamadı");
   if((pkg!=null&&!pkg.equals(archive.packageName))||(verCode!=null&&verCode.longValue()!=version(archive))||(verName!=null&&!verName.equals(archive.versionName)))throw new SecurityException("APK paket veya sürüm bilgisi bildirime uymuyor");
   if(context.getPackageName().equals(archive.packageName)||"com.patarakutere.gamedevagent".equals(archive.packageName)||"com.patarakutere.demirgame".equals(archive.packageName)||"com.patarakutere.demirgame.test".equals(archive.packageName))throw new SecurityException("Oyun sonucu uygulama ajanını güncelleyemez");
   String actual=signingCertificate(archive);
   if(!actual.equalsIgnoreCase(cert))throw new SecurityException("APK sertifikası bildirime uymuyor");
   if(Build.VERSION.SDK_INT>=24&&archive.applicationInfo.minSdkVersion>Build.VERSION.SDK_INT)throw new SecurityException("Bu Android sürümü APK için desteklenmiyor");
   String diagnostic=installedCompatibility(context,archive.packageName,actual,version(archive));
   ensure(consent);return new Result(target,archive.packageName,actual,kind,version(archive),diagnostic);
 }
 /** Re-check installed package at the moment of opening the installer as it may have changed since download. */
 static String installedCompatibility(Context context,String packageName,String certificate,long candidateVersion)throws Exception{
   try{
    PackageInfo prior=context.getPackageManager().getPackageInfo(packageName,flags());
    if(!certificate.equalsIgnoreCase(signingCertificate(prior)))throw new SecurityException("Kurulu uygulamanın imzası farklı; mevcut veriyi korumak için işlem durduruldu.");
    if(candidateVersion<version(prior))throw new SecurityException("Kurulu sürüm daha yeni; geri yükleme yapılmadı.");
    return "Görünür kurulu paket ile sertifika eşleşiyor; yükleme sonucunu Android doğrular.";
   }catch(PackageManager.NameNotFoundException ignored){
    return "Önceki paket görünür değil; güncelleme uyumluluğunu Android yükleyicisi denetleyecek.";
   }

 }
}
