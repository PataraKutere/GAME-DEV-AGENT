"""One real end-to-end no-AI recovery run, in a reserved diagnostic task only."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import tempfile
import time
import urllib.error
import urllib.request
import zipfile

spec=importlib.util.spec_from_file_location('artifact_probe',Path(__file__).with_name('artifact-probe.py'))
artifact=importlib.util.module_from_spec(spec);spec.loader.exec_module(artifact)
runner=artifact.runner
AUDIENCE=runner.WORKER+'/api/runner/e2e-check'
JOB='51523132-2930-4000-8000-000000000005'
VALID_STATES={'queued','dispatching','dispatched','running','static_pass','verified','failed','cancelled'}

def request(env,action,opener,timeout=30):
    run=env.get('GITHUB_RUN_ID','')
    if not re.fullmatch(r'[0-9]{1,20}',run):raise ValueError('Missing run identity')
    auth=runner.oidc_token(env,opener,AUDIENCE)
    data=json.dumps({'run_id':run,'action':action}).encode()
    req=urllib.request.Request(AUDIENCE,data=data,headers={'Authorization':auth,'Content-Type':'application/json','User-Agent':'GameDevAgent-E2E/1.0'})
    return opener.open(req,timeout=timeout)

def state(env,action,opener):
    with request(env,action,opener) as reply:
        data=json.loads(reply.read(8192))
    if data.get('id')!=JOB or data.get('status') not in VALID_STATES:raise ValueError('Invalid diagnostic response')
    run=data.get('run_id')
    if run is not None and (type(run)!=str or not re.fullmatch(r'[0-9]{1,20}',run)):raise ValueError('Invalid build identity')
    count=data.get('event_count')
    if type(count)!=int or not 0<=count<=30:raise ValueError('Invalid event count')
    return data

def download(env,opener):
    with tempfile.TemporaryDirectory() as td:
        path=Path(td)/'verified.zip'
        total=0;digest=hashlib.sha256()
        with request(env,'artifact',opener,timeout=100) as reply,open(path,'wb') as out:
            expected=reply.headers.get('X-GDA-Artifact-Sha256','')
            if reply.headers.get('Content-Type','').split(';')[0]!='application/zip' or not re.fullmatch(r'[a-f0-9]{64}',expected):raise ValueError('Invalid ZIP response')
            for block in iter(lambda:reply.read(65536),b''):
                total+=len(block)
                if total>artifact.MAX:raise ValueError('Archive too large')
                digest.update(block);out.write(block)
        if digest.hexdigest()!=expected:raise ValueError('Archive digest mismatch')
        apk_bytes=artifact.verify_zip(path)
        with zipfile.ZipFile(path) as archive:
            name='build-provenance.json'
            if archive.namelist().count(name)!=1 or archive.getinfo(name).file_size>2*1024*1024:raise ValueError('Missing rebuild provenance')
            receipt=json.loads(archive.read(name))
            expected_rebuild={'source_run':'51523132293','source_artifact':'verified-game-build','mode':'rebuild','source_unchanged':True}
            actual=receipt.get('rebuild')
            if actual!=expected_rebuild or receipt.get('engine')!='godot' or receipt.get('target') is not None:raise ValueError('Unexpected rebuild lineage')
            sha=archive.read('game-arm64-debug.apk.sha256').decode().split()[0]
            if receipt.get('apk_sha256')!=sha:raise ValueError('Provenance APK digest mismatch')
        return total,apk_bytes

def main():
    opener=urllib.request.build_opener(runner.NoRedirect)
    try:
        initial=state(os.environ,'start',opener)
        print('Reserved recovered-workflow task accepted; no AI generation or publication.',flush=True)
        deadline=time.monotonic()+420
        last=None
        while time.monotonic()<deadline:
            curr=state(os.environ,'status',opener)
            marker=(curr['status'],curr.get('run_id'),curr.get('report_auth'),curr['event_count'],curr.get('artifact_ready'))
            if marker!=last:
                print('Job state=%s run=%s report=%s events=%d archive=%s'%marker,flush=True);last=marker
            if curr['status'] in ('failed','cancelled'):
                print('Real workflow failed or cancelled; no new submission.',flush=True);return 1
            if curr['status']=='verified' and curr.get('artifact_ready') is True and curr.get('report_auth')=='oidc':
                total,apk=download(os.environ,opener)
                print('E2E ACCEPTED: GitHub run %s; actual OIDC report; D1 verified; private archive %d bytes; APK %d bytes; SHA256 verified.'%(curr['run_id'],total,apk),flush=True)
                return 0
            time.sleep(15)
        print('E2E still pending; existing diagnostic row retained; no duplicate dispatch.',flush=True)
    except urllib.error.HTTPError as e:
        print('E2E HTTP '+str(e.code),flush=True)
    except (OSError,ValueError,KeyError):
        print('E2E response or archive validation failed',flush=True)
    return 1

if __name__=='__main__':raise SystemExit(main())
