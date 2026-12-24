import json,os,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from agent.green2d import initialize,validate_locked,version_for,CONFIG,validate_config,legacy_3d_files,manifest_version,LEGACY_3D_VERSION,LEGACY_3D_V2,LEGACY_3D_V3,LEGACY_3D_V4
from agent.diff_scope_guard import capture,check
from agent.diagnostics import known_context

class Green3DTest(unittest.TestCase):
    def test_locked_profiles_match_distinct_canonical_hashes(self):
        self.assertEqual(version_for('green2d'),'26dc27b6375bc7f9ab6676594bc9d0eeb3e5f8924d8fe9e893b780b089b7f1f1')
        self.assertEqual(version_for('3d_starter'),'0be3bcebe210f604b89c5cd16d4a71be925741cd613a5e0e3867cee569667e94')
        self.assertEqual(manifest_version(legacy_3d_files(LEGACY_3D_V2)),LEGACY_3D_V2)
        self.assertEqual(manifest_version(legacy_3d_files(LEGACY_3D_V3)),LEGACY_3D_V3)
        self.assertEqual(manifest_version(legacy_3d_files(LEGACY_3D_V4)),LEGACY_3D_V4)
        self.assertEqual(manifest_version(legacy_3d_files()),LEGACY_3D_VERSION)
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)/'game';initialize(root,'3d_starter');self.assertTrue(validate_locked(root,'3d_starter'))
            receipt=capture(root,True);self.assertEqual(receipt['policy'],'locked3d')
            config=json.loads((root/CONFIG).read_text());config['camera_mode']='follow';(root/CONFIG).write_text(json.dumps(config));self.assertEqual(check(root,receipt),[CONFIG]);self.assertEqual(validate_config({**config,'combat_mode':'arena'},camera=True,combat=True,waves=True,theme=True)['combat_mode'],'arena');self.assertEqual(validate_config({**config,'combat_mode':'unknown'},camera=True,combat=True,waves=True,theme=True)['combat_mode'],'collect');self.assertEqual(validate_config(config,camera=True,combat=True,waves=True,theme=True)['camera_mode'],'follow');self.assertEqual(validate_config({**config,'camera_mode':'unknown'},camera=True,combat=True,waves=True,theme=True)['camera_mode'],'topdown')
            with self.assertRaises(ValueError):validate_locked(root,'green2d')
            (root/'src/main.gd').write_text('extends Node3D\n')
            with self.assertRaises(ValueError):check(root,receipt)
    def test_error_memory_version_cannot_cross_profile(self):
        now=1000;value={'schema':2,'template_version':version_for('3d_starter'),'scope':'a'*64,'entries':[{'fingerprint':'b'*64,'expires_at':now+1000}]}
        with patch.dict(os.environ,{'GDA_TEMPLATE_PROFILE':'green2d'}):self.assertIsNone(known_context(json.dumps(value),now))
        with patch.dict(os.environ,{'GDA_TEMPLATE_PROFILE':'3d_starter'}):self.assertEqual(known_context(json.dumps(value),now)['known'],{'b'*64})

    def test_legacy_3d_context_is_pinned_not_merged_with_new(self):
        now=1000;value={'schema':2,'template_version':LEGACY_3D_VERSION,'scope':'a'*64,'entries':[{'fingerprint':'b'*64,'expires_at':now+1000}]}
        with patch.dict(os.environ,{'GDA_TEMPLATE_PROFILE':'3d_starter','GDA_TEMPLATE_VERSION':version_for('3d_starter')}):self.assertIsNone(known_context(json.dumps(value),now))
        with patch.dict(os.environ,{'GDA_TEMPLATE_PROFILE':'3d_starter','GDA_TEMPLATE_VERSION':LEGACY_3D_VERSION}):self.assertEqual(known_context(json.dumps(value),now)['known'],{'b'*64})

    def test_wave_count_bounded_and_legacy_excludes_new_parameter(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)/'game';initialize(root,'3d_starter')
            config=json.loads((root/CONFIG).read_text())
            for value in (1,2,3):
                self.assertEqual(validate_config({**config,'wave_count':value},camera=True,combat=True,waves=True,theme=True)['wave_count'],value)
            for value in (0,4,-1,1.5,True,'3',None):
                self.assertEqual(validate_config({**config,'wave_count':value},camera=True,combat=True,waves=True,theme=True)['wave_count'],1)
            config.pop('arena_theme');config.pop('wave_count')
            self.assertEqual(validate_config(config,camera=True,combat=True,waves=True,theme=True)['wave_count'],1)
            self.assertNotIn('wave_count',validate_config(config,camera=True,combat=True))
            with self.assertRaises(ValueError):validate_config({**config,'wave_count':2},camera=True,combat=True)

    def test_arena_theme_defaults_and_old_wave_schema(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)/'game';initialize(root,'3d_starter')
            config=json.loads((root/CONFIG).read_text())
            self.assertEqual(validate_config({**config,'arena_theme':'neon'},camera=True,combat=True,waves=True,theme=True)['arena_theme'],'neon')
            self.assertEqual(validate_config({**config,'arena_theme':'unknown'},camera=True,combat=True,waves=True,theme=True)['arena_theme'],'default')
            with self.assertRaises(ValueError):validate_config(config,camera=True,combat=True,waves=True)
            config.pop('arena_theme');config['wave_count']=3
            self.assertNotIn('arena_theme',validate_config(config,camera=True,combat=True,waves=True))
            self.assertEqual(validate_config(config,camera=True,combat=True,waves=True,theme=True)['arena_theme'],'default')

    def test_explicit_title_from_real_instruction(self):
        from agent.green2d import explicit_game_title
        self.assertEqual(explicit_game_title("3D arena oyunu: NEON KORİDOR. camera_mode: follow, combat_mode: arena"),"NEON KORİDOR")
        self.assertEqual(explicit_game_title("CRYSTAL RUN isimli basit oyun geliştir"),"CRYSTAL RUN")
        self.assertIsNone(explicit_game_title("camera_mode: follow; wave_count: 3"))
        self.assertIsNone(explicit_game_title("oyunu: <script>alert(1)</script>"))

    def test_locked_configuration_keeps_user_named_game_when_model_returns_default(self):
        from unittest.mock import Mock
        from agent.orchestrator import git
        from agent.green2d import configure
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)/'game';initialize(root,'3d_starter')
            for args in (('init','-q'),('config','user.name','Fixture'),('config','user.email','fixture@localhost'),('add','.'),('commit','-qm','base')):git(root,*args)
            candidate=json.loads((root/CONFIG).read_text())
            candidate.update(title='3D STARTER',camera_mode='follow',combat_mode='arena',wave_count=3,arena_theme='neon')
            provider=Mock();provider.ask.return_value=json.dumps(candidate)
            self.assertTrue(configure(provider,root,'3D arena oyunu: NEON KORİDOR. camera_mode: follow, combat_mode: arena, wave_count: 3',Path(tmp)/'report.json'))
            self.assertEqual(json.loads((root/CONFIG).read_text()),{**candidate,'title':'NEON KORİDOR'})
            self.assertTrue(validate_locked(root,'3d_starter'))
            self.assertEqual(git(root,'diff','HEAD~1','--name-only').strip(),CONFIG)
