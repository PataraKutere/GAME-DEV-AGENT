"""Authenticate a dedicated runner callback, never forward credentials to arbitrary hosts."""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

WORKER = 'https://game-dev-agent.28berat28.workers.dev'
PAGES = 'https://game-dev-agent.pages.dev'
AUDIENCE = WORKER + '/api/report'
DIAGNOSTIC_AUDIENCE = WORKER + '/api/runner/oidc-check'
ALLOWED = {WORKER, PAGES}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def configured_origins(value):
    value = (value or WORKER).rstrip('/')
    if value not in ALLOWED:
        raise ValueError('PANEL_URL must be the exact configured Worker or Pages origin')
    return [value, PAGES if value == WORKER else WORKER]


def oidc_token(env, opener, audience=AUDIENCE):
    # GitHub supplies these URLs/credentials only in the isolated report job.
    url = env.get('ACTIONS_ID_TOKEN_REQUEST_URL', '')
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != 'https' or not parsed.hostname or not parsed.hostname.endswith('.actions.githubusercontent.com') or parsed.username or parsed.password:
        raise ValueError('Invalid GitHub OIDC endpoint')
    query = urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
    query = [(k,v) for k,v in query if k != 'audience'] + [('audience', audience)]
    url = urllib.parse.urlunsplit(parsed._replace(query=urllib.parse.urlencode(query)))
    req = urllib.request.Request(url, headers={'Authorization': 'Bearer '+env['ACTIONS_ID_TOKEN_REQUEST_TOKEN'], 'User-Agent':'GameDevAgent-Runner/1.1'})
    with opener.open(req, timeout=12) as reply:
        token = json.loads(reply.read(32768))['value']
    if not isinstance(token, str) or len(token) > 16000:
        raise ValueError('Invalid OIDC token response')
    return 'OIDC '+token


def probe_report(origin,auth,opener):
    """Authenticate the actual POST route using an invalid body: no job can be changed."""
    request=urllib.request.Request(origin+'/api/report',data=b'{}',headers={'Authorization':auth,'Content-Type':'application/json','User-Agent':'GameDevAgent-Runner/1.1'})
    try:
        with opener.open(request,timeout=20):
            print('Runner POST did not reject invalid report')
            return False
    except urllib.error.HTTPError as error:
        if error.code==400 and error.headers and error.headers.get('X-GDA-Response')=='1':
            print('Runner POST /api/report authenticated; invalid body rejected without updating a job')
            return True
        print('Runner POST HTTP '+str(error.code))
        return False
    except OSError:
        print('Runner POST connectivity unavailable')
        return False


def check_progress(env, opener=None):
    """Both fixed origins must authenticate and reject an empty progress body."""
    opener=opener or urllib.request.build_opener(NoRedirect)
    token=env.get("RUNNER_TOKEN","")
    if not token:return False
    results=[]
    for origin in configured_origins(env.get("PANEL_URL")):
        request=urllib.request.Request(origin+"/api/runner/progress",data=b"{}",headers={"Authorization":"Bearer "+token,"Content-Type":"application/json","User-Agent":"GameDevAgent-Runner/1.2"})
        ok=False
        try:
            with opener.open(request,timeout=15):pass
        except urllib.error.HTTPError as error:
            ok=error.code==400 and error.headers and error.headers.get("X-GDA-Response")=="1"
            print("Progress probe "+urllib.parse.urlsplit(origin).hostname+": HTTP "+str(error.code)+(" (authenticated, invalid body rejected before DB access)" if ok else " (not verified)"))
        except OSError:
            print("Progress probe unavailable via "+urllib.parse.urlsplit(origin).hostname)
        results.append(bool(ok))
    return all(results)


def send(env, data=None, check=False, opener=None):
    opener = opener or urllib.request.build_opener(NoRedirect)
    origins = configured_origins(env.get('PANEL_URL'))
    if env.get('RUNNER_OIDC_ENABLED') == '1' and not check:
        auth = oidc_token(env, opener)
    else:
        token = env.get('RUNNER_TOKEN','')
        if not token:
            print('Runner credential not configured')
            return False
        auth = 'Bearer '+token
    body = None if check else json.dumps(data).encode()
    path = '/api/runner/check' if check else '/api/report'
    attempts=[(origin,0) for origin in origins]
    for origin,retry in attempts:
        request = urllib.request.Request(origin+path, data=body, headers={'Authorization':auth, 'Content-Type':'application/json','User-Agent':'GameDevAgent-Runner/1.1'})
        try:
            with opener.open(request, timeout=20) as reply:
                response=json.loads(reply.read(8192))
                if not check and data and 'apk_sha256' in data:
                    key=f"{data['id']}:{data['run_attempt']}:{data['apk_sha256']}"
                    if response.get('idempotency_key')!=key or response.get('apk_sha256')!=data['apk_sha256']:
                        print('Verified report acknowledgement did not match the exact APK key')
                        return False
                if check and response.get('runner')=='accepted' or not check and type(response.get('updated')) is int:
                    print('Runner callback accepted via '+urllib.parse.urlsplit(origin).hostname)
                    if check:
                        result=response.get('github','unknown')
                        print('Worker GitHub Actions read: '+(result if re.fullmatch(r'accepted|not_configured|unavailable|HTTP [0-9]{3}|unknown',str(result)) else 'unknown'))
                        return result=='accepted' and probe_report(origin,auth,opener)
                    if isinstance(data,dict) and "gameplay" in data:
                        result=response.get("gameplay")
                        if result in ("stored","existing"):
                            print("Authenticated gameplay evidence persisted in panel: "+result)
                        else:
                            print("Gameplay evidence not stored; build status remains separate")
                    return True
                print('Unexpected callback response; reconciliation remains available')
        except urllib.error.HTTPError as error:
            # Do not echo body, request headers, secrets or generated game content.
            marker=error.headers.get('X-GDA-Response') if error.headers else None
            print('Runner HTTP '+str(error.code)+' via '+urllib.parse.urlsplit(origin).hostname+' ('+('Worker auth/application' if marker=='1' else 'edge/proxy or older Worker')+')')
            if error.code==425 and marker=='1' and not check and data and 'apk_sha256' in data:
                if retry<1:
                    # Bounded retry of identical authenticated payload; no new job.
                    time.sleep(2)
                    attempts.append((origin,retry+1))
                continue
            if error.code in (401,400,409) and marker=='1':
                return False
            if error.code not in (403,404,429,500,502,503,504):
                return False
        except (OSError,ValueError):
            print('Runner endpoint unavailable via '+urllib.parse.urlsplit(origin).hostname)
    return False


def check_oidc(env, opener=None):
    opener=opener or urllib.request.build_opener(NoRedirect)
    run=env.get('GITHUB_RUN_ID','')
    if not re.fullmatch(r'[0-9]{1,20}',run):
        return False
    try:
        auth=oidc_token(env,opener,DIAGNOSTIC_AUDIENCE)
        request=urllib.request.Request(DIAGNOSTIC_AUDIENCE,data=json.dumps({'run_id':run}).encode(),headers={'Authorization':auth,'Content-Type':'application/json','User-Agent':'GameDevAgent-Runner/1.2'})
        with opener.open(request,timeout=60) as reply:
            result=json.loads(reply.read(4096))
        if result.get('oidc')!='accepted' or not isinstance(result.get('sync'),dict):
            return False
        counts=result['sync']
        for key in ('checked','failed','matched','unmatched'):
            if key in counts and (type(counts[key])!=int or not 0<=counts[key]<=2):return False
        print('Real GitHub OIDC verified; bounded D1 reconciliation: checked=%d failed=%d matched=%d unmatched=%d'%(counts.get('checked',0),counts.get('failed',0),counts.get('matched',0),counts.get('unmatched',0)))
        return counts.get('failed')==0
    except urllib.error.HTTPError as error:
        print('OIDC diagnostic HTTP '+str(error.code))
    except (OSError,KeyError,ValueError):
        print('OIDC diagnostic unavailable')
    return False


def main():
    env=os.environ
    if '--progress-check' in sys.argv:
        return 0 if check_progress(env) else 1
    if '--oidc-check' in sys.argv:
        return 0 if check_oidc(env) else 1
    if '--check' in sys.argv:
        return 0 if send(env,check=True) else 1
    if not re.fullmatch(r'[a-fA-F0-9-]{36}',env.get('JOB_ID','')):
        return 1
    running='--running' in sys.argv
    required=env.get('GATE_REQUIRED')=='true'
    verified=env.get('GENERATE')=='success' and env.get('VERIFY')=='success' and (not required or env.get('GREEN_GATE')=='success')
    release=env.get('RELEASE')
    status='running' if running else 'verified' if verified else 'failed'
    stopped_step=('generate' if env.get('GENERATE')!='success' else 'verify' if env.get('VERIFY')!='success' else 'green_gate' if required and env.get('GREEN_GATE')!='success' else 'complete')
    detail='Durum: running; Aşama: generate' if running else ('Durum: '+status+'; Aşama: '+stopped_step)
    if required and not running and not verified:
        status='partial_blocked'
        detail='Durum: partial_blocked; Aşama: '+stopped_step+'; APK SHA-256: doğrulanmadı; Tekrarlanan hata: kayıt bekleniyor.'
    if verified and release not in ('success','skipped'):
        detail+='; release unsuccessful'
    if not running and not verified and env.get('QUOTA_DEFERRED')=='true':
        status='waiting_quota'
        detail='Durum: waiting_quota; Aşama: '+stopped_step+'; APK SHA-256: doğrulanmadı; Tekrarlanan hata: kota.'
    data={'id':env['JOB_ID'],'status':status,'detail':detail,'run_url':'https://github.com/PataraKutere/GAME-DEV-AGENT/actions/runs/'+env['GITHUB_RUN_ID']}
    if verified and not running and required:
        apk_hash=env.get('GATE_APK_SHA256','')
        attempt=env.get('GITHUB_RUN_ATTEMPT','')
        if not re.fullmatch(r'[a-f0-9]{64}',apk_hash) or not re.fullmatch(r'[1-9][0-9]{0,3}|10000',attempt):
            print('Exact verified APK identity unavailable; reconciliation remains available')
            return 1
        data.update(run_attempt=int(attempt),apk_sha256=apk_hash)
    if status=="waiting_quota" and env.get("RUNNER_OIDC_ENABLED")=="1":
        reason=env.get("QUOTA_REASON","unknown")
        data["quota_reason"]=reason if reason in ("local_cpu_budget","free_model_budget","remote_quota") else "unknown"

    if verified and not running and env.get("RUNNER_OIDC_ENABLED")=="1" and env.get("GAMEPLAY_SUMMARY"):
        try:
            raw=env["GAMEPLAY_SUMMARY"]
            summary=json.loads(raw)
            if len(raw)<=5000 and isinstance(summary,dict) and summary.get("schema")==1 and summary.get("run_attempt")==int(env.get("GITHUB_RUN_ATTEMPT","0")):
                data["gameplay"]=summary
        except (ValueError,TypeError):
            print("Gameplay summary unavailable; verified build status remains separate")
    try:
        ok=send(env,data)
    except (ValueError,KeyError,OSError):
        print('Runner callback configuration or credential unavailable')
        ok=False
    return 0 if ok else 1


if __name__=='__main__':
    sys.exit(main())
