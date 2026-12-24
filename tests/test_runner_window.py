import os,unittest,tempfile,hashlib
from pathlib import Path
from unittest.mock import patch,Mock
from agent.runner_window import trusted_deadline
from agent.local_cpu import LocalCpuProvider
from agent.providers import ModelRouter,QuotaDeferred

ENV={"GITHUB_ACTIONS":"true","GDA_PROGRESS_WINDOW":"1","GDA_TEMPLATE_PROFILE":"creator3d","GDA_RUNNER_DEADLINE_EPOCH":"1100"}
class WindowTests(unittest.TestCase):
    def test_trusted_deadline_requires_public_workflow_flag_and_valid_window(self):
        self.assertEqual(trusted_deadline(ENV,wall=1000,monotonic=50),150)
        self.assertEqual(trusted_deadline(ENV,wall=1200,monotonic=50),-50)
        for key,value in (("GDA_PROGRESS_WINDOW","0"),("GITHUB_ACTIONS","false"),("GDA_TEMPLATE_PROFILE","green2d"),("GDA_RUNNER_DEADLINE_EPOCH","9999999999")):
            self.assertIsNone(trusted_deadline({**ENV,key:value},wall=1000,monotonic=50))
    def test_local_router_does_not_stop_at_artificial_call_ceiling(self):
        r=ModelRouter.__new__(ModelRouter)
        r.calls=80;r.remote_calls=25;r.runner_deadline=1000;r.response_metadata=[]
        remote=Mock(name="remote");remote.name="openrouter"
        local=Mock(name="local");local.name="local_cpu";local.ask.return_value="answer"
        r.providers=[remote,local]
        with patch("agent.providers.time.monotonic",return_value=10),patch.object(r,"_cached_free_remaining",return_value=None):
            self.assertEqual(r.ask("code","x","y"),"answer")
        remote.ask.assert_not_called();local.ask.assert_called_once()
        with patch("agent.providers.time.monotonic",return_value=1001),patch.object(r,"_cached_free_remaining",return_value=None):
            with self.assertRaises(QuotaDeferred) as cm:r.ask("code","x","y")
        self.assertEqual(cm.exception.reason,"local_cpu_budget")
    def test_slow_but_progressing_tokens_continue_beyond_old_per_call_limit(self):
        class Engine:
            def __init__(self,**kw):pass
            def tokenize(self,data):return list(data)
            def create_chat_completion(self,**kw):
                for part in ("[","]"):
                    yield {"choices":[{"delta":{"content":part},"finish_reason":None}]}
                yield {"choices":[{"delta":{},"finish_reason":"stop"}]}
        with tempfile.TemporaryDirectory() as d:
            model=Path(d)/"model";model.write_bytes(b"GGUF test")
            checksum=hashlib.sha256(model.read_bytes()).hexdigest()
            # A fake monotonic clock advances 120s between tokens, 240s total.
            # No signals are installed in this test; actual token stream logic
            # is verified without waiting minutes.
            with patch.dict(os.environ,ENV),patch("agent.local_cpu.MODEL_SHA256",checksum),patch("agent.local_cpu.trusted_deadline",return_value=1000),patch("agent.local_cpu.threading.current_thread",return_value=None),patch("agent.local_cpu.time.monotonic",side_effect=[0,0,0,120,240,241,242]):
                p=LocalCpuProvider(model,Engine,variant="1.5b");p.calls=99
                self.assertEqual(p.ask("code","short","short"),"[]")
                self.assertEqual(p.calls,100)
