import importlib.util
import pathlib
import io
import json
import unittest
import urllib.error
spec=importlib.util.spec_from_file_location('runner_report',pathlib.Path(__file__).resolve().parents[1]/'scripts/runner-report.py')
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
class Reply(io.BytesIO):
    def __enter__(self):return self
    def __exit__(self,*args):self.close()
class Transport:
    def __init__(self,statuses):self.statuses=iter(statuses);self.requests=[]
    def open(self,req,timeout):
        self.requests.append(req);status,marker=next(self.statuses)
        if status!=200:raise urllib.error.HTTPError(req.full_url,status,'error',{'X-GDA-Response':marker},None)
        return Reply(b'{"runner":"accepted","github":"accepted"}')
class RunnerReportTest(unittest.TestCase):
    def test_403_edge_uses_only_known_same_app_proxy(self):
        t=Transport([(403,''),(200,'1'),(400,'1')])
        self.assertTrue(r.send({'RUNNER_TOKEN':'fake'},check=True,opener=t))
        self.assertEqual([x.full_url for x in t.requests],[r.WORKER+'/api/runner/check',r.PAGES+'/api/runner/check',r.PAGES+'/api/report'])
    def test_real_report_route_is_checked_without_valid_job(self):
        t=Transport([(200,'1'),(400,'1')]);self.assertTrue(r.send({'RUNNER_TOKEN':'fake'},check=True,opener=t));self.assertEqual(t.requests[-1].data,b'{}')
    def test_post_403_is_not_success(self):
        t=Transport([(200,'1'),(403,'')]);self.assertFalse(r.send({'RUNNER_TOKEN':'fake'},check=True,opener=t))
    def test_application_auth_failure_not_retried(self):
        t=Transport([(401,'1')])
        self.assertFalse(r.send({'RUNNER_TOKEN':'fake'},check=True,opener=t));self.assertEqual(len(t.requests),1)
    def test_unsafe_destination_no_token_sent(self):
        t=Transport([])
        with self.assertRaises(ValueError):r.send({'PANEL_URL':'https://evil.example','RUNNER_TOKEN':'fake'},check=True,opener=t)
        self.assertEqual(t.requests,[])
    def test_no_redirect(self):
        self.assertIsNone(r.NoRedirect().redirect_request(None,None,302,'',{},'https://evil.example'))
    def test_no_credential_no_http(self):
        self.assertFalse(r.send({},check=True,opener=Transport([])))

class OidcProbeTest(unittest.TestCase):
    def test_credential_sent_to_exact_audience_and_fixed_origin_only(self):
        class Probe:
            def __init__(self):self.requests=[]
            def open(self,req,timeout):
                self.requests.append(req)
                if len(self.requests)==1:return Reply(b'{"value":"signed.fixture.jwt"}')
                return Reply(b'{"oidc":"accepted","sync":{"checked":2,"matched":1,"failed":0}}')
        p=Probe()
        env={'GITHUB_RUN_ID':'123','ACTIONS_ID_TOKEN_REQUEST_URL':'https://pipelines.actions.githubusercontent.com/token?api-version=test','ACTIONS_ID_TOKEN_REQUEST_TOKEN':'gh-fixture'}
        self.assertTrue(r.check_oidc(env,p))
        self.assertIn(r.urllib.parse.quote(r.DIAGNOSTIC_AUDIENCE,safe=''),p.requests[0].full_url)
        self.assertEqual(p.requests[1].full_url,r.DIAGNOSTIC_AUDIENCE)
        self.assertEqual(p.requests[1].get_header('Authorization'),'OIDC signed.fixture.jwt')
        self.assertEqual(json.loads(p.requests[1].data),{'run_id':'123'})
    def test_unsafe_oidc_endpoint_is_rejected_without_fetch(self):
        self.assertFalse(r.check_oidc({'GITHUB_RUN_ID':'123','ACTIONS_ID_TOKEN_REQUEST_URL':'https://evil.test/'},Transport([])))

class ProgressProbeTest(unittest.TestCase):
    def test_two_fixed_origins_no_valid_job(self):
        t=Transport([(400,"1"),(400,"1")])
        self.assertTrue(r.check_progress({"RUNNER_TOKEN":"fake"},t))
        self.assertEqual([x.full_url for x in t.requests],[r.WORKER+"/api/runner/progress",r.PAGES+"/api/runner/progress"])
        self.assertTrue(all(x.data==b"{}" for x in t.requests))
    def test_auth_failure_not_counted(self):
        self.assertFalse(r.check_progress({"RUNNER_TOKEN":"fake"},Transport([(400,"1"),(401,"1")])))
    def test_edge_error_not_counted(self):
        self.assertFalse(r.check_progress({"RUNNER_TOKEN":"fake"},Transport([(400,""),(400,"1")])))

class ExactVerifiedReportTest(unittest.TestCase):
    def test_runner_retries_only_gate_pending_and_requires_exact_acknowledgement(self):
        from unittest.mock import patch
        job='12345678-1234-1234-1234-123456789abc';h='a'*64
        data={'id':job,'status':'verified','run_attempt':1,'apk_sha256':h}
        class GateTransport:
            def __init__(self):self.requests=[]
            def open(self,req,timeout):
                self.requests.append(req)
                if len(self.requests)==1:raise urllib.error.HTTPError(req.full_url,425,'pending',{'X-GDA-Response':'1'},None)
                return Reply(json.dumps({'updated':0,'idempotent':True,'idempotency_key':job+':1:'+h,'apk_sha256':h}).encode())
        t=GateTransport()
        with patch.object(r.time,'sleep'):
            self.assertTrue(r.send({'RUNNER_TOKEN':'fake'},data,opener=t))
        self.assertEqual(len(t.requests),2);self.assertEqual(t.requests[0].data,t.requests[1].data)
        class WrongAck:
            def open(self,req,timeout):return Reply(b'{"updated":0,"idempotent":true,"apk_sha256":"wrong"}')
        self.assertFalse(r.send({'RUNNER_TOKEN':'fake'},data,opener=WrongAck()))

    def test_verified_runner_uses_exact_gate_hash_and_attempt(self):
        from unittest.mock import patch
        job='12345678-1234-1234-1234-123456789abc';h='b'*64
        env={'JOB_ID':job,'GITHUB_RUN_ID':'12','GITHUB_RUN_ATTEMPT':'2','GATE_REQUIRED':'true','GENERATE':'success','VERIFY':'success','GREEN_GATE':'success','GATE_APK_SHA256':h}
        with patch.dict(r.os.environ,env,clear=True),patch.object(r,'send',return_value=True) as send,patch.object(r.sys,'argv',['runner-report.py']):
            self.assertEqual(r.main(),0);p=send.call_args.args[1];self.assertEqual(p['apk_sha256'],h);self.assertEqual(p['run_attempt'],2)
        with patch.dict(r.os.environ,{**env,'GATE_APK_SHA256':''},clear=True),patch.object(r,'send') as send,patch.object(r.sys,'argv',['runner-report.py']):
            self.assertEqual(r.main(),1);send.assert_not_called()
