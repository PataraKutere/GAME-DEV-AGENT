package com.patarakutere.gamedevagent;
public class NativePolicyTest {
 private static int passes;
 static void check(boolean ok){if(!ok)throw new AssertionError("Assertion "+(passes+1));passes++;}
 public static void main(String[] args){
  String prefix="https://github.com/PataraKutere/GAME-DEV-AGENT";
  String apk=prefix+"/releases/download/game-12-2/game-arm64-debug.apk",artifact=prefix+"/actions/runs/12/artifacts/99";
  check(NativePolicy.isDownload(apk));check(NativePolicy.isDownload(apk.replace("-debug.apk","-release.apk")));check(NativePolicy.isArtifact(artifact));check(NativePolicy.isRun(prefix+"/actions/runs/12"));check(NativePolicy.isRun(prefix+"/actions"));
  check(!NativePolicy.isAllowedExternal("https://github.com.evil.test/PataraKutere/GAME-DEV-AGENT/actions"));check(!NativePolicy.isAllowedExternal("https://github.com@evil.test/PataraKutere/GAME-DEV-AGENT/actions"));
  check(!NativePolicy.isAllowedExternal(apk+"?token=x"));check(!NativePolicy.isAllowedExternal(apk+"#frag"));
  check(!NativePolicy.isAllowedExternal(prefix+"/actions/runs/../12"));check(!NativePolicy.isAllowedExternal(prefix+"/releases/download/game-12-2/source.zip"));
  check(!NativePolicy.isAllowedExternal("http://github.com/PataraKutere/GAME-DEV-AGENT/actions"));check(!NativePolicy.isAllowedExternal(prefix.replace("GAME-DEV-AGENT","EVIL")+"/actions"));
  check(NativePolicy.isJobId("00000000-0000-0000-0000-000000000000"));check(!NativePolicy.isJobId("000000000000000000000000000000000000"));
  check(NativePolicy.isActive("queued"));check(NativePolicy.isActive("static_pass"));check(!NativePolicy.isActive("verified"));
  check(NativePolicy.isTerminal("cancelled"));check(!NativePolicy.isTerminal("static_pass"));
  check("verified:apk".equals(NativePolicy.snapshot("verified",apk,artifact)));check("verified:artifact".equals(NativePolicy.snapshot("verified","",artifact)));check("verified".equals(NativePolicy.snapshot("verified","",null)));check("running".equals(NativePolicy.snapshot("running",apk,artifact)));
  check(NativePolicy.changed("running","verified"));check(NativePolicy.changed("verified","verified:apk"));check(!NativePolicy.changed("verified:apk","verified:apk"));check(!NativePolicy.changed("running","static_pass"));check(!NativePolicy.changed("verified:apk","verified"));check(!NativePolicy.changed("verified:apk","verified:artifact"));
  check(NativePolicy.isQuotaPaused("waiting_quota"));check(!NativePolicy.isActive("waiting_quota"));check(!NativePolicy.isTerminal("waiting_quota"));
  check(!NativePolicy.shouldSync("waiting_quota","godot",apk,artifact));check(!NativePolicy.shouldSync("waiting_quota","godot","",""));check(NativePolicy.shouldSync("running","godot","",""));check(NativePolicy.shouldSync("verified","godot","",""));check(!NativePolicy.shouldSync("verified","godot",apk,artifact));
  check(!NativePolicy.isVerifiedDownload("waiting_quota",apk,artifact));check(NativePolicy.isVerifiedDownload("verified",apk,artifact));
  check("waiting_quota".equals(NativePolicy.snapshot("waiting_quota",apk,artifact)));check(NativePolicy.changed("running","waiting_quota"));check(NativePolicy.changed("","waiting_quota"));check(!NativePolicy.changed("waiting_quota","waiting_quota"));check(!NativePolicy.changed("waiting_quota","queued"));check(NativePolicy.changed("waiting_quota","verified:apk"));check(NativePolicy.changed("queued","waiting_quota"));
  check(NativePolicy.isAgentVersion("0.3.2"));check(NativePolicy.isAgentVersion("2.0.0-rc.1"));check(!NativePolicy.isAgentVersion("0.3.2\n"));check(!NativePolicy.isAgentVersion("version 1"));check(!NativePolicy.isAgentVersion(null));
  check("Proje X".equals(NativePolicy.compact("Proje\n\tX",30)));check("abc…".equals(NativePolicy.compact("abcdef",3)));check(NativePolicy.resultLabel("Oyun geliştir","proje-1","2026-12-24","APK","00000000-0000-0000-0000-000000000000").equals("Oyun geliştir\nproje-1 · APK · 2026-12-24"));check(NativePolicy.resultLabel("","","","APK","00000000-0000-0000-0000-000000000000").equals("Görev 00000000\nAPK"));
  String digest="a".repeat(64),run=prefix+"/actions/runs/12";
  check(NativePolicy.isGateReady(true,"godot","verified",digest,123,1,run,artifact));
  check(!NativePolicy.isGateReady(false,"godot","verified",digest,123,1,run,artifact));
  check(!NativePolicy.isGateReady(true,"godot","waiting_quota",digest,123,1,run,artifact));
  check(!NativePolicy.isGateReady(true,"godot","verified","bad",123,1,run,artifact));
  check(!NativePolicy.isGateReady(true,"godot","verified",digest,0,1,run,artifact));
  check(!NativePolicy.isGateReady(true,"godot","verified",digest,123,0,run,artifact));
  check(!NativePolicy.isGateReady(true,"godot","verified",digest,123,1,prefix+"/actions/runs/13",artifact));
  check(!NativePolicy.isGateReady(true,"canvas","verified",digest,123,1,run,artifact));
  check(!NativePolicy.isGateReady(true,"godot","verified",digest,536870913L,1,run,artifact));
  String hash=new String(new char[64]).replace('\0','a');String name="game-arm64-debug.apk";
  check(NativePolicy.isReleaseAsset(apk+".sha256"));check(NativePolicy.isReleaseAsset(apk+".signing.json"));
  check(!NativePolicy.isReleaseAsset(apk+".other"));check(!NativePolicy.isReleaseAsset(artifact+".sha256"));
  check(NativePolicy.isAssetRedirect("https://release-assets.githubusercontent.com/a/b?signature=x"));check(NativePolicy.isAssetRedirect("https://objects.githubusercontent.com/x"));
  check(!NativePolicy.isAssetRedirect("https://objects.githubusercontent.com.evil.test/x"));check(!NativePolicy.isAssetRedirect("http://objects.githubusercontent.com/x"));check(!NativePolicy.isAssetRedirect("https://user@release-assets.githubusercontent.com/x"));
  check(hash.equals(NativePolicy.expectedHash(hash+"  "+name+"\n",name)));check(hash.equals(NativePolicy.expectedHash(hash.toUpperCase()+" *"+name,name)));check(NativePolicy.expectedHash(hash+" other.apk",name)==null);check(NativePolicy.expectedHash("short "+name,name)==null);
  check(NativePolicy.isCacheName("00000000-0000-0000-0000-000000000000.apk"));check(!NativePolicy.isCacheName("../evil.apk"));check(!NativePolicy.isCacheName("00000000-0000-0000-0000-000000000000.part"));
  String acceptedRun="51589728319",acceptedUrl=prefix+"/actions/runs/"+acceptedRun+"/artifacts/17768779260";
  check(NativePolicy.isAcceptanceRun(acceptedRun));check(NativePolicy.isAcceptanceArtifact(acceptedRun,acceptedUrl));check(!NativePolicy.isAcceptanceArtifact("12",acceptedUrl));check(!NativePolicy.isAcceptanceArtifact(acceptedRun,acceptedUrl+"?x=1"));check(!NativePolicy.isAcceptanceArtifact(acceptedRun,acceptedUrl.replace("17768779260","99")));check(!NativePolicy.isAcceptanceArtifact(acceptedRun,acceptedUrl.replace("github.com","github.com.evil.test")));
  check(NativePolicy.apkTitle("Oyun "+hash,"").equals("Oyun …"));
  check(!NativePolicy.apkTitle("APK "+hash.toUpperCase(),"").contains(hash.toUpperCase()));check(NativePolicy.apkTitle("","00000000-0000-0000-0000-000000000000").equals("Görev 00000000"));
  check(NativePolicy.apkDate("2026-12-24T10:30:00Z").equals("24.12.2026"));check(NativePolicy.apkDate("2026-12-24 10:30:00").equals("24.12.2026"));
  check(NativePolicy.apkDate("2026-12-24T10:30:00.125Z").equals("24.12.2026"));check(NativePolicy.apkDate("bad "+hash).equals("Tarih belirtilmedi"));check(NativePolicy.apkDate("2026-99-00").equals("Tarih belirtilmedi"));check(NativePolicy.apkDate(null).equals("Tarih belirtilmedi"));
  check(NativePolicy.apkDateKey("2026-12-24T10:30:00.5Z").compareTo(NativePolicy.apkDateKey("2026-12-24T10:30:00Z"))>0);
  check(NativePolicy.apkDateKey("2026-12-24 10:31:00").compareTo(NativePolicy.apkDateKey("2026-12-24T10:30:59Z"))>0);
  check(NativePolicy.apkSize(27632972).equals("27,6 MB"));check(NativePolicy.apkSize(1234).equals("1,2 KB"));check(NativePolicy.apkSize(123).equals("123 B"));check(NativePolicy.apkSize(0).equals("Boyut belirtilmedi"));
  System.out.println("NativePolicy "+passes+" assertions passed.");
 }
}
