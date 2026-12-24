import hashlib
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from agent.local_cpu import LocalCpuProvider,grammar_safe_schema
from agent.providers import ModelRouter

class FakeEngine:
    def __init__(self, **kwargs):
        assert kwargs["n_gpu_layers"]==0 and kwargs["verbose"] is False
    def tokenize(self, data): return list(data)
    def create_chat_completion(self, **kwargs):
        assert kwargs["stream"] is True
        yield {"choices":[{"finish_reason":None,"delta":{"content":"["}}]}
        yield {"choices":[{"finish_reason":None,"delta":{"content":"]"}}]}
        yield {"choices":[{"finish_reason":"stop","delta":{}}]}

class LocalCpuTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.path=Path(self.temp.name)/"model.gguf"
        self.path.write_bytes(b"GGUF fixture only, not a model")
        self.checksum=hashlib.sha256(self.path.read_bytes()).hexdigest()
    def tearDown(self): self.temp.cleanup()
    def test_reject_tampered_model(self):
        with self.assertRaisesRegex(ValueError, "checksum"): LocalCpuProvider(self.path)
    def test_lazy_local_only_no_key(self):
        with patch("agent.local_cpu.MODEL_SHA256",self.checksum):
            p=LocalCpuProvider(self.path,FakeEngine)
            self.assertIsNone(p.engine)
            self.assertEqual(p.ask("plan","short","short"),"[]")
            self.assertEqual(p.response_metadata[0]["cost"],0)
            self.assertTrue(p.response_metadata[0]["local"])
    def test_context_refusal(self):
        with patch("agent.local_cpu.MODEL_SHA256",self.checksum):
            p=LocalCpuProvider(self.path,FakeEngine)
            with self.assertRaisesRegex(ValueError,"context"):
                p.ask("plan","short","x"*25000)
    def test_router_uses_local_on_zero_quota(self):
        with patch("agent.local_cpu.MODEL_SHA256",self.checksum),patch.dict(os.environ,{"OPENROUTER_API_KEY":"fixture","GDA_LOCAL_MODEL_PATH":str(self.path)},clear=True),patch("agent.providers.free_remaining",return_value=0):
            r=ModelRouter()
            self.assertEqual([x.name for x in r.providers],["openrouter","local_cpu"])
            r.providers[-1].factory=FakeEngine
            self.assertEqual(r.ask("plan","short","short"),"[]")
    def test_incomplete_stream_rejected(self):
        class Incomplete(FakeEngine):
            def create_chat_completion(self, **kwargs):
                yield {"choices":[{"finish_reason":"length","delta":{"content":"["}}]}
        with patch("agent.local_cpu.MODEL_SHA256",self.checksum):
            p=LocalCpuProvider(self.path,Incomplete)
            with self.assertRaisesRegex(ValueError,"truncated"):
                p.ask("plan","short","short")
            self.assertFalse(p.response_metadata)
    def test_cumulative_time_budget_is_distinct_from_truncated_single_answer(self):
        with patch("agent.local_cpu.MODEL_SHA256",self.checksum),patch("agent.local_cpu.TOTAL_SECONDS",10),patch("agent.local_cpu.time.monotonic",side_effect=[0,0,0,11]):
            p=LocalCpuProvider(self.path,FakeEngine)
            with self.assertRaisesRegex(RuntimeError,"time budget exhausted"):
                p.ask("plan","short","short")
            self.assertFalse(p.response_metadata)
    def test_creator_larger_but_bounded_local_window(self):
        with patch("agent.local_cpu.MODEL_SHA256",self.checksum),patch.dict(os.environ,{"GDA_TEMPLATE_PROFILE":"creator3d"}),patch("agent.local_cpu.TOTAL_SECONDS",10),patch("agent.local_cpu.CREATOR_SECONDS",900),patch("agent.local_cpu.time.monotonic",side_effect=[0,11,11,12,12,12,12]):
            p=LocalCpuProvider(self.path,FakeEngine)
            self.assertEqual(p.ask("code","short","short"),"[]")
            self.assertTrue(p.creator)
    def test_long_string_schema_bounds_do_not_expand_native_grammar(self):
        schema={"type":"object","additionalProperties":False,"required":["edits"],"properties":{"edits":{"type":"array","maxItems":2,"items":{"type":"object","required":["new","path"],"properties":{"new":{"type":"string","minLength":1,"maxLength":16000},"path":{"type":"string","enum":["src/main.gd"]}}}}}}
        converted=grammar_safe_schema(schema)
        item=converted["properties"]["edits"]["items"]["properties"]
        self.assertEqual(item["new"],{"type":"string"})
        self.assertEqual(item["path"]["enum"],["src/main.gd"])
        self.assertEqual(converted["properties"]["edits"]["maxItems"],2)
        self.assertEqual(schema["properties"]["edits"]["items"]["properties"]["new"]["maxLength"],16000)
        observed=[]
        class CheckSchema(FakeEngine):
            def create_chat_completion(self,**kwargs):
                observed.append(kwargs["response_format"]["schema"])
                yield from super().create_chat_completion(**kwargs)
        with patch("agent.local_cpu.MODEL_SHA256",self.checksum):
            provider=LocalCpuProvider(self.path,CheckSchema)
            provider.ask("code","short","short",schema=schema)
        self.assertEqual(observed,[converted])

    def test_no_model_not_implicitly_downloaded(self):
        with patch.dict(os.environ,{},clear=True):
            with self.assertRaises(ValueError): ModelRouter()

class LocalDecisionTests(unittest.TestCase):
    def test_default_low_or_unknown_free_quota(self):
        import importlib.util
        path=Path(__file__).resolve().parents[1]/"scripts/local-cpu-decision.py"
        spec=importlib.util.spec_from_file_location("decision",path);mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
        for status in ({"state":"known","remaining":0},{"state":"known","remaining":3},{"state":"not_configured"},{"state":"network_unavailable"}):
            self.assertTrue(mod.local_needed(status))
        self.assertFalse(mod.local_needed({"state":"known","remaining":4}))
        self.assertFalse(mod.local_needed({"state":"known","remaining":0},optout="0"))
        self.assertFalse(mod.local_needed({"state":"known","remaining":0},mode="gemini"))
