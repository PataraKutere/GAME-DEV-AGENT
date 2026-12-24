import importlib.util
import pathlib
import unittest
spec=importlib.util.spec_from_file_location('signing',pathlib.Path(__file__).resolve().parents[1]/'scripts/apk-signing-cert.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
A='a'*64
B='b'*64
class SigningTest(unittest.TestCase):
    def test_older_sdk(self):
        self.assertEqual(m.single_fingerprint('Number of signers: 1\nSigner #1 certificate SHA-256 digest: '+A+'\n'),A)
    def test_actual_new_sdk(self):
        self.assertEqual(m.single_fingerprint('Number of signers: 1\nV3.0 Signer: certificate SHA-256 digest: '+A+'\n'),A)
    def test_same_cert_across_schemes(self):
        self.assertEqual(m.single_fingerprint('Number of signers: 1\nV2 Signer: certificate SHA-256 digest: '+A+'\nV3.0 Signer: certificate SHA-256 digest: '+A+'\n'),A)
    def test_reject_mismatched_and_missing(self):
        for text in ['Number of signers: 2\nV3.0 Signer: certificate SHA-256 digest: '+A,'Number of signers: 1\nV2 Signer: certificate SHA-256 digest: '+A+'\nV3.0 Signer: certificate SHA-256 digest: '+B,'Number of signers: 1','']:
            with self.assertRaises(ValueError):m.single_fingerprint(text)
