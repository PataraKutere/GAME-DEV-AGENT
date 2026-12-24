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
  System.out.println("NativePolicy "+passes+" assertions passed.");
 }
}
