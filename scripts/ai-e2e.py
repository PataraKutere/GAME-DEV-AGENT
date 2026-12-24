"""One bounded, real free-AI continuation of an existing game; no new demo."""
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
AUDIENCE=runner.WORKER+'/api/runner/ai-e2e-check'
JOB='51541173-2920-4000-8000-000000000006'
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
            acceptance=receipt.get('ai_acceptance')
            if not isinstance(acceptance,dict) or receipt.get('engine')!='godot' or receipt.get('target') is not None:raise ValueError('AI objective acceptance missing')
            # The repo's trusted verify job records the actual runtime result.
            if str(acceptance.get('source_run'))!='51541173292' or acceptance.get('objective_pass') is not True or acceptance.get('runtime_acceptance')!='passed':raise ValueError('Invalid acceptance lineage')
            calls=acceptance.get('generation_calls')
            if acceptance.get('provider')!='openrouter' or acceptance.get('requested_model')!='openrouter/free' or type(calls)!=int or not 2<=calls<=6 or acceptance.get('changed_file')!='src/main.gd':raise ValueError('Invalid free provider acceptance')
            responses=acceptance.get('responses')
            if not isinstance(responses,list) or not 2<=len(responses)<=calls or not {'plan','code'}.issubset({x.get('role') for x in responses if isinstance(x,dict)}):raise ValueError('Missing provider receipts')
            for item in responses:
                if not isinstance(item,dict) or not isinstance(item.get('model'),str) or not (item['model'].endswith(':free') or item['model']=='openrouter/free') or item.get('cost') not in (None,0):raise ValueError('Non-free or invalid provider receipt')
            before=acceptance.get('before_sha256','');after=acceptance.get('after_sha256','')
            if not re.fullmatch(r'[0-9a-f]{64}',before) or not re.fullmatch(r'[0-9a-f]{64}',after) or before==after:raise ValueError('Missing real source change')
            if hashlib.sha256(archive.read('src/main.gd')).hexdigest()!=after:raise ValueError('Source receipt hash mismatch')
            print('Verified real free provider calls=%d; only src/main.gd changed; trusted Godot objective accepted'%calls,flush=True)
            if receipt.get('apk_identity',{}).get('version_code')!=2:raise ValueError('APK version was not advanced')
            sha=archive.read('game-arm64-debug.apk.sha256').decode().split()[0]
            if receipt.get('apk_sha256')!=sha:raise ValueError('Provenance APK digest mismatch')
        return total,apk_bytes

def main():
    opener=urllib.request.build_opener(runner.NoRedirect)
    try:
        initial=state(os.environ,'start',opener)
        print('Reserved existing-game continuation accepted; no new demo or public publication.',flush=True)
        deadline=time.monotonic()+540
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
                print('AI E2E ACCEPTED: GitHub run %s; actual OIDC report; D1 verified; private archive %d bytes; APK %d bytes; SHA256 verified.'%(curr['run_id'],total,apk),flush=True)
                return 0
            time.sleep(15)
        print('E2E still pending; existing diagnostic row retained; no duplicate dispatch.',flush=True)
    except urllib.error.HTTPError as e:
        print('E2E HTTP '+str(e.code),flush=True)
    except (OSError,ValueError,KeyError):
        print('E2E response or archive validation failed',flush=True)
    return 1

if __name__=='__main__':raise SystemExit(main())
