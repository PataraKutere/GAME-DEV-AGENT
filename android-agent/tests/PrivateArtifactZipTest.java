package com.patarakutere.gamedevagent;
import java.io.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.zip.*;
public class PrivateArtifactZipTest {
 private static int passes=0;
 private static final byte[] APK="test-only mock APK bytes".getBytes(StandardCharsets.UTF_8);
 private static final String CERT="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
 private static final String NAME=PrivateArtifactZip.APK,HASH=PrivateArtifactZip.HASH,SIGN=PrivateArtifactZip.SIGNING;
 static void check(boolean ok){if(!ok)throw new AssertionError("Assertion "+(passes+1));passes++;}
 private static byte[] bytes(String text){return text.getBytes(StandardCharsets.UTF_8);}
 private static String sha()throws Exception{StringBuilder s=new StringBuilder();for(byte b:MessageDigest.getInstance("SHA-256").digest(APK))s.append(String.format(Locale.ROOT,"%02x",b&255));return s.toString();}
 private static String meta(String hash,boolean includeHash){return "{\"signing\":\"debug-test\", \"certificate_sha256\":\""+CERT+"\","+(includeHash?"\"apk_sha256\":\""+hash+"\",":"")+"\"update_compatibility\":\"requires matching previous certificate\",\"device_install_verified\":false}\n";}
 private static Map<String,byte[]> members()throws Exception{
  Map<String,byte[]> files=new LinkedHashMap<>();
  files.put("project.godot",bytes("source ignored"));files.put("src/main.gd",bytes("ignored"));
  files.put(NAME,APK);files.put(HASH,bytes(sha()+"  "+NAME+"\n"));files.put(SIGN,bytes(meta(sha(),true)));return files;
 }
 private static void writeZip(Path file,Map<String,byte[]> files)throws Exception{
  try(ZipOutputStream z=new ZipOutputStream(Files.newOutputStream(file))){for(Map.Entry<String,byte[]> f:files.entrySet()){z.putNextEntry(new ZipEntry(f.getKey()));z.write(f.getValue());z.closeEntry();}}
 }
 private static void reject(Path folder,Map<String,byte[]> files)throws Exception{
  Path z=folder.resolve(UUID.randomUUID()+".zip"),out=folder.resolve(UUID.randomUUID()+".apk");
  writeZip(z,files);boolean denied=false;
  try{PrivateArtifactZip.extract(z.toFile(),out.toFile(),()->true);}catch(IOException|SecurityException e){denied=true;}
  check(denied);check(!Files.exists(out));
 }
 public static void main(String[] args)throws Exception{
  Path dir=Files.createTempDirectory("gda-zip-");
  try{
   Path z=dir.resolve("fixture.zip"),out=dir.resolve("fixture.apk");
   writeZip(z,members());PrivateArtifactZip.Metadata m=PrivateArtifactZip.extract(z.toFile(),out.toFile(),()->true);
   check(Arrays.equals(APK,Files.readAllBytes(out)));check(m.certificate.equals(CERT));check(m.kind.equals("debug-test"));check(m.hash.equals(sha()));
   Map<String,byte[]> legacy=members();legacy.put(SIGN,bytes(meta(sha(),false)));writeZip(z,legacy);Path old=dir.resolve("legacy.apk");check(PrivateArtifactZip.extract(z.toFile(),old.toFile(),()->true).hash.equals(sha()));
   Map<String,byte[]> f=members();String nested=meta(sha(),true).trim().replaceFirst("}$",",\"identity\":{\"package\":\"com.example.game\",\"version_code\":2,\"version_name\":\"1.2.0\"}}");
   f.put(SIGN,bytes(nested));writeZip(z,f);Path nestedOut=dir.resolve("nested.apk");PrivateArtifactZip.Metadata n=PrivateArtifactZip.extract(z.toFile(),nestedOut.toFile(),()->true);
   check("com.example.game".equals(n.packageName));check(n.versionCode==2L);check("1.2.0".equals(n.versionName));
   f=members();f.put(SIGN,bytes(nested.replaceFirst("}$",",\"pre_resign_apk_sha256\":\""+CERT+"\"}")));writeZip(z,f);Path resign=dir.resolve("resign.apk");check(PrivateArtifactZip.extract(z.toFile(),resign.toFile(),()->true).hash.equals(sha()));
   f=members();f.put(SIGN,bytes(nested.replaceFirst("}$",",\"pre_resign_apk_sha256\":\"bad\"}")));reject(dir,f);
   f=members();f.put(SIGN,bytes(nested.replace("com.example.game","../invalid")));reject(dir,f);
   f=members();f.put(SIGN,bytes(nested.replace("\"version_code\":2","\"version_code\":0")));reject(dir,f);
   f=members();f.put(SIGN,bytes(nested.replace("\"version_code\":2","\"version_code\":\"2\"")));reject(dir,f);
   f=members();f.put(SIGN,bytes(nested.replace("\"version_code\":2","\"version_code\":2,\"version_code\":3")));reject(dir,f);
   f=members();f.put("../outside",bytes("attack"));reject(dir,f);
   f=members();f.put("nested/../x",bytes("attack"));reject(dir,f);
   f=members();f.put("C:/absolute",bytes("attack"));reject(dir,f);
   f=members();f.put("nested\\file",bytes("attack"));reject(dir,f);
   f=members();f.put("nested/"+NAME,APK);reject(dir,f);
   f=members();f.put(NAME.toUpperCase(Locale.ROOT),APK);reject(dir,f);
   f=members();f.put("game-arm64-release.apk",APK);reject(dir,f);
   f=members();f.remove(HASH);reject(dir,f);
   f=members();f.put(HASH,bytes(CERT+"  "+NAME));reject(dir,f);
   f=members();f.put(HASH,bytes(sha()+"  wrong.apk"));reject(dir,f);
   f=members();f.put(SIGN,bytes(meta(sha(),true).replace("debug-test","configured-stable-key")));reject(dir,f);
   f=members();f.put(SIGN,bytes(meta(CERT,true)));reject(dir,f);
   f=members();f.put(SIGN,bytes(meta(sha(),true).replace("\"signing\":","\"signing\":\"debug-test\",\"signing\":")));reject(dir,f);
   f=members();f.put(SIGN,bytes(meta(sha(),true).replace("false","true")));reject(dir,f);
   f=members();f.put(SIGN,bytes(meta(sha(),true)+" garbage"));reject(dir,f);
   f=members();f.put(SIGN,bytes(meta(sha(),true).replace("debug-test","debug-test\" , \"extra\":\"x")));reject(dir,f);
   f=members();f.put(SIGN,new byte[PrivateArtifactZip.MAX_METADATA+1]);reject(dir,f);
   f=members();f.put(NAME,new byte[0]);reject(dir,f);
   Map<String,byte[]> recovery=new LinkedHashMap<>();
   for(Map.Entry<String,byte[]> item:members().entrySet())recovery.put("game/"+item.getKey(),item.getValue());
   writeZip(z,recovery);Path recovered=dir.resolve("recovered.apk");
   check(PrivateArtifactZip.extract(z.toFile(),recovered.toFile(),()->true,true).hash.equals(sha()));
   check(Arrays.equals(APK,Files.readAllBytes(recovered)));
   reject(dir,recovery); // Ordinary job/acceptance extraction still refuses nested APKs.
   recovery.put(NAME,APK);writeZip(z,recovery);boolean rejectedRecovery=false;
   try{PrivateArtifactZip.extract(z.toFile(),dir.resolve("mixed.apk").toFile(),()->true,true);}catch(IOException|SecurityException e){rejectedRecovery=true;}
   check(rejectedRecovery);check(!Files.exists(dir.resolve("mixed.apk")));
   // Duplicate central directory member, not just a case variant.
   f=members();f.put("game-arm64-debux.apk",APK);Path duplicate=dir.resolve("duplicate.zip");writeZip(duplicate,f);
   byte[] dup=Files.readAllBytes(duplicate),from=bytes("game-arm64-debux.apk"),to=bytes(NAME);
   for(int i=0;i<=dup.length-from.length;i++){boolean eq=true;for(int j=0;j<from.length;j++)if(dup[i+j]!=from[j]){eq=false;break;}if(eq)System.arraycopy(to,0,dup,i,to.length);}
   Files.write(duplicate,dup);Path dupOut=dir.resolve("dupe.apk");boolean denied=false;try{PrivateArtifactZip.extract(duplicate.toFile(),dupOut.toFile(),()->true);}catch(IOException|SecurityException e){denied=true;}check(denied);check(!Files.exists(dupOut));
   // A short limit exercises the same streaming branch without allocating 512 MiB.
   ByteArrayOutputStream dest=new ByteArrayOutputStream();denied=false;try{PrivateArtifactZip.copyBounded(new ByteArrayInputStream(new byte[12]),dest,8,()->true);}catch(IOException e){denied=true;}check(denied);check(dest.size()<=8);
   denied=false;try{PrivateArtifactZip.extract(z.toFile(),dir.resolve("cancel.apk").toFile(),()->false);}catch(IOException e){denied=true;}check(denied);check(!Files.exists(dir.resolve("cancel.apk")));
   denied=false;try{PrivateArtifactZip.extract(z.toFile(),out.toFile(),()->true);}catch(IOException e){denied=true;}check(denied);check(Arrays.equals(APK,Files.readAllBytes(out)));
   if(args.length==1){
    File actual=new File(args[0]);Path actualOut=dir.resolve("real-recovery.apk");
    PrivateArtifactZip.Metadata proof=PrivateArtifactZip.extract(actual,actualOut.toFile(),()->true,true);
    check(proof.hash.equals("fe6360e7753261c78fdbd7821918d050b1c1451b0ec9e5e9106e4b5ddb2aa878"));
    check(Files.size(actualOut)==27482263L);
    check("org.gamedevagent.game.g51676401929".equals(proof.packageName));
   }
   System.out.println("PrivateArtifactZip "+passes+" assertions passed.");
  }finally{try(java.util.stream.Stream<Path> paths=Files.walk(dir)){paths.sorted(Comparator.reverseOrder()).forEach(p->{try{Files.delete(p);}catch(IOException e){throw new RuntimeException(e);}});}}
 }
}
