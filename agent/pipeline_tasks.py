"""Recognize narrowly-defined build-only planner tasks.

APK export is a trusted isolated pipeline operation, never a model-generated
source edit. A mixed implementation/build request must not be skipped.
"""
import re

def _normal(value):
    return " ".join(value.strip().casefold().split()) if isinstance(value,str) else ""

# Deliberately narrow. Exact old plans may contain one of these purely
# packaging-only steps. Unknown or mixed tasks remain code work.
_BUILD_TITLES={"build apk","export apk","package apk","build android apk","export android apk","package android apk"}
_BUILD_ACCEPTANCE=re.compile(
    r"(?:(?:android )?(?:arm64 )?apk (?:is )?(?:successfully )?(?:built|exported|packaged)(?: and ready for (?:deployment|installation|delivery))?[.!]?|"
    r"(?:build|export|package) (?:the )?(?:android )?(?:arm64 )?apk(?: successfully)?[.!]?)"
)

def build_only(task,engine):
    return engine=="godot" and isinstance(task,dict) and _normal(task.get("title")) in _BUILD_TITLES and bool(_BUILD_ACCEPTANCE.fullmatch(_normal(task.get("acceptance"))))
