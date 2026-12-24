package com.patarakutere.gamedevagent;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.zip.*;
import java.util.regex.Pattern;
import java.util.regex.Matcher;

/** Strict parser of the trusted CI artifact contract; never expands ZIP member names into filesystem paths. */
final class PrivateArtifactZip {
 static final long MAX_APK=512L*1024*1024,MAX_ZIP=512L*1024*1024,MAX_DECLARED=1024L*1024*1024;
 static final int MAX_METADATA=64*1024,MAX_ENTRIES=10000;
 static final String APK="game-arm64-debug.apk",HASH=APK+".sha256",SIGNING=APK+".signing.json";
 interface Consent { boolean active(); }
 static final class Metadata { final String certificate,kind,hash,packageName,versionName;final Long versionCode; Metadata(String c,String k,String h,String p,Long v,String n){certificate=c;kind=k;hash=h;packageName=p;versionCode=v;versionName=n;} }
 private static void ensure(Consent consent)throws IOException{if(!consent.active()||Thread.currentThread().isInterrupted())throw new IOException("İşlem iptal edildi");}
 private static String safeName(ZipEntry entry)throws IOException{
  String raw=entry.getName();
  if(raw==null||raw.isEmpty()||raw.length()>1024||raw.startsWith("/")||raw.indexOf('\\')>=0||raw.indexOf(':')>=0)throw new IOException("Geçersiz arşiv yolu");
  for(int i=0;i<raw.length();i++){char c=raw.charAt(i);if(c<32||c==127)throw new IOException("Geçersiz arşiv yolu");}
  String name=entry.isDirectory()?raw.substring(0,raw.length()-1):raw;
  for(String part:name.split("/",-1))if(part.isEmpty()||part.equals(".")||part.equals(".."))throw new IOException("Arşiv yolu dışına çıkış engellendi");
  return name;
 }
 private static boolean candidateName(String name){
  String base=name.substring(name.lastIndexOf('/')+1).toLowerCase(Locale.ROOT);
  return base.equals(APK)||base.equals(HASH)||base.equals(SIGNING)||base.equals("game-arm64-release.apk")||base.equals("game-arm64-release.apk.sha256")||base.equals("game-arm64-release.apk.signing.json");
 }
 static long copyBounded(InputStream in,OutputStream out,long limit,Consent consent)throws IOException{
  byte[] buf=new byte[32768];long total=0;int n;
  while((n=in.read(buf))!=-1){ensure(consent);if(n==0)continue;if(total>limit-n)throw new IOException("Dosya boyut sınırı");total+=n;out.write(buf,0,n);}
  return total;
 }
 private static String hex(byte[] bytes){StringBuilder s=new StringBuilder(64);for(byte b:bytes)s.append(String.format(Locale.ROOT,"%02x",b&255));return s.toString();}
 private static long readEntry(ZipFile zip,ZipEntry entry,OutputStream dest,long limit,MessageDigest digest,Consent consent)throws IOException{
  CRC32 crc=new CRC32();long total=0;
  try(InputStream input=zip.getInputStream(entry)){
   byte[] buf=new byte[32768];int n;
   while((n=input.read(buf))!=-1){ensure(consent);if(n==0)continue;if(total>limit-n||total>entry.getSize()-n)throw new IOException("Arşiv girdisi boyut sınırı");total+=n;crc.update(buf,0,n);if(digest!=null)digest.update(buf,0,n);dest.write(buf,0,n);}
  }
  if(total!=entry.getSize()||crc.getValue()!=entry.getCrc())throw new IOException("Arşiv girdisi bozuk veya eksik");
  return total;
 }
 private static String readText(ZipFile zip,ZipEntry entry,Consent consent)throws IOException{
  ByteArrayOutputStream out=new ByteArrayOutputStream();
  readEntry(zip,entry,out,MAX_METADATA,null,consent);
  return new String(out.toByteArray(),StandardCharsets.UTF_8);
 }
 // The CI metadata is a small flat JSON object, with printable ASCII string values
 // and a literal false device_install_verified. Reject escapes, duplicate keys,
 // unknown fields, incorrect value types, and trailing data rather than using a lenient parser.
 private static final Pattern FIELD=Pattern.compile("\\s*\"([a-z_0-9]+)\"\\s*:\\s*(\"[A-Za-z0-9 _.;:/-]*\"|false|[0-9]+|\\{[^{}]*\\})\\s*");
 static Metadata metadata(String json,String hash){
  if(json==null||hash==null||!NativePolicy.isFingerprint(hash))throw new SecurityException("APK doğrulama bilgisi eksik");
  Map<String,String> fields=parseObject(json,Arrays.asList("signing","certificate_sha256","apk_sha256","pre_resign_apk_sha256","source_apk_sha256","update_compatibility","device_install_verified","identity","package_name","version_code","version_name"));
  if(fields.containsKey("identity")){
   if(fields.containsKey("package_name")||fields.containsKey("version_code")||fields.containsKey("version_name"))throw new SecurityException("Tekrarlanan paket bilgisi");
   Map<String,String> identity=parseObject(fields.get("identity"),Arrays.asList("package","version_code","version_name"));
   if(identity.size()!=3)throw new SecurityException("Paket bilgisi eksik");
   fields.put("package_name",identity.get("package"));fields.put("version_code",identity.get("version_code"));fields.put("version_name",identity.get("version_name"));
  }
  String signing=stringField(fields,"signing"),cert=stringField(fields,"certificate_sha256"),compat=stringField(fields,"update_compatibility");
  if(!"debug-test".equals(signing)||!NativePolicy.isFingerprint(cert)||compat.isEmpty()||compat.length()>256||!"false".equals(fields.get("device_install_verified")))throw new SecurityException("Özel arşiv test imzası doğrulanamadı");
  if(fields.containsKey("apk_sha256")&&!hash.equalsIgnoreCase(stringField(fields,"apk_sha256")))throw new SecurityException("İmza bildirimi APK hash eşleşmiyor");
  for(String key:Arrays.asList("pre_resign_apk_sha256","source_apk_sha256"))if(fields.containsKey(key)&&!NativePolicy.isFingerprint(stringField(fields,key)))throw new SecurityException("Kaynak APK hash geçersiz");
  String pkg=fields.containsKey("package_name")?stringField(fields,"package_name"):null,name=fields.containsKey("version_name")?stringField(fields,"version_name"):null;
  Long version=null;if(fields.containsKey("version_code")){String v=fields.get("version_code");try{if(!v.matches("[1-9][0-9]{0,18}"))throw new NumberFormatException();version=Long.valueOf(v);}catch(NumberFormatException e){throw new SecurityException("Sürüm kodu geçersiz");}}
  validatePackageMetadata(pkg,version,name);
  return new Metadata(cert.toLowerCase(Locale.ROOT),signing,hash.toLowerCase(Locale.ROOT),pkg,version,name);
 }
 private static Map<String,String> parseObject(String json,List<String> allowed){
  String text=json.trim();if(!text.startsWith("{")||!text.endsWith("}"))throw new SecurityException("İmza bilgisi geçersiz");
  String inner=text.substring(1,text.length()-1);int offset=0;Map<String,String> fields=new HashMap<>();
  while(offset<inner.length()){
   Matcher m=FIELD.matcher(inner);m.region(offset,inner.length());if(!m.lookingAt())throw new SecurityException("İmza bilgisi geçersiz");
   String key=m.group(1),value=m.group(2);if(fields.put(key,value)!=null)throw new SecurityException("Tekrarlanan imza bilgisi");
   if(!allowed.contains(key))throw new SecurityException("Bilinmeyen imza bilgisi");
   offset=m.end();if(offset==inner.length())break;
   if(inner.charAt(offset++)!=','||offset==inner.length())throw new SecurityException("İmza bilgisi geçersiz");
  }return fields;
 }
 static void validatePackageMetadata(String pkg,Long version,String name){
  if(pkg!=null&&(pkg.length()>255||!pkg.matches("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+")))throw new SecurityException("Paket adı geçersiz");
  if(version!=null&&version<=0)throw new SecurityException("Sürüm kodu geçersiz");
  if(name!=null&&(name.isEmpty()||name.length()>128))throw new SecurityException("Sürüm adı geçersiz");
 }
 private static String stringField(Map<String,String> fields,String name){String value=fields.get(name);if(value==null||!value.startsWith("\"")||!value.endsWith("\""))throw new SecurityException("İmza alanı eksik veya geçersiz");return value.substring(1,value.length()-1);}
 static Metadata extract(File archive,File output,Consent consent)throws Exception{return extract(archive,output,consent,false);}
 static Metadata extract(File archive,File output,Consent consent,boolean recovery)throws Exception{
  String prefix=recovery?"game/":"";
  ensure(consent);if(archive.length()<=0||archive.length()>MAX_ZIP)throw new IOException("Arşiv boyut sınırı");
  if(output.exists())throw new IOException("APK geçici dosyası zaten var");
  boolean success=false,created=false;
  try(ZipFile zip=new ZipFile(archive)){
   Set<String> seen=new HashSet<>();Map<String,ZipEntry> wanted=new HashMap<>();long declared=0;int count=0;
   Enumeration<? extends ZipEntry> members=zip.entries();
   while(members.hasMoreElements()){
    ensure(consent);ZipEntry e=members.nextElement();String name=safeName(e);
    if(++count>MAX_ENTRIES||!seen.add(name.toLowerCase(Locale.ROOT)))throw new IOException("Arşiv girdisi tekrarı veya sayısı geçersiz");
    long size=e.getSize(),compressed=e.getCompressedSize();
    if(size<0||size>MAX_APK||compressed<0||compressed>MAX_ZIP||declared>MAX_DECLARED-size)throw new IOException("Arşiv açılım boyutu sınırı");
    declared+=size;
    if(candidateName(name)){
     if(e.isDirectory()||!(name.equals(prefix+APK)||name.equals(prefix+HASH)||name.equals(prefix+SIGNING))||size==0)throw new IOException("Beklenmeyen APK arşiv üyesi");
     if(!name.equals(prefix+APK)&&size>MAX_METADATA)throw new IOException("APK doğrulama bilgisi boyut sınırı");
     wanted.put(name.substring(prefix.length()),e);
    }
   }
   if(wanted.size()!=3)throw new IOException("Arşiv APK veya doğrulama dosyası eksik");
   String hash=NativePolicy.expectedHash(readText(zip,wanted.get(HASH),consent),APK);
   Metadata meta=metadata(readText(zip,wanted.get(SIGNING),consent),hash);
   MessageDigest digest=MessageDigest.getInstance("SHA-256");
   if(!output.createNewFile())throw new IOException("APK geçici dosyası açılamadı");
   created=true;
   try(OutputStream out=new FileOutputStream(output)){if(readEntry(zip,wanted.get(APK),out,MAX_APK,digest,consent)==0)throw new IOException("Boş APK");}
   if(!meta.hash.equals(hex(digest.digest())))throw new SecurityException("Özel APK SHA256 eşleşmiyor");
   ensure(consent);success=true;return meta;
  }finally{if(created&&!success)output.delete();}
 }
}
