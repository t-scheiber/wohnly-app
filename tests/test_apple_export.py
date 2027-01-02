import json
import os
import shutil
import plistlib
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from scripts import apple_export_scope as scope


class AppleExportTests(unittest.TestCase):
    def test_artifact_checks(self):
        with TemporaryDirectory() as folder:
            for name in ("app.json", "Info.plist"):
                path = Path(folder) / name
                for info, accepted in [
                    ({}, True),
                    ({"ITSAppUsesNonExemptEncryption": False}, False),
                    ({"ITSAppUsesNonExemptEncryption": True}, False),
                    ({"ITSEncryptionExportComplianceCode": ""}, False),
                ]:
                    if name.endswith(".json"):
                        path.write_text(json.dumps({"expo": {"ios": {"infoPlist": info}}}))
                    else:
                        path.write_bytes(plistlib.dumps(info, fmt=plistlib.FMT_BINARY))
                    check = subprocess.run(
                        [sys.executable, "scripts/check-apple-export.py", path], capture_output=True
                    )
                    self.assertEqual(check.returncode == 0, accepted, (name, info))

    def test_release_scope(self):
        # Exercise real Git objects to include modes, renames and unrelated files.
        root = Path.cwd()
        with TemporaryDirectory() as folder:
            original = scope.MIGRATION
            os.chdir(folder)
            try:
                scope.git("init", "-q")
                scope.git("config", "user.name", "Test")
                scope.git("config", "user.email", "test@example.invalid")
                path = Path("app.json")
                path.write_text('{"ITSAppUsesNonExemptEncryption":false}')
                scope.git("add", ".")
                scope.git("commit", "-qm", "base")
                base = scope.git("rev-parse", "HEAD").decode().strip()
                path.write_text("{}")
                Path("scripts").mkdir()
                shutil.copyfile(root / scope.SCRIPT, scope.SCRIPT)
                scope.git("add", ".")
                scope.git("commit", "-qm", "remove export default")
                expected = scope.fingerprint(base)
                with patch.object(scope, "MIGRATION", expected):
                    # Insert the digest as it would appear in the reviewed tree.
                    script = Path(scope.SCRIPT)
                    script.write_text(script.read_text().replace(original, expected))
                    scope.git("commit", "-qam", "identify exact patch")
                    self.assertTrue(scope.metadata_only("push", base))
                    self.assertFalse(scope.metadata_only("workflow_dispatch", base))
                    self.assertFalse(scope.metadata_only("pull_request", base))
                    self.assertFalse(scope.metadata_only("push", ""))
                    self.assertFalse(scope.metadata_only("push", "HEAD~1"))
                    with patch.object(scope, "git", side_effect=subprocess.CalledProcessError(1, "git")):
                        self.assertFalse(scope.metadata_only("push", "unknown"))
                    for extra in ("app.json", "other.ts", scope.SCRIPT):
                        Path(extra).write_text("extra change")
                        scope.git("add", ".")
                        scope.git("commit", "-qm", "mixed change")
                        self.assertFalse(scope.metadata_only("push", base))
                        scope.git("reset", "--hard", "HEAD~1")
            finally:
                os.chdir(root)
