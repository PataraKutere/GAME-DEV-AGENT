import io,json,unittest,urllib.error
from unittest.mock import patch
from agent.providers import free_quota_status,Provider
class Reply(io.BytesIO):
    def __enter__(self):return self
    def __exit__(self,*args):self.close()
class QuotaStatusTest(unittest.TestCase):
    def test_actual_counter_vs_missing(self):
        with patch('agent.providers.http_open',return_value=Reply(b'{"data":{"free_model_daily_requests":{"remaining":0}}}')):
            self.assertEqual(free_quota_status('fixture'),{'state':'known','remaining':0})
        with patch('agent.providers.http_open',return_value=Reply(b'{"data":{}}')):
            self.assertEqual(free_quota_status('fixture'),{'state':'counter_not_reported'})
    def test_auth_error_vs_network(self):
        with patch('agent.providers.http_open',side_effect=urllib.error.HTTPError('https://example.invalid',403,'no',None,None)):
            self.assertEqual(free_quota_status('fixture'),{'state':'http_error','status':403})
        with patch('agent.providers.http_open',side_effect=OSError()):
            self.assertEqual(free_quota_status('fixture'),{'state':'network_unavailable'})
    def test_free_provider_inference_hard_zero_price(self):
        with patch.dict('os.environ',{'OPENROUTER_API_KEY':'fixture'}):
            p=Provider('openrouter','openrouter/free','openrouter/free')
            with patch('agent.providers.http_open',return_value=Reply(b'{"model":"example/model:free","usage":{"cost":0},"choices":[{"finish_reason":"stop","message":{"content":"ok"}}]}')) as send:
                self.assertEqual(p.ask('plan','fixture','fixture'),'ok')
                body=json.loads(send.call_args.args[0].data)
                self.assertEqual(body['model'],'openrouter/free')
                self.assertEqual(body['provider']['max_price'],{'prompt':0,'completion':0,'request':0})
                self.assertNotIn('models',body)
