import json,tempfile,unittest
from pathlib import Path
from agent.diff_scope_guard import capture,check,fresh_locked,MAX_LEGACY_FILES,MAX_LEGACY_BYTES
from agent.green2d import initialize,CONFIG

class ScopeGuardTests(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
  self.root=Path(self.temp.name)/"game";initialize(self.root)
 def test_locked_valid_json_only(self):
  baseline=fresh_locked();d=json.loads((self.root/CONFIG).read_text());d["title"]="Yeni Enerji"
  (self.root/CONFIG).write_text(json.dumps(d))
  self.assertEqual(check(self.root,baseline),[CONFIG])
 def test_locked_code_profile_and_export_rejected(self):
  baseline=fresh_locked()
  (self.root/"export_presets.cfg").write_text("changed")
  with self.assertRaises(ValueError):check(self.root,baseline)
  (self.root/"src/main.gd").write_text("extends Node2D")
  with self.assertRaises(ValueError):check(self.root,baseline)
 def test_locked_marker_removal_rejected(self):
  baseline=fresh_locked();(self.root/"demirgame-profile.json").unlink()
  with self.assertRaises((OSError,ValueError)):check(self.root,baseline)
 def test_hidden_cache_bypass_rejected(self):
  baseline=fresh_locked()
  (self.root/"src/dist").mkdir();(self.root/"src/dist/leak.js").write_text("bad")
  with self.assertRaises(ValueError):check(self.root,baseline)
  (self.root/".secret").write_text("not allowed")
  with self.assertRaises(ValueError):check(self.root,baseline)
 def test_output_injection_rejected(self):
  baseline=fresh_locked();(self.root/"game-arm64-debug.apk").write_bytes(b"bad")
  with self.assertRaisesRegex(ValueError,"Unexpected build output"):check(self.root,baseline)
 def test_symlink_hardlink_rejected(self):
  import os
  baseline=fresh_locked();link=self.root/"src/link.gd";link.symlink_to(self.root/"src/main.gd")
  with self.assertRaises(ValueError):check(self.root,baseline)
  link.unlink();os.link(self.root/"src/main.gd",link)
  with self.assertRaises(ValueError):check(self.root,baseline)
 def legacy(self):
  d=Path(self.temp.name)/"legacy";d.mkdir();(d/"src").mkdir();(d/"src/a.gd").write_text("old");(d/"project.godot").write_text("base")
  return d
 def test_legacy_requires_authorization_and_rejects_non_src(self):
  d=self.legacy()
  with self.assertRaisesRegex(ValueError,"explicitly"):capture(d,False)
  b=capture(d,False,True)
  (d/"src/a.gd").write_text("new")
  self.assertEqual(check(d,b),["src/a.gd"])
  (d/"project.godot").write_text("tampered")
  with self.assertRaisesRegex(ValueError,"approved source"):check(d,b)
 def test_legacy_bounded_files(self):
  d=self.legacy();b=capture(d,False,True)
  for i in range(MAX_LEGACY_FILES+1):(d/"src"/f"n{i}.gd").write_text("new")
  with self.assertRaisesRegex(ValueError,"limit"):check(d,b)
 def test_legacy_bounded_bytes(self):
  d=self.legacy();b=capture(d,False,True);(d/"src/a.gd").write_text("x"*MAX_LEGACY_BYTES)
  with self.assertRaisesRegex(ValueError,"limit"):check(d,b)

if __name__=="__main__":unittest.main()
