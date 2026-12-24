"""No model inference: report only bounded free-provider readiness metadata."""
import os,sys,json,re,importlib.util,urllib.request,urllib.error
from pathlib import Path
from agent.providers import free_quota_status

def configured_alternatives(env):
    result={}
    for name in ('GEMINI','NVIDIA'):
        key=bool(env.get(name+'_API_KEY'))
        models=bool(env.get(name+'_PLANNER_MODEL') and env.get(name+'_CODER_MODEL'))
        free=env.get(name+'_FREE_ONLY')=='1'
        result[name.lower()]={'credential_configured':key,'models_configured':models,'explicit_free_only':free,
                             'eligible_by_config':key and models and free}
    return result

def publish(snapshot,env):
    spec=importlib.util.spec_from_file_location("runner_report",Path(__file__).with_name("runner-report.py"))
    runner=importlib.util.module_from_spec(spec);spec.loader.exec_module(runner)
    audience=runner.WORKER+'/api/runner/provider-readiness'
    run=env.get('GITHUB_RUN_ID','')
    if not re.fullmatch(r'[0-9]{1,18}',run):return False
    opener=urllib.request.build_opener(runner.NoRedirect)
    try:
        auth=runner.oidc_token(env,opener,audience)
        data=json.dumps({'run_id':run,**snapshot}).encode()
        req=urllib.request.Request(audience,data=data,headers={'Authorization':auth,'Content-Type':'application/json','User-Agent':'GameDevAgent-Readiness/1.0'})
        with opener.open(req,timeout=30) as res:
            result=json.loads(res.read(1024))
        if result.get('saved') is True:
            print('Actual provider readiness published to private panel.')
            return True
    except urllib.error.HTTPError as error:
        print('Provider readiness callback HTTP '+str(error.code))
    except (OSError,ValueError,KeyError):
        print('Provider readiness callback unavailable')
    return False

def main():
    quota=free_quota_status(os.environ.get('OPENROUTER_API_KEY',''))
    print('Free quota state:',quota['state'])
    if 'remaining' in quota:print('Free requests remaining:',quota['remaining'])
    if 'status' in quota:print('OpenRouter quota endpoint HTTP:',quota['status'])
    alternatives=configured_alternatives(os.environ)
    for name,status in alternatives.items():
        print('%s: credential=%s models=%s explicit_free_only=%s eligible_by_config=%s (billing not verified)'%(name,*[str(status[k]).lower() for k in ('credential_configured','models_configured','explicit_free_only','eligible_by_config')]))
    if '--publish' in sys.argv and not publish({'openrouter':quota,'alternatives':alternatives},os.environ):return 1
    return 0
if __name__=='__main__':raise SystemExit(main())
