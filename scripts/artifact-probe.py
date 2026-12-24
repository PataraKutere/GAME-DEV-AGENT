"""Stream the owner's existing verification artifact from Worker and verify ZIP/APK bytes."""
import hashlib
import importlib.util
import json
import os
import pathlib
import re
import tempfile
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

spec=importlib.util.spec_from_file_location('runner_report',Path(__file__).with_name('runner-report.py'))
runner=importlib.util.module_from_spec(spec);spec.loader.exec_module(runner)
AUDIENCE=runner.WORKER+'/api/runner/artifact-check'
MAX=512*1024*1024

def verify_zip(path):
    with zipfile.ZipFile(path) as archive:
        names=archive.namelist()
        target='game-arm64-debug.apk'
        for name in [target,target+'.sha256',target+'.signing.json']:
            if names.count(name)!=1:raise ValueError('APK metadata missing or duplicated')
        for name in [target+'.sha256',target+'.signing.json']:
            if archive.getinfo(name).file_size>65536:raise ValueError('Metadata too large')
        expected=archive.read(target+'.sha256').decode().split()[0]
        if not re.fullmatch(r'[a-f0-9]{64}',expected):raise ValueError('Invalid APK digest')
        meta=json.loads(archive.read(target+'.signing.json'))
        if meta.get('signing')!='debug-test' or not re.fullmatch(r'[a-f0-9]{64}',meta.get('certificate_sha256','')):raise ValueError('Invalid signer metadata')
        if meta.get('apk_sha256',expected)!=expected:raise ValueError('Signing metadata digest mismatch')
        h=hashlib.sha256();size=0
        with archive.open(target) as apk:
            for chunk in iter(lambda:apk.read(65536),b''):
                size+=len(chunk)
                if size>MAX:raise ValueError('APK too large')
                h.update(chunk)
        if h.hexdigest()!=expected:raise ValueError('APK digest mismatch')
        return size

def main():
    run=os.environ.get('GITHUB_RUN_ID','')
    if not re.fullmatch(r'[0-9]{1,20}',run):return 1
    opener=urllib.request.build_opener(runner.NoRedirect)
    try:
        auth=runner.oidc_token(os.environ,opener,AUDIENCE)
        req=urllib.request.Request(AUDIENCE,data=json.dumps({'run_id':run}).encode(),headers={'Authorization':auth,'Content-Type':'application/json','User-Agent':'GameDevAgent-Artifact-Probe/1.0'})
        with tempfile.TemporaryDirectory() as td:
            path=pathlib.Path(td)/'recovered.zip'
            h=hashlib.sha256();size=0
            with opener.open(req,timeout=90) as response,open(path,'wb') as out:
                expected=response.headers.get('X-GDA-Artifact-Sha256','')
                if response.headers.get('Content-Type','').split(';')[0]!='application/zip' or not re.fullmatch(r'[a-f0-9]{64}',expected):raise ValueError('Invalid archive response')
                for chunk in iter(lambda:response.read(65536),b''):
                    size+=len(chunk)
                    if size>MAX:raise ValueError('Archive limit exceeded')
                    h.update(chunk);out.write(chunk)
            if h.hexdigest()!=expected:raise ValueError('Archive digest mismatch')
            apk_size=verify_zip(path)
            print('Real authenticated artifact delivery verified: archive_bytes=%d apk_bytes=%d; SHA256 and test signer metadata matched'%(size,apk_size))
            return 0
    except urllib.error.HTTPError as e:
        print('Artifact delivery HTTP '+str(e.code))
    except (OSError,ValueError,KeyError,zipfile.BadZipFile):
        print('Artifact delivery validation failed')
    return 1

if __name__=='__main__':raise SystemExit(main())
