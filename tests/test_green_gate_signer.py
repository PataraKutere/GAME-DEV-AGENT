"""Independent gate regression: multiple scheme labels are not multiple signers."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace
from zipfile import ZipFile
from agent.provenance import sha
spec=importlib.util.spec_from_file_location("green_gate",Path(__file__).resolve().parents[1]/"scripts/green-gate-report.py")
gate=importlib.util.module_from_spec(spec);spec.loader.exec_module(gate)
A="a"*64
B="b"*64
def output(a=A,b=A):
    return ("Verified using v2 scheme (APK Signature Scheme v2): true\n"
            "Verified using v3 scheme (APK Signature Scheme v3): true\n"
            "Number of signers: 1\n"
            f"V2 Signer: certificate SHA-256 digest: {a}\n"
            f"V3.0 Signer: certificate SHA-256 digest: {b}\n")
class IndependentSigningTest(unittest.TestCase):
    def verify(self,text,expected=A):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);apk=root/"game-arm64-debug.apk"
            # Intentionally tiny test fixture, not a generated or playable APK.
            with ZipFile(apk,"w") as z:
                z.writestr("AndroidManifest.xml",b"fixture");z.writestr("lib/arm64-v8a/libfixture.so",b"fixture")
            (root/"game-arm64-debug.apk.signing.json").write_text(json.dumps({"certificate_sha256":expected,"apk_sha256":sha(apk)}))
            with patch.object(gate.subprocess,"run",side_effect=[SimpleNamespace(),SimpleNamespace(stdout=text)]):
                return gate.verify_downloaded_apk(root,Path("/fixture/tools"))
    def test_sdk37_same_single_signer(self):
        self.assertGreater(self.verify(output()),0)
    def test_reject_mismatched_receipt_or_second_signer(self):
        for text,cert in [(output(),B),(output(A,B),A),(output().replace("Number of signers: 1","Number of signers: 2"),A),(output().replace("v3): true","v3): false"),A)]:
            with self.subTest(text=text,cert=cert),self.assertRaises(ValueError):
                self.verify(text,cert)
