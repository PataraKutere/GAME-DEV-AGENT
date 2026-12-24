import importlib.util,io,json,pathlib,unittest
spec=importlib.util.spec_from_file_location('e2e',pathlib.Path(__file__).resolve().parents[1]/'scripts/e2e-recovered.py')
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
class Reply(io.BytesIO):
    def __enter__(self):return self
    def __exit__(self,*args):self.close()
class Fake:
    def __init__(self,response):self.requests=[];self.response=response
    def open(self,req,timeout):
        self.requests.append(req)
        if len(self.requests)==1:return Reply(b'{"value":"fixture.token.signed"}')
        return Reply(json.dumps(self.response).encode())
env={'GITHUB_RUN_ID':'123','ACTIONS_ID_TOKEN_REQUEST_URL':'https://pipelines.actions.githubusercontent.com/token','ACTIONS_ID_TOKEN_REQUEST_TOKEN':'fake'}
class RecoveryProtocolTest(unittest.TestCase):
    def test_no_caller_supplied_source_or_task(self):
        f=Fake({'id':p.JOB,'status':'dispatched','run_id':'456','event_count':1})
        self.assertEqual(p.state(env,'start',f)['run_id'],'456')
        self.assertEqual(f.requests[1].full_url,p.AUDIENCE)
        self.assertEqual(json.loads(f.requests[1].data),{'run_id':'123','action':'start'})
    def test_wrong_job_rejected(self):
        f=Fake({'id':'wrong','status':'verified','run_id':'456','event_count':1})
        with self.assertRaises(ValueError):p.state(env,'status',f)
    def test_invalid_run_or_event_count_rejected(self):
        for response in [{'id':p.JOB,'status':'verified','run_id':'https://wrong','event_count':1},{'id':p.JOB,'status':'verified','run_id':'456','event_count':31}]:
            with self.assertRaises(ValueError):p.state(env,'status',Fake(response))
