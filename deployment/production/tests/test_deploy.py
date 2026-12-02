import os
import json
import pathlib
import subprocess
import tempfile
import time
import unittest

SHA = "a" * 40
OTHER = "b" * 40
SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "deploy.sh"


class DeploymentScriptTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = pathlib.Path(self.temporary.name)
        self.bin = self.root / "bin"
        self.bin.mkdir()
        (self.root / "shared").mkdir()
        (self.root / "shared" / "production.env").write_text("DOMAIN=joinchalktalk.com\n")
        self.log = self.root / "calls"
        self.write_executable(
            "git",
            """#!/bin/sh
echo "$RUN_ID git $*" >> "$TEST_CALLS"
case "$*" in
  'ls-remote '* )
    remote="$REMOTE_SHA"
    if [ "$ADVANCE_MAIN_AFTER_BUILD" = 1 ] && [ "$(grep -c 'git ls-remote' "$TEST_CALLS")" -ge 3 ]; then remote="$OTHER_SHA"; fi
    printf '%s\trefs/heads/main\n' "$remote" ;;
  'clone '* ) for last; do :; done; mkdir -p "$last/deployment/production"; cp "$TEST_INPUTS"/setup-lifecycle.sh "$last/deployment/production/"; cp "$TEST_INPUTS"/Dockerfile.* "$last/deployment/production/" ;;
  *'rev-parse HEAD'*) echo "${CHECKOUT_SHA:-$REMOTE_SHA}" ;;
  *'status --porcelain'*) [ "$FAIL_STATUS" != 1 ] || exit 1; [ "$DIRTY_CHECKOUT" != 1 ] || echo ' M fixture' ;;
esac
""",
        )
        self.write_executable("docker", SCRIPT.with_name("tests").joinpath("deploy_docker_fixture.py").read_text())
        self.write_executable("sudo", """#!/bin/sh
echo "$RUN_ID sudo $*" >> "$TEST_CALLS"
[ "$FAIL_SETUP" != 1 ] || exit 1
if [ "$DRAIN_SETUP_STDIN" = 1 ]; then cat >/dev/null; fi
[ "$1" = -n ] && [ "$2" = bash ] || exit 1
[ -f "$3" ] || exit 1
case "$4" in /*) ;; *) exit 1 ;; esac
[ "$4" != / ] || exit 1
printf '%s\\n' "$4 $5 $6" > "$CHALKTALK_DEPLOY_ROOT/setup-arguments"
""")
        self.write_executable("flock", "#!/bin/sh\necho \"$RUN_ID flock $*\" >> \"$TEST_CALLS\"\npython3 -c 'import fcntl; fcntl.flock(9, fcntl.LOCK_EX)'\n")
        self.env = {
            **os.environ,
            "PATH": str(self.bin) + os.pathsep + os.environ["PATH"],
            "CHALKTALK_DEPLOY_ROOT": str(self.root),
            "TEST_CALLS": str(self.log),
            "REMOTE_SHA": SHA,
            "OTHER_SHA": OTHER,
            "DEPLOY_SHA": SHA,
            "ACTIVE_SHA_FILE": str(self.root / "active.sha"),
            "RUN_ID": "single",
            "DOCKER_VERSION": "28.1.0",
            "TEST_INPUTS": str(SCRIPT.parent),
        }

        for key in tuple(self.env):
            if key.startswith("LIFECYCLE_"):
                self.env.pop(key)

    def write_executable(self, name, body):
        path = self.bin / name
        path.write_text(body)
        path.chmod(0o755)

    def run_script(self, phase, sha=SHA, **env):
        return subprocess.run(
            ["bash", str(SCRIPT), phase, sha],
            capture_output=True,
            text=True,
            env={**self.env, **env},
        )

    def calls(self):
        return self.log.read_text() if self.log.exists() else ""

    def test_deployment_hold_blocks_stage_before_mutation_but_not_finish(self):
        state = self.root / 'maintenance'
        state.mkdir()
        (state / 'deployment.hold').write_text('operator\n')
        failed = self.run_script('stage', CHALKTALK_MAINTENANCE_STATE=str(state))
        self.assertNotEqual(failed.returncode, 0)
        self.assertFalse((self.root / 'releases').exists())
        self.assertEqual(self.calls(), '')
        (state / 'deployment.hold').unlink()
        self.assertEqual(self.run_script('stage', CHALKTALK_MAINTENANCE_STATE=str(state)).returncode, 0)
        (state / 'deployment.hold').write_text('operator\n')
        self.assertEqual(self.run_script('finish', CHALKTALK_MAINTENANCE_STATE=str(state)).returncode, 0)
        self.assertTrue((state / 'deployment.hold').exists())

    def test_update_hold_does_not_block_deployment(self):
        state = self.root / 'maintenance'
        state.mkdir()
        (state / 'update.hold').write_text('operator\n')
        result = self.run_script('stage', CHALKTALK_MAINTENANCE_STATE=str(state))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue((state / 'update.hold').exists())

    def test_host_lock_failure_is_bounded_and_has_no_release_mutation(self):
        self.write_executable('flock', '#!/bin/sh\necho "$*" >> "$TEST_CALLS"\nexit 1\n')
        for phase in ('stage', 'finish'):
            with self.subTest(phase=phase):
                result = self.run_script(phase)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse((self.root / 'releases').exists())
                self.assertFalse((self.root / 'shared/pending.sha').exists())
                self.assertIn('-w 600', self.calls())

    def test_exact_release_build_smoke_finish_and_repeat(self):
        result = self.run_script("stage")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("docker build", self.calls())
        self.assertLess(self.calls().index("flock -x -w 600 9"), self.calls().index("docker build"))
        self.assertIn(" up -d --wait", self.calls())
        self.assertIn("apps/api/dist/deployment/smoke.js " + SHA, self.calls())
        self.assertEqual((self.root / "shared" / "pending.sha").read_text().strip(), SHA)
        self.assertEqual(self.run_script("finish").returncode, 0)
        self.assertEqual((self.root / "shared" / "deployed.sha").read_text().strip(), SHA)
        self.log.unlink()
        self.assertEqual(self.run_script("stage").returncode, 0)
        self.assertNotIn(" up -d", self.calls())
        self.assertNotIn("smoke.js", self.calls())

    def events(self):
        return [json.loads(line) for line in (self.root / "docker-events.jsonl").read_text().splitlines()]

    def test_derived_context_preparation_and_immutable_start(self):
        result = self.run_script("stage", LIFECYCLE_RELEASE_ID=OTHER,
                                 LIFECYCLE_API_IMAGE_DIGEST="stale",
                                 LIFECYCLE_WORKER_IMAGE_DIGEST="stale",
                                 LIFECYCLE_COLLABORATION_IMAGE_DIGEST="stale")
        self.assertEqual(result.returncode, 0, result.stderr)
        events = self.events()
        expected = {"api": "1", "worker": "2", "collaboration": "3"}
        for event in events:
            args = event["args"]
            if args[0] == "compose":
                self.assertEqual(event["env"]["LIFECYCLE_RELEASE_ID"], SHA)
                self.assertEqual(event["env"]["LIFECYCLE_HOST_ROOT"], str(self.root / "shared/lifecycle"))
                for role, digit in expected.items():
                    self.assertEqual(event["env"]["LIFECYCLE_" + role.upper() + "_IMAGE_DIGEST"], "sha256:" + digit * 64)
            if args[0] == "run":
                for flag in ("--network", "none", "--read-only", "--entrypoint", "node"):
                    self.assertIn(flag, args)
                self.assertNotIn("-v", args)
                self.assertNotIn("--env-file", args)
        calls = self.calls()
        self.assertLess(calls.index("docker build"), calls.index(" config --quiet"))
        self.assertLess(calls.index("setup-lifecycle.sh"), calls.index(" config --quiet"))
        self.assertIn(str(self.root / "releases" / SHA / "deployment/production/setup-lifecycle.sh"), calls)
        self.assertEqual((self.root / "setup-arguments").read_text().strip(), str(self.root / "shared/lifecycle") + " 1000 1000")
        up = next(e["args"] for e in events if "up" in e["args"])
        self.assertIn("--no-build", up)
        self.assertEqual(up[up.index("--pull") + 1], "never")
        self.log.unlink()
        self.assertEqual(self.run_script("finish").returncode, 0)
        self.assertNotIn("docker build", self.calls())
        self.assertNotIn("sudo", self.calls())
        self.assertNotIn("docker run", self.calls())
        self.assertNotIn(" up ", self.calls())

    def test_pre_start_failure_matrix(self):
        cases = [
            ({"FAIL_BUILD": "1"}, "build failed"),
            ({"FAIL_INSPECT": "1"}, "missing image"),
            *[({"IMAGE_ID_OVERRIDE": value}, "Invalid immutable image ID") for value in ("", "sha256:" + "0" * 64, "latest", "sha256:" + "A" * 64)],
            ({"FAIL_UID": "1"}, "uid discovery failed"),
            *[({"WRITER_OWNER": value}, "Invalid non-root writer ownership") for value in ("0:1000", "1000:0", "node:node", "", "1000:1000 extra")],
            ({"MISMATCH_OWNER": "1"}, "Writer ownership differs"),
            ({"FAIL_SETUP": "1"}, ""),
            ({"LIFECYCLE_HOST_ROOT": "/"}, ""),
            ({"FAIL_CONFIG": "1"}, "config failed"),
        ]
        for overrides, message in cases:
            with self.subTest(overrides=overrides):
                self.log.unlink(missing_ok=True)
                result = self.run_script("stage", **overrides)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(message, result.stderr)
                self.assertNotIn(" up -d", self.calls())
                self.assertFalse((self.root / "shared/pending.sha").exists())
                self.assertFalse((self.root / "shared/deployed.sha").exists())

    def test_actual_writer_mismatch_withholds_pending_marker(self):
        cases = ({"ACTUAL_IMAGE": "sha256:" + "9" * 64},
                 {"ADVERTISED_RELEASE": OTHER}, {"ADVERTISED_DIGEST": "sha256:" + "9" * 64},
                 {"MISSING_CONTAINER": "api"}, {"AMBIGUOUS_CONTAINER": "api"},
                 {"DUPLICATE_ENV": "1"})
        for overrides in cases:
            with self.subTest(overrides=overrides):
                self.log.unlink(missing_ok=True)
                result = self.run_script("stage", **overrides)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(" up -d", self.calls())
                self.assertFalse((self.root / "shared/pending.sha").exists())

    def test_fresh_finish_rejects_missing_or_repointed_tags_and_container_mismatch(self):
        result = self.run_script("stage")
        self.assertEqual(result.returncode, 0, result.stderr)
        for overrides in ({"FAIL_INSPECT": "1"}, {"IMAGE_ID_OVERRIDE": "sha256:" + "9" * 64},
                          {"ACTUAL_IMAGE": "sha256:" + "9" * 64}, {"ADVERTISED_RELEASE": OTHER},
                          {"AMBIGUOUS_CONTAINER": "worker"}, {"MISSING_CONTAINER": "collaboration"}):
            with self.subTest(overrides=overrides):
                self.log.unlink(missing_ok=True)
                result = self.run_script("finish", **overrides)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse((self.root / "shared/deployed.sha").exists())
                self.assertNotIn("docker build", self.calls())
                self.assertNotIn("sudo", self.calls())
                self.assertNotIn(" up ", self.calls())
        self.assertEqual(self.run_script("finish").returncode, 0)

    def test_rejects_docker_before_28_prior_to_compose_start(self):
        failed = self.run_script("stage", DOCKER_VERSION="27.5.1")
        self.assertNotEqual(failed.returncode, 0)
        self.assertIn("Docker Engine 28", failed.stderr)
        self.assertNotIn(" up -d", self.calls())
        self.log.unlink()
        passed = self.run_script("stage", DOCKER_VERSION="28.0.0")
        self.assertEqual(passed.returncode, 0, passed.stderr)

    def test_streamed_stage_preserves_script_after_interactive_smoke(self):
        result = subprocess.run(
            ["bash", "-s", "--", "stage", SHA],
            input=SCRIPT.read_text(),
            capture_output=True,
            text=True,
            env={**self.env, "DRAIN_SMOKE_STDIN": "1", "DRAIN_DISCOVERY_STDIN": "1", "DRAIN_SETUP_STDIN": "1"},
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("smoke.js", self.calls())
        self.assertEqual((self.root / "shared" / "pending.sha").read_text().strip(), SHA)
        self.assertIn("Release started", result.stdout)
        self.assertEqual(self.run_script("finish").returncode, 0)
        self.assertEqual((self.root / "shared" / "deployed.sha").read_text().strip(), SHA)

    def test_stale_success_marker_restores_release_without_resending_email(self):
        self.assertEqual(self.run_script("stage").returncode, 0)
        self.assertEqual(self.run_script("finish").returncode, 0)
        (self.root / "active.sha").write_text(OTHER)
        self.log.unlink()

        result = self.run_script("stage")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(" up -d --wait", self.calls())
        self.assertNotIn("smoke.js", self.calls())
        self.assertEqual((self.root / "shared" / "deployed.sha").read_text().strip(), SHA)
        self.assertFalse((self.root / "shared" / "pending.sha").exists())
        self.assertEqual(self.run_script("finish").returncode, 0)
        self.assertEqual((self.root / "active.sha").read_text().strip(), SHA)

    def test_new_sha_recreates_unchanged_containers_before_finish(self):
        (self.root / "active.sha").write_text(OTHER)

        staged = self.run_script("stage", UNCHANGED_COMPOSE="1")
        self.assertEqual(staged.returncode, 0, staged.stderr)
        self.assertEqual((self.root / "active.sha").read_text().strip(), SHA)
        self.assertEqual(self.run_script("finish").returncode, 0)
        self.assertEqual((self.root / "shared" / "deployed.sha").read_text().strip(), SHA)

        self.log.unlink()
        repeated = self.run_script("stage", UNCHANGED_COMPOSE="1")
        self.assertEqual(repeated.returncode, 0, repeated.stderr)
        self.assertNotIn(" up -d", self.calls())
        self.assertNotIn("smoke.js", self.calls())

    def test_failed_restore_preserves_previous_smoke_result(self):
        self.assertEqual(self.run_script("stage").returncode, 0)
        self.assertEqual(self.run_script("finish").returncode, 0)
        (self.root / "active.sha").write_text(OTHER)
        self.assertNotEqual(self.run_script("stage", FAIL_UP="1").returncode, 0)
        self.assertEqual((self.root / "shared" / "deployed.sha").read_text().strip(), SHA)
        self.log.unlink()
        self.assertEqual(self.run_script("stage").returncode, 0)
        self.assertNotIn("smoke.js", self.calls())

    def test_finish_rejects_stale_success_or_pending_marker(self):
        self.assertEqual(self.run_script("stage").returncode, 0)
        (self.root / "active.sha").write_text(OTHER)
        pending = self.run_script("finish")
        self.assertNotEqual(pending.returncode, 0)
        self.assertIn("Pending release is not running", pending.stderr)
        self.assertFalse((self.root / "shared" / "deployed.sha").exists())

        (self.root / "active.sha").write_text(SHA)
        self.assertEqual(self.run_script("finish").returncode, 0)
        (self.root / "active.sha").write_text(OTHER)
        marked = self.run_script("finish")
        self.assertNotEqual(marked.returncode, 0)
        self.assertIn("Marked release is not running", marked.stderr)

    def test_repeat_checks_each_running_service(self):
        self.assertEqual(self.run_script("stage").returncode, 0)
        self.assertEqual(self.run_script("finish").returncode, 0)
        for service in ("web", "api", "worker", "collaboration", "grafana", "prometheus", "loki", "alloy", "node-exporter", "node-exporter-network"):
            with self.subTest(service=service):
                self.log.unlink(missing_ok=True)
                result = self.run_script("stage", MISMATCH_SERVICE=service)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn(" up -d --wait", self.calls())
                self.assertNotIn("smoke.js", self.calls())
                self.assertEqual(self.run_script("finish").returncode, 0)

    def test_exact_checkout_guards_reject_changed_or_dirty_release(self):
        for overrides, message in (({"CHECKOUT_SHA": OTHER}, "Checked-out commit does not match CI"),
                                   ({"DIRTY_CHECKOUT": "1"}, "Release checkout has local changes")):
            with self.subTest(overrides=overrides):
                result = self.run_script("stage", **overrides)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(message, result.stderr)
                self.assertNotIn("docker build", self.calls())
                self.assertFalse((self.root / "shared/pending.sha").exists())

    def test_finish_rejects_git_status_error_instead_of_accepting_empty_output(self):
        result = self.run_script("stage")
        self.assertEqual(result.returncode, 0, result.stderr)
        failed = self.run_script("finish", FAIL_STATUS="1")
        self.assertNotEqual(failed.returncode, 0)
        self.assertFalse((self.root / "shared/deployed.sha").exists())

    def test_explicit_host_root_is_shared_by_setup_and_compose(self):
        custom = str(self.root / "custom-lifecycle")
        result = self.run_script("stage", LIFECYCLE_HOST_ROOT=custom)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.root / "setup-arguments").read_text().strip(), custom + " 1000 1000")
        for event in self.events():
            if event["args"][0] == "compose":
                self.assertEqual(event["env"]["LIFECYCLE_HOST_ROOT"], custom)

    def test_stale_sha_never_mutates_compose(self):
        result = self.run_script("stage", REMOTE_SHA=OTHER)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("docker", self.calls())
        self.assertFalse((self.root / "releases" / SHA).exists())

    def test_failed_build_stops_without_success_marker(self):
        result = self.run_script("stage", FAIL_BUILD="1")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn(" up -d", self.calls())
        self.assertFalse((self.root / "shared" / "pending.sha").exists())

    def test_main_advancing_during_build_never_starts_compose(self):
        result = self.run_script("stage", ADVANCE_MAIN_AFTER_BUILD="1")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Stale deployment SHA", result.stderr)
        self.assertIn("docker build", self.calls())
        self.assertNotIn(" up -d", self.calls())
        self.assertFalse((self.root / "shared" / "pending.sha").exists())

    def test_network_drop_during_provider_smoke_leaves_release_unmarked(self):
        result = self.run_script("stage", FAIL_SMOKE="1")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(" up -d --wait", self.calls())
        self.assertFalse((self.root / "shared" / "pending.sha").exists())
        self.assertFalse((self.root / "shared" / "deployed.sha").exists())

    def test_post_start_failures_report_phase_and_container_state(self):
        cases = (
            ("FAIL_UP", "Compose startup"),
            ("FAIL_MIGRATION", "migration check"),
            ("FAIL_WORKER", "worker check"),
            ("FAIL_COLLABORATION", "collaboration check"),
            ("FAIL_SMOKE", "provider smoke"),
        )
        for failure, phase in cases:
            with self.subTest(failure=failure):
                self.log.unlink(missing_ok=True)
                result = self.run_script("stage", **{failure: "1"})
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(f"Release failed during {phase}", result.stderr)
                self.assertIn("container status snapshot", result.stderr)
                self.assertIn(" ps\n", self.calls())
                self.assertFalse((self.root / "shared" / "pending.sha").exists())

    def test_main_advancing_after_stage_blocks_success_marker(self):
        self.assertEqual(self.run_script("stage").returncode, 0)
        result = self.run_script("finish", REMOTE_SHA=OTHER)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / "shared" / "deployed.sha").exists())

    def test_finish_requires_pending_successful_stage(self):
        result = self.run_script("finish")
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / "shared" / "deployed.sha").exists())

    def test_two_vm_stages_are_serialized_by_the_lock(self):
        first = subprocess.Popen(
            ["bash", str(SCRIPT), "stage", SHA],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            env={**self.env, "RUN_ID": "first", "SLOW_BUILD": "1"},
        )
        deadline = time.monotonic() + 5
        while "first docker build" not in self.calls():
            self.assertLess(time.monotonic(), deadline)
            time.sleep(0.02)
        second = subprocess.Popen(
            ["bash", str(SCRIPT), "stage", SHA],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            env={**self.env, "RUN_ID": "second"},
        )
        time.sleep(0.15)
        self.assertNotIn("second git", self.calls())
        first.communicate(timeout=10)
        second.communicate(timeout=10)
        self.assertEqual(first.returncode, 0)
        self.assertEqual(second.returncode, 0)


if __name__ == "__main__":
    unittest.main()
