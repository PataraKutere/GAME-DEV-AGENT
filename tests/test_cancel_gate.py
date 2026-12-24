import json,unittest,urllib.error
from unittest.mock import Mock,patch
from agent.cancel_gate import check,guard,GuardedProvider,WORKER,PAGES
class Reply:
    def __init__(self,value):self.value=value
    def __enter__(self):return self
    def __exit__(self,*a):return False
    def read(self,n):return json.dumps(self.value).encode()

def env():
    return {"GDA_CANCEL_ENFORCE":"1","JOB_ID":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","GITHUB_RUN_ID":"123","GDA_CANCEL_TOKEN":"fixture"}

class GateTests(unittest.TestCase):
    def test_verified_false_allows_work(self):
        o=Mock();o.open.return_value=Reply({"cancel_requested":False})
        check(env(),o);request=o.open.call_args.args[0]
        self.assertEqual(request.full_url,WORKER+"/api/runner/cancel-intent")
        self.assertEqual(json.loads(request.data),{"job_id":env()["JOB_ID"],"run_id":"123"})
    def test_user_intent_stops_before_new_model_call(self):
        p=Mock();g=GuardedProvider(p)
        with patch("agent.cancel_gate.check",side_effect=SystemExit("cancelled")):
            with self.assertRaises(SystemExit):g.ask("code","s","p")
        p.ask.assert_not_called()
    def test_true_response_or_unverified_response_stops(self):
        for value in ({"cancel_requested":True},{"cancel_requested":"false"},{"other":False}):
            o=Mock();o.open.return_value=Reply(value)
            with self.subTest(value=value),self.assertRaises(SystemExit):check(env(),o)
    def test_edge_fallback_and_verified_deny(self):
        o=Mock();o.open.side_effect=[urllib.error.HTTPError(WORKER,403,"edge",{},None),Reply({"cancel_requested":False})]
        check(env(),o);self.assertEqual(o.open.call_args.args[0].full_url,PAGES+"/api/runner/cancel-intent")
        o=Mock();o.open.side_effect=urllib.error.HTTPError(WORKER,401,"auth",{"X-GDA-Response":"1"},None)
        with self.assertRaises(SystemExit):check(env(),o)
        self.assertEqual(o.open.call_count,1)
    def test_unknown_origins_or_missing_token_do_not_send(self):
        for e in ({**env(),"PANEL_URL":"https://evil.invalid"},{**env(),"GDA_CANCEL_TOKEN":""}):
            o=Mock()
            with self.assertRaises(SystemExit):check(e,o)
            o.open.assert_not_called()
    def test_manual_workflows_preserved(self):
        o=Mock();check({},o);check({**env(),"JOB_ID":""},o);o.open.assert_not_called()
if __name__=="__main__":unittest.main()
