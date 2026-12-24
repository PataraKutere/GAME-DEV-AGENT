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
  try{File[] files=directory(c).listFiles();if(files!=null)for(File f:files){String name=f.getName();if(NativePolicy.isCacheName(name)||name.endsWith(".part"))f.delete();}}catch(IOException ignored){}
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
   PackageManager pm=context.getPackageManager();PackageInfo archive=pm.getPackageArchiveInfo(target.getAbsolutePath(),flags());
   if(archive==null||archive.applicationInfo==null)throw new SecurityException("Android APK paketini okuyamadı");
   if(context.getPackageName().equals(archive.packageName))throw new SecurityException("Oyun sonucu uygulama ajanını güncelleyemez");
   String actual=signingCertificate(archive);
   if(!actual.equalsIgnoreCase(cert))throw new SecurityException("APK sertifikası bildirime uymuyor");
   if(Build.VERSION.SDK_INT>=24&&archive.applicationInfo.minSdkVersion>Build.VERSION.SDK_INT)throw new SecurityException("Bu Android sürümü APK için desteklenmiyor");
   String diagnostic="Önceki paket görünür değil; güncelleme uyumluluğunu Android yükleyicisi denetleyecek.";
   try{
    PackageInfo prior=pm.getPackageInfo(archive.packageName,flags());
    if(!actual.equalsIgnoreCase(signingCertificate(prior)))throw new SecurityException("Kurulu uygulamanın imzası farklı; mevcut veriyi korumak için işlem durduruldu.");
    if(version(archive)<version(prior))throw new SecurityException("Kurulu sürüm daha yeni; geri yükleme yapılmadı.");
    diagnostic="Görünür kurulu paket ile sertifika eşleşiyor; yükleme sonucunu Android doğrular.";
   }catch(PackageManager.NameNotFoundException ignored){}
   ensure(consent);success=true;return new Result(target,archive.packageName,actual,kind,version(archive),diagnostic);
  }finally{part.delete();if(!success)target.delete();}
 }
}
