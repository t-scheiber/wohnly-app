"""Defer export answers to App Store Connect for each Apple platform."""
import json
import plistlib
import sys
from pathlib import Path


def check(path):
    if path.suffix == ".json":
        ios = json.loads(path.read_bytes())["expo"]["ios"]
        info = ios.get("infoPlist", {})
        if "usesNonExemptEncryption" in ios.get("config", {}):
            raise SystemExit(f"{path}: remove the Expo export override")
    else:
        info = plistlib.loads(path.read_bytes())
    if {"ITSAppUsesNonExemptEncryption", "ITSEncryptionExportComplianceCode"} & info.keys():
        raise SystemExit(f"{path}: unexpected export metadata, check the platform declaration")


if __name__ == "__main__":
    for name in sys.argv[1:] or ["app.json", "apps/mobile/app.json", "apps/desktop/tauri/Info.plist"]:
        check(Path(name))
