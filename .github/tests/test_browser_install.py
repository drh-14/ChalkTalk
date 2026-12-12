"""Execute the real CI install step against disposable APT files and commands."""

import json
import os
from pathlib import Path
import stat
import subprocess
import tempfile
import unittest

WORKFLOW = Path(__file__).resolve().parents[1] / "workflows/ci.yml"
# Psych and JSON ship with Ruby on the hosted Ubuntu image; no pip/gem install.
JOB = json.loads(subprocess.check_output([
    "ruby", "-ryaml", "-rjson", "-e",
    'puts JSON.generate(YAML.load_file(ARGV[0])["jobs"]["answer-browser"])',
    str(WORKFLOW),
], text=True))
INSTALL = next(step["run"] for step in JOB["steps"] if step["name"] == "Install Chromium")
OFFICIAL = (
    "deb [arch=amd64,arm64,armhf signed-by=/usr/share/keyrings/microsoft-prod.gpg] "
    "https://packages.microsoft.com/ubuntu/24.04/prod noble main\n"
)


class BrowserInstallTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.sources = self.root / "sources.list.d"
        self.sources.mkdir()
        self.production = self.sources / "microsoft-prod.list"
        self.production.write_text(OFFICIAL)
        self.production.chmod(0o640)
        self.unrelated = {
            "ubuntu.sources": "Types: deb\nURIs: http://archive.ubuntu.com/ubuntu\nSuites: noble\nComponents: main universe\n",
            "vscode.list": "deb [signed-by=/usr/share/keyrings/microsoft.gpg] https://packages.microsoft.com/repos/code stable main\n",
            "other.list": "deb https://example.invalid/ubuntu noble main\n",
        }
        for name, content in self.unrelated.items():
            (self.sources / name).write_text(content)
        self.bin = self.root / "bin"
        self.bin.mkdir()
        self.command("sudo", '#!/bin/sh\nexec "$@"\n')
        self.command("npx", f'''#!{os.sys.executable}
import json, os, pathlib, signal, sys
root = pathlib.Path(os.environ["APT_SOURCES_DIR"])
(root.parent / "invocation.json").write_text(json.dumps(sys.argv[1:]))
# Model apt update's fatal refresh of the unrelated Microsoft feed.
if (root / "microsoft-prod.list").exists():
    print("Microsoft Noble InRelease: 403 Forbidden", file=sys.stderr)
    sys.exit(100)
for name, content in json.loads(os.environ["UNRELATED_SOURCES"]).items():
    assert (root / name).read_text() == content, name
if os.environ.get("INSTALL_SIGNAL"):
    os.kill(os.getppid(), getattr(signal, os.environ["INSTALL_SIGNAL"]))
sys.exit(int(os.environ.get("INSTALL_STATUS", "0")))
''')

    def command(self, name, script):
        path = self.bin / name
        path.write_text(script)
        path.chmod(0o755)

    def run_install(self, **extra):
        return subprocess.run(["bash", "-e", "-c", INSTALL], env={
            **os.environ,
            "PATH": f"{self.bin}:{os.environ['PATH']}",
            "APT_SOURCES_DIR": str(self.sources),
            "UNRELATED_SOURCES": json.dumps(self.unrelated),
            **extra,
        }, capture_output=True, text=True, timeout=10)

    def test_excludes_only_production_feed_and_restores_exact_file(self):
        before = self.production.stat()
        result = self.run_install()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.production.read_text(), OFFICIAL)
        after = self.production.stat()
        self.assertEqual((after.st_uid, after.st_gid, stat.S_IMODE(after.st_mode)),
                         (before.st_uid, before.st_gid, stat.S_IMODE(before.st_mode)))
        for name, content in self.unrelated.items():
            self.assertEqual((self.sources / name).read_text(), content)
        self.assertEqual(json.loads((self.root / "invocation.json").read_text()),
                         ["playwright", "install", "--with-deps", "chromium", "--only-shell"])
        self.assertEqual(sorted(p.name for p in self.sources.iterdir()),
                         sorted(["microsoft-prod.list", *self.unrelated]))

    def test_restores_after_installer_failure(self):
        before = self.production.stat()
        result = self.run_install(INSTALL_STATUS="42")
        self.assertEqual(result.returncode, 42, result.stderr)
        self.assertEqual(self.production.read_text(), OFFICIAL)
        self.assertEqual(self.production.stat().st_ino, before.st_ino)

    def test_restores_after_catchable_interruptions(self):
        for signal_name, status in [("SIGTERM", 143), ("SIGINT", 130)]:
            with self.subTest(signal=signal_name):
                result = self.run_install(INSTALL_SIGNAL=signal_name)
                self.assertEqual(result.returncode, status, result.stderr)
                self.assertEqual(self.production.read_text(), OFFICIAL)

    def test_absent_production_source_does_not_mutate_other_sources(self):
        self.production.unlink()
        result = self.run_install()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(sorted(p.name for p in self.sources.iterdir()), sorted(self.unrelated))

    def test_official_entry_with_comments_and_blank_lines_is_restored_byte_for_byte(self):
        content = "# Microsoft package feed\n\n" + OFFICIAL + "  # retained comment\n"
        self.production.write_text(content)
        result = self.run_install()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.production.read_bytes(), content.encode())

    def assert_refused_without_mutation(self):
        before = {p.name: (p.lstat(), p.read_bytes() if p.is_file() else None)
                  for p in self.sources.iterdir()}
        result = self.run_install()
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / "invocation.json").exists(), result.stderr)
        self.assertEqual(set(p.name for p in self.sources.iterdir()), set(before))
        for name, (metadata, content) in before.items():
            path = self.sources / name
            after = path.lstat()
            self.assertEqual(
                (after.st_mode, after.st_uid, after.st_gid, after.st_ino, after.st_mtime_ns),
                (metadata.st_mode, metadata.st_uid, metadata.st_gid, metadata.st_ino, metadata.st_mtime_ns),
            )
            if content is not None:
                self.assertEqual(path.read_bytes(), content)

    def test_refuses_malformed_mixed_duplicate_and_near_match_sources(self):
        for content in [
            "", "# comment only\n", "deb malformed\n", OFFICIAL * 2,
            OFFICIAL + self.unrelated["vscode.list"],
            OFFICIAL.replace("https:", "http:"),
            OFFICIAL.replace("/prod ", "/production "),
            OFFICIAL.replace("packages.microsoft.com/", "packages.microsoft.com.example.invalid/"),
            OFFICIAL.replace("noble", "jammy"),
            OFFICIAL.replace("signed-by=/usr/share/keyrings/microsoft-prod.gpg", "trusted=yes"),
        ]:
            with self.subTest(content=content):
                self.production.write_text(content)
                self.assert_refused_without_mutation()

    def test_refuses_deb822_alternative_even_alongside_known_list(self):
        alternative = self.sources / "microsoft-prod.sources"
        alternative.write_text("Types: deb\nURIs: https://packages.microsoft.com/ubuntu/24.04/prod\nSuites: noble\nComponents: main\n")
        self.assert_refused_without_mutation()

    def test_refuses_non_regular_and_symlink_sources(self):
        self.production.unlink()
        self.production.mkdir()
        self.assert_refused_without_mutation()
        self.production.rmdir()
        for target in [self.sources / "vscode.list", self.root / "missing"]:
            with self.subTest(target=target):
                self.production.symlink_to(target)
                self.assert_refused_without_mutation()
                self.production.unlink()

    def test_cleanup_failure_is_visible_and_preserves_recoverable_original(self):
        self.command("sudo", '#!/bin/sh\nif [ "$1" = mv ] && [ "$4" = "$APT_SOURCES_DIR/microsoft-prod.list" ]; then exit 73; fi\nexec "$@"\n')
        result = self.run_install()
        self.assertNotEqual(result.returncode, 0)
        saved = list(self.sources.glob(".microsoft-prod.*/microsoft-prod.list"))
        self.assertEqual(len(saved), 1)
        self.assertEqual(saved[0].read_text(), OFFICIAL)

    def test_disable_failure_leaves_original_intact_and_skips_install(self):
        self.command("sudo", '#!/bin/sh\nif [ "$1" = mv ]; then exit 72; fi\nexec "$@"\n')
        result = self.run_install()
        self.assertEqual(result.returncode, 72, result.stderr)
        self.assertEqual(self.production.read_text(), OFFICIAL)
        self.assertFalse((self.root / "invocation.json").exists())
        self.assertEqual(sorted(p.name for p in self.sources.iterdir()),
                         sorted(["microsoft-prod.list", *self.unrelated]))


if __name__ == "__main__":
    unittest.main()
