import os, unittest
from unittest.mock import patch
from agent.providers import ModelRouter

class RouterTests(unittest.TestCase):
    @patch.dict(os.environ, {}, clear=True)
    def test_no_config(self):
        with self.assertRaises(ValueError): ModelRouter()

    @patch.dict(os.environ, {'OPENROUTER_API_KEY':'test','OPENROUTER_PLANNER_MODEL':'test:free','OPENROUTER_CODER_MODEL':'test:free'}, clear=True)
    def test_free_route(self):
        router = ModelRouter()
        with patch.object(router.providers[0], 'ask', return_value='ok'):
            self.assertEqual(router.ask('plan','system','prompt'),'ok')

    @patch.dict(os.environ, {'OPENROUTER_API_KEY':'test','OPENROUTER_PLANNER_MODEL':'paid','OPENROUTER_CODER_MODEL':'paid'}, clear=True)
    def test_paid_rejected(self):
        with self.assertRaises(ValueError): ModelRouter()
