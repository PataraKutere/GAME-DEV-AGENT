"""Regression: known Godot Android manifest defects found in the actual Crystal Run APK."""
import importlib.util
import struct
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
import zipfile
S = Path(__file__).resolve().parents[1] / "scripts/apk-manifest-repair.py"
spec = importlib.util.spec_from_file_location("apk_repair", S)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

def fixture(other=False):
    strings = ["package","name","authorities","required", "manifest","provider","uses-feature",
        m.ANDROID,"org.example.game","org.example.game.fileprovider","androidx.core.content.FileProvider",
        "androidx.startup.InitializationProvider" if not other else "org.example.OtherProvider",
        "android.hardware.vulkan.level","false","version","1"]
    data=b""; offsets=[]
    for v in strings:
        offsets.append(len(data)); e=v.encode("utf-16le"); data+=struct.pack("<H",len(e)//2)+e+b"\0\0"
    data+=b"\0"*((-len(data))%4); start=28+4*len(strings)
    pool=struct.pack("<HH6I",1,28,start+len(data),len(strings),0,0,start,0)+struct.pack("<"+"I"*len(offsets),*offsets)+data
    ids=[0,0x01010003,0x01010018,0x0101028e]
    res=struct.pack("<HHI",0x180,8,8+4*len(ids))+struct.pack("<4I",*ids)
    def node(tag, a):
        attrs=b"".join(struct.pack("<IIIHBBI",ns,k,v,8,0,3,v) for ns,k,v in a)
        return struct.pack("<HHIII",0x102,16,36+len(attrs),0,m.NO)+struct.pack("<II6H",m.NO,tag,20,20,len(a),0,0,0)+attrs
    body=pool+res+node(4,[(m.NO,0,8)])+node(5,[(7,1,10),(7,2,9)])+node(5,[(7,1,11),(7,2,9)])+node(6,[(7,1,12),(7,3,13),(7,14,15)])
    return struct.pack("<HHI",3,8,8+len(body))+body

class TestRepair(unittest.TestCase):
    def test_known_duplicate_and_typed_values(self):
        b,changes=m.repair_manifest(fixture())
        self.assertEqual(len(changes),4)
        self.assertIn("org.example.game.androidx-startup".encode("utf-16le"),b)
        again,changed=m.repair_manifest(b)
        self.assertEqual(again,b);self.assertEqual(changed,[])
    def test_unknown_duplicate_rejected(self):
        with self.assertRaisesRegex(ValueError,"Unexpected duplicate"):
            m.repair_manifest(fixture(True))
    def test_broken_binary_rejected(self):
        with self.assertRaises(ValueError): m.repair_manifest(fixture()[:-1])
    def test_zip_payload_preserved(self):
        with TemporaryDirectory() as d:
            a=Path(d)/"old.apk"; b=Path(d)/"new.apk"
            with zipfile.ZipFile(a,"w") as z:
                z.writestr("AndroidManifest.xml",fixture())
                z.writestr("classes.dex",b"original dex")
                z.writestr("resources.arsc",b"res/mipmap-anydpi-v26/themed_icon.xml")
                z.writestr("res/mipmap-anydpi-v26/icon.xml",b"original icon")
                z.writestr("META-INF/OLD.RSA",b"old signature")
            m.repair_apk(a,b)
            with zipfile.ZipFile(b) as z:
                self.assertEqual(z.read("classes.dex"),b"original dex")
                self.assertEqual(z.read("res/mipmap-anydpi-v26/themed_icon.xml"),b"original icon")
                self.assertNotIn("META-INF/OLD.RSA",z.namelist())
                self.assertIsNone(z.testzip())
if __name__=="__main__": unittest.main()
