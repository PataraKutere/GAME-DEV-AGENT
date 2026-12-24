import hashlib,importlib.util,json,pathlib,tempfile,unittest,zipfile
spec=importlib.util.spec_from_file_location('artifact_probe',pathlib.Path(__file__).resolve().parents[1]/'scripts/artifact-probe.py')
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
class VerifyArchiveTests(unittest.TestCase):
    def create(self,folder,bad=False):
        apk=b'PK fixture';digest=hashlib.sha256(apk).hexdigest()
        path=pathlib.Path(folder)/'test.zip'
        with zipfile.ZipFile(path,'w') as z:
            z.writestr('game-arm64-debug.apk',apk)
            z.writestr('game-arm64-debug.apk.sha256',('0'*64 if bad else digest)+'  game-arm64-debug.apk')
            z.writestr('game-arm64-debug.apk.signing.json',json.dumps({'signing':'debug-test','certificate_sha256':'a'*64,'apk_sha256':digest}))
        return path,len(apk)
    def test_complete_and_verified(self):
        with tempfile.TemporaryDirectory() as d:
            path,n=self.create(d);self.assertEqual(p.verify_zip(path),n)
    def test_altered_or_invalid_hash(self):
        with tempfile.TemporaryDirectory() as d:
            path,_=self.create(d,True)
            with self.assertRaises(ValueError):p.verify_zip(path)
