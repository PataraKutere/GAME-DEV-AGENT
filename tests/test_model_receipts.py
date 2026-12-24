import unittest
from unittest.mock import patch
from agent.providers import ModelRouter,QuotaDeferred
from agent.orchestrator import receipts
class FakeProvider:
    def __init__(self,name,answer=True):
        self.name=name;self.answer=answer;self.key="fixture";self.response_metadata=[]
    def ask(self,role,system,prompt):
        if not self.answer: raise ValueError("bad result")
        self.response_metadata.append({"role":role,"model":"fixture-model","cost":0,"local":self.name=="local_cpu","secret":"not copied to report"})
        return "[]"
class ReceiptTests(unittest.TestCase):
    def test_actual_fallback_receipt_only(self):
        r=ModelRouter.__new__(ModelRouter);r.providers=[FakeProvider("openrouter",False),FakeProvider("local_cpu")];r.calls=0;r.response_metadata=[]
        with patch("agent.providers.free_remaining",return_value=0):
            self.assertEqual(r.ask("code","s","p"),"[]")
        self.assertEqual(receipts(r),[{"provider":"local_cpu","role":"code","model":"fixture-model","reported_cost":0,"local":True}])
    def test_no_fabricated_success_when_local_fails(self):
        r=ModelRouter.__new__(ModelRouter);r.providers=[FakeProvider("openrouter"),FakeProvider("local_cpu",False)];r.calls=0;r.response_metadata=[]
        with patch("agent.providers.free_remaining",return_value=0):
            with self.assertRaisesRegex(QuotaDeferred,"local CPU fallback did not complete"):
                r.ask("code","s","p")
        self.assertEqual(receipts(r),[])
