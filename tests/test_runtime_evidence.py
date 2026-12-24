import json,tempfile,unittest
from pathlib import Path
from agent.runtime_evidence import validate,from_log
from agent.provenance import write_receipt,verify_receipt
def sample():
    return {"schema":1,"kind":"godot_runtime_launch","engine_version":"4.8-stable (official)","main_scene":"res://main.tscn","root_type":"Node3D","frames_observed":12,"node_count":3,"node_count_capped":False,"node_types":{"Node3D":1,"Camera3D":1,"Label":1},"mesh_instances":0,"controls":1,"collision_objects":0,"camera_3d_active":True,"camera_2d_active":False,"input_actions":["ui_left"],"full_gameplay_verified":False,"physical_device_verified":False}
class RuntimeEvidenceTests(unittest.TestCase):
    def test_real_report_schema(self):
        self.assertEqual(from_log("Godot\nGDA_RUNTIME_PROBE "+json.dumps(sample())+"\n")["node_count"],3)
    def test_no_fake_full_gameplay_or_phone_pass(self):
        for field in ("full_gameplay_verified","physical_device_verified"):
            r=sample();r[field]=True
            with self.assertRaisesRegex(ValueError,"cannot verify"):validate(r)
    def test_error_duplicate_absent_and_inconsistent_inventory_rejected(self):
        line="GDA_RUNTIME_PROBE "+json.dumps(sample())
        for log in ("ordinary log",line+"\n"+line,"ERROR: inaccessible data\n"+line):
            with self.assertRaises(ValueError):from_log(log)
        r=sample();r["node_count"]=4
        with self.assertRaises(ValueError):validate(r)
    def test_input_observation_is_measured_and_bounded(self):
        r=sample();r["schema"]=2
        r["input_observation"]={"status":"observed","action":"ui_right","frames_per_phase":18,"idle_moving":0,"input_moving":1,"new_moving":1}
        self.assertEqual(validate(r)["input_observation"]["new_moving"],1)
        r["input_observation"]["new_moving"]=2
        with self.assertRaisesRegex(ValueError,"motion counts"):validate(r)
    def test_no_movement_is_honest_not_gameplay_failure(self):
        r=sample();r["schema"]=2
        r["input_observation"]={"status":"observed","action":"ui_right","frames_per_phase":18,"idle_moving":0,"input_moving":0,"new_moving":0}
        self.assertFalse(validate(r)["full_gameplay_verified"])
        r["input_observation"]["status"]="no_supported_action"
        with self.assertRaises(ValueError):validate(r)
    def test_receipt_binds_evidence_file(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);(root/"src").mkdir();(root/"src/main.gd").write_text("extends Node3D\n");(root/"game-arm64-debug.apk").write_bytes(b"fixture")
            p=root/"game-runtime-probe.json";p.write_text(json.dumps(sample()))
            receipt=write_receipt(root,"godot")
            self.assertIn("runtime_probe_sha256",receipt)
            self.assertFalse(receipt["full_mission_verified"])
            self.assertEqual(verify_receipt(root,"godot")["verification_scope"],"artifact_integrity_and_runtime_launch")
            r=sample();r["camera_3d_active"]=False;p.write_text(json.dumps(r))
            with self.assertRaisesRegex(ValueError,"Runtime observation hash mismatch"):verify_receipt(root,"godot")
