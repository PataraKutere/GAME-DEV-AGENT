"""Regression for Android 14+ network-constrained persistent notification jobs."""
import pathlib
import unittest
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parents[1]
NS = "{http://schemas.android.com/apk/res/android}"


def required_schedule_permissions(manifest):
    """A target 34+ APK must declare network state and boot permissions."""
    sdk = manifest.find("uses-sdk")
    target = int(sdk.get(NS + "targetSdkVersion"))
    granted = {element.get(NS + "name") for element in manifest.findall("uses-permission")}
    required = {"android.permission.RECEIVE_BOOT_COMPLETED"}
    if target >= 34:
        required.add("android.permission.ACCESS_NETWORK_STATE")
    return required - granted


class NotificationManifestTest(unittest.TestCase):
    def test_installed_package_has_schedule_and_delivery_permissions(self):
        manifest = ET.parse(ROOT / "AndroidManifest.xml").getroot()
        self.assertEqual(required_schedule_permissions(manifest), set())
        permissions = {element.get(NS + "name") for element in manifest.findall("uses-permission")}
        self.assertIn("android.permission.POST_NOTIFICATIONS", permissions)
        self.assertIn("android.permission.INTERNET", permissions)
        services = manifest.findall("application/service")
        scheduler = next(s for s in services if s.get(NS + "name").endswith(".JobNotifications"))
        self.assertEqual(scheduler.get(NS + "permission"), "android.permission.BIND_JOB_SERVICE")

    def test_prior_manifest_fails_android_14_rule_despite_notification_permission(self):
        manifest = ET.parse(ROOT / "AndroidManifest.xml").getroot()
        network_permission = next(p for p in manifest.findall("uses-permission")
                                  if p.get(NS + "name") == "android.permission.ACCESS_NETWORK_STATE")
        manifest.remove(network_permission)
        self.assertEqual(required_schedule_permissions(manifest), {"android.permission.ACCESS_NETWORK_STATE"})

if __name__ == "__main__":
    unittest.main()
