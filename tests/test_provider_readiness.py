import importlib.util,pathlib,unittest
spec=importlib.util.spec_from_file_location('provider_readiness',pathlib.Path(__file__).resolve().parents[1]/'scripts/provider-readiness.py')
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
class ProviderReadinessTest(unittest.TestCase):
    def test_requires_key_models_and_explicit_free_opt_in(self):
        env={'GEMINI_API_KEY':'secret-placeholder','GEMINI_PLANNER_MODEL':'configured','GEMINI_CODER_MODEL':'configured','GEMINI_FREE_ONLY':'1','NVIDIA_API_KEY':'secret-placeholder','NVIDIA_FREE_ONLY':'1'}
        result=p.configured_alternatives(env)
        self.assertTrue(result['gemini']['eligible_by_config'])
        self.assertFalse(result['nvidia']['eligible_by_config'])
        self.assertNotIn('secret-placeholder',str(result))
        env['GEMINI_FREE_ONLY']='0'
        self.assertFalse(p.configured_alternatives(env)['gemini']['eligible_by_config'])
