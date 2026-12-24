import json, tempfile, unittest
from pathlib import Path
from unittest.mock import Mock
from agent.green2d import initialize,validate_locked,validate_config,configure,CONFIG
from agent.orchestrator import git
class GreenTemplateTests(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
  self.root=Path(self.temp.name)/"game";initialize(self.root)
  for args in (("init","-q"),("config","user.name","Fixture"),("config","user.email","fixture@localhost"),("add","."),("commit","-qm","base")):git(self.root,*args)
 def test_model_only_changes_six_validated_parameters(self):
  config={"title":"Mavi Enerji","goal":6,"time_limit":60,"health":4,"difficulty":"easy","accent":"cyan"}
  provider=Mock();provider.ask.return_value=json.dumps(config)
  report=self.root.parent/"report.json"
  self.assertTrue(configure(provider,self.root,"Mavi enerji, altı hedef",report))
  self.assertEqual(json.loads((self.root/CONFIG).read_text()),config)
  self.assertEqual(git(self.root,"diff","HEAD~1","--name-only").strip(),CONFIG)
  self.assertTrue(validate_locked(self.root))
 def test_source_lock_rejects_code_edits_and_config_escape(self):
  d=json.loads((self.root/CONFIG).read_text())
  for bad in ({**d,"goal":99},{**d,"health":True},{**d,"code":"print(1)"},{**d,"title":"<script>"}):
   with self.assertRaises(ValueError):validate_config(bad)
  (self.root/"src/main.gd").write_text("extends Node2D\n")
  with self.assertRaisesRegex(ValueError,"Locked game source changed"):validate_locked(self.root)
