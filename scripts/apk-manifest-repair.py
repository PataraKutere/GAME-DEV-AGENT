#!/usr/bin/env python3
"""Repair known Godot 4.8 non-Gradle Android export manifest defects before signing.
Only known malformed provider/feature fields are changed; unexpected formats fail closed.
"""
import argparse
import copy
import struct
import zipfile
from pathlib import Path

NO = 0xffffffff
ANDROID = "http://schemas.android.com/apk/res/android"
VERSION_ID = 0x01010519

def u32(b, p): return struct.unpack_from("<I", b, p)[0]
def put(b, p, v): struct.pack_into("<I", b, p, v)
def chunks(b, start):
    p = start
    while p < len(b):
        t,h,n = struct.unpack_from("<HHI", b, p)
        if h < 8 or n < h or p+n > len(b): raise ValueError("Invalid binary XML chunk")
        yield t, bytearray(b[p:p+n])
        p += n
    if p != len(b): raise ValueError("Truncated binary XML")

def repair_manifest(b):
    if struct.unpack_from("<HHI", b) != (3,8,len(b)): raise ValueError("Not Android binary XML")
    parts = list(chunks(b,8))
    pools = [a for t,a in parts if t == 1]
    maps = [a for t,a in parts if t == 0x180]
    if len(pools)!=1 or len(maps)!=1: raise ValueError("Missing string/resource map")
    pool, res = pools[0], maps[0]
    count,styles,flags,start,style_start = struct.unpack_from("<5I",pool,8)
    if styles or style_start or flags & 0x100 or struct.unpack_from("<H",pool,2)[0]!=28:
        # Native Godot template currently uses plain UTF-16. Do not rewrite unexpected layouts.
        raise ValueError("Unsupported Godot XML string pool layout")
    strings = []
    for i in range(count):
        off = start+u32(pool,28+i*4)
        size = struct.unpack_from("<H",pool,off)[0]
        if size & 0x8000 or off+4+size*2>len(pool): raise ValueError("Invalid UTF-16 string")
        strings.append(bytes(pool[off+2:off+2+size*2]).decode("utf-16le"))
    ids = list(struct.unpack_from("<"+"I"*((len(res)-8)//4),res,8))
    def s(x): return strings[x] if x != NO else None
    def intern(x):
        if x not in strings: strings.append(x)
        return strings.index(x)
    package = None
    providers = []
    changes = []
    for t,node in parts:
        if t != 0x102: continue
        name = s(u32(node,20))
        ast,asz,ac = struct.unpack_from("<HHH",node,24)
        if asz != 20 or 16+ast+asz*ac > len(node): raise ValueError("Unsupported XML attribute layout")
        attrs = {}
        for i in range(ac):
            p=16+ast+i*asz
            ns,k,raw,sz,z,typ,val = struct.unpack_from("<IIIHBBI",node,p)
            if sz!=8 or z: raise ValueError("Invalid typed value")
            key=(s(ns),s(k))
            if key in attrs: raise ValueError("Duplicate XML attribute")
            attrs[key] = (p,k,typ,val)
        def attr(key,ns=ANDROID): return attrs.get((ns,key))
        def value(key,ns=ANDROID):
            a=attr(key,ns)
            return s(a[3]) if a and a[2]==3 else None
        def setval(a, typ, val, raw=NO):
            p=a[0]; put(node,p+8,raw); node[p+15]=typ; put(node,p+16,val)
        if name=="manifest": package=value("package",None)
        if name=="provider":
            auth=value("authorities")
            if not auth: raise ValueError("Missing provider authority")
            providers.append((value("name"),auth,node,attr("authorities")))
        if name=="uses-feature" and value("name") in ("android.hardware.vulkan.level","android.hardware.vulkan.version"):
            a=attr("required")
            if a and a[2]==3:
                raw=s(a[3])
                if raw not in ("true","false"): raise ValueError("Unexpected Vulkan required")
                setval(a,0x12,NO if raw=="true" else 0);changes.append("typed Vulkan required")
            a=attr("version")
            if a:
                if a[2]==3:
                    raw=s(a[3]); v=int(raw,0)
                    if not 0<=v<=NO: raise ValueError("Invalid Vulkan version")
                    setval(a,0x11 if raw.startswith("0x") else 0x10,v); changes.append("typed Vulkan version")
                k=a[1]
                while len(ids)<=k: ids.append(0)
                if ids[k] not in (0,VERSION_ID): raise ValueError("Unexpected version resource ID")
                if ids[k]==0: ids[k]=VERSION_ID; changes.append("Vulkan version resource ID")
    if not package: raise ValueError("No package")
    duplicate = {auth for _,auth,_,_ in providers if sum(x[1]==auth for x in providers)>1}
    for kind,auth,node,a in providers:
        if auth not in duplicate: continue
        if kind=="androidx.startup.InitializationProvider" and auth==package+".fileprovider" and any(x[0]=="androidx.core.content.FileProvider" and x[1]==auth for x in providers):
            p=a[0]; k=intern(package+".androidx-startup")
            put(node,p+8,k); put(node,p+16,k);changes.append("unique AndroidX startup authority")
        elif kind!="androidx.core.content.FileProvider": raise ValueError("Unexpected duplicate provider authority")
    if duplicate and len([x for x in changes if x=="unique AndroidX startup authority"])!=1: raise ValueError("Duplicate providers were not safely repaired")
    if not changes: return b,changes
    data=b""; offsets=[]
    for s0 in strings:
        enc=s0.encode("utf-16le"); n=len(enc)//2
        if n>=0x8000: raise ValueError("String too long")
        offsets.append(len(data)); data+=struct.pack("<H",n)+enc+b"\0\0"
    data+=b"\0"*((-len(data))%4)
    new_start=28+4*len(strings)
    new_pool=struct.pack("<HH6I",1,28,new_start+len(data),len(strings),0,flags & ~1,new_start,0)+struct.pack("<"+"I"*len(offsets),*offsets)+data
    new_res=struct.pack("<HHI",0x180,8,8+4*len(ids))+struct.pack("<"+"I"*len(ids),*ids)
    body=b"".join(new_pool if t==1 else new_res if t==0x180 else a for t,a in parts)
    return struct.pack("<HHI",3,8,len(body)+8)+body,changes

def repair_apk(source, dest):
    if source.resolve()==dest.resolve(): raise ValueError("Use distinct input and output")
    with zipfile.ZipFile(source) as src:
        infos=src.infolist(); names=[i.filename for i in infos]
        if len(names)!=len(set(names)): raise ValueError("Duplicate APK entries")
        new,changes=repair_manifest(src.read("AndroidManifest.xml"))
        with zipfile.ZipFile(dest,"w") as out:
            for info in infos:
                # Discard old JAR signatures; APK signing block is not copied by ZIP writer.
                upper=info.filename.upper()
                if upper.startswith("META-INF/") and (upper.endswith((".RSA",".DSA",".EC",".SF")) or upper=="META-INF/MANIFEST.MF"): continue
                payload=new if info.filename=="AndroidManifest.xml" else src.read(info)
                target=copy.copy(info); target.extra=b""
                out.writestr(target,payload)
            # Godot 4.8 leaves a themed-icon resource-table reference without a file.
            # Reuse the existing adaptive icon from this same APK, preserving its references.
            missing="res/mipmap-anydpi-v26/themed_icon.xml"
            icon="res/mipmap-anydpi-v26/icon.xml"
            if missing not in names and icon in names and any(marker in src.read("resources.arsc") for marker in (b"themed_icon.xml", "themed_icon.xml".encode("utf-16le"))):
                out.writestr(missing,src.read(icon),compress_type=zipfile.ZIP_DEFLATED)
                changes.append("restore referenced themed icon")
        return changes

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("source",type=Path);p.add_argument("dest",type=Path);a=p.parse_args()
    print("APK manifest fixes:", ", ".join(repair_apk(a.source,a.dest)) or "none needed")
