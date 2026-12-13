import os
import pathlib
import runpy
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock


SCRIPT = pathlib.Path(__file__).with_name('phase-benchmark.py')
ROOT = SCRIPT.parents[5]


class PhaseBenchmarkTmpdirTest(unittest.TestCase):
    def test_documented_command_runs_with_disposable_backend(self):
        test_results = ROOT / 'test-results'
        test_results.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=test_results) as directory:
            fixture_dir = pathlib.Path(directory)
            fixture_script = fixture_dir / SCRIPT.name
            shutil.copy2(SCRIPT, fixture_script)
            docker = fixture_dir / 'docker'
            docker.write_text('#!/bin/sh\nexit 0\n')
            docker.chmod(0o700)
            env = {**os.environ, 'PATH': str(fixture_dir) + os.pathsep + os.environ['PATH'],
                   'CT_TIMING_DOCKER_HOST': 'unix:///unused', 'TMPDIR': '/tmp/host-temp',
                   'CT_TIMING_LABEL': ''}
            result = subprocess.run([sys.executable, str(fixture_script)], cwd=ROOT,
                                    env=env, capture_output=True, text=True, timeout=30)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertTrue((fixture_dir / 'local-phase-results.json').exists())

    def test_fixture_and_launcher_use_checkout_tmpdir(self):
        launches = []

        class Child:
            returncode = 0

            def communicate(self, timeout=None):
                return '', ''

        def popen(args, **kwargs):
            launches.append((args, kwargs))
            return Child()

        def check_output(args, **kwargs):
            if args == ['git', 'rev-parse', '--show-toplevel']:
                return str(ROOT) + '\n'
            if args == ['git', 'rev-parse', 'HEAD']:
                return 'a' * 40 + '\n'
            if args == ['git', 'diff', '--binary']:
                return b''
            raise AssertionError(args)

        original_write_text = pathlib.Path.write_text

        def write_text(path, data, *args, **kwargs):
            if path == SCRIPT.with_name('local-phase-results.json'):
                return len(data)
            return original_write_text(path, data, *args, **kwargs)

        with mock.patch.dict(os.environ, {'CT_TIMING_DOCKER_HOST': 'unix:///unused', 'TMPDIR': '/tmp/host-temp', 'CT_TIMING_LABEL': ''}), \
             mock.patch('subprocess.check_output', side_effect=check_output), \
             mock.patch('subprocess.Popen', side_effect=popen), \
             mock.patch('subprocess.run', return_value=subprocess.CompletedProcess([], 0, '', '')), \
             mock.patch('shutil.which', return_value='/unused/docker'), \
             mock.patch.object(pathlib.Path, 'write_text', write_text):
            runpy.run_path(str(SCRIPT), run_name='__main__')

        self.assertEqual(len(launches), 2)
        expected_tmpdir = ROOT / 'test-results'
        for args, kwargs in launches:
            fixture = pathlib.Path(args[args.index('--env-file') + 1])
            self.assertEqual(fixture.parent.parent, expected_tmpdir)
            self.assertEqual(kwargs['env']['TMPDIR'], str(expected_tmpdir))
            self.assertEqual(kwargs['env']['PATH'].split(os.pathsep)[0], str(fixture.parent))


if __name__ == '__main__':
    unittest.main()
