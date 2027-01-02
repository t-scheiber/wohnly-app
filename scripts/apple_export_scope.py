"""Recognize the export metadata migration without releasing unchanged apps."""
import hashlib
import os
import subprocess
from pathlib import Path


# Only this precise migration can omit the web and desktop releases. Git's
# raw diff covers old and new blob IDs, modes and paths, including deletions.
# Normalize this file's own digest to avoid a self-reference.
MIGRATION = "aa568621ef0fe9abf46ae2df0a5d7dc36e738072400519b2f80c862115fd0f72"
SCRIPT = "scripts/apple_export_scope.py"


def git(*args):
    return subprocess.check_output(["git", *args])


def fingerprint(before):
    delta = git("diff", "--raw", "--no-abbrev", "--no-renames", "-z", before, "HEAD", "--")
    script = git("show", f"HEAD:{SCRIPT}")
    normalized = script.replace(MIGRATION.encode(), b"0" * 64, 1)
    blob = git("rev-parse", f"HEAD:{SCRIPT}").strip()
    normalized_id = hashlib.sha256(normalized).hexdigest().encode()
    return hashlib.sha256(delta.replace(blob, normalized_id)).hexdigest()


def metadata_only(event, before):
    if event != "push" or not before:
        return False
    try:
        return fingerprint(before) == MIGRATION
    except subprocess.CalledProcessError:
        return False


if __name__ == "__main__":
    result = metadata_only(os.environ["GITHUB_EVENT_NAME"], os.environ.get("BEFORE_SHA"))
    with Path(os.environ["GITHUB_OUTPUT"]).open("a") as out:
        print(f"metadata_only={str(result).lower()}", file=out)
