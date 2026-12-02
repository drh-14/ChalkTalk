#!/usr/bin/env python3
"""Strict Docker CLI double for the actual deploy entrypoint (no daemon/network)."""
import json
import os
from pathlib import Path
import sys
import time

args = sys.argv[1:]
env = os.environ
root = Path(env['CHALKTALK_DEPLOY_ROOT'])
roles = {'web': '4', 'api': '1', 'worker': '2', 'collaboration': '3'}
ids = {role: 'sha256:' + digit * 64 for role, digit in roles.items()}
with open(env['TEST_CALLS'], 'a') as log:
    log.write(env['RUN_ID'] + ' docker ' + ' '.join(args) + '\n')
with open(root / 'docker-events.jsonl', 'a') as log:
    log.write(json.dumps({'args': args, 'env': {k: v for k, v in env.items() if k.startswith('LIFECYCLE_')}}) + '\n')

def fail(message):
    print(message, file=sys.stderr)
    sys.exit(1)

if args[0] == 'version':
    print(env['DOCKER_VERSION'])
elif args[0] == 'build':
    time.sleep(float(env.get('SLOW_BUILD', 0)))
    if env.get('FAIL_BUILD') == '1':
        fail('build failed')
    tag = args[args.index('-t') + 1]
    role = tag.split(':')[0].removeprefix('chalktalk-')
    (root / ('image-' + role)).write_text(ids[role])
elif args[:2] == ['image', 'inspect']:
    role = args[-1].split(':')[0].removeprefix('chalktalk-')
    path = root / ('image-' + role)
    if env.get('FAIL_INSPECT') == '1' or not path.exists():
        fail('missing image')
    print(env.get('IMAGE_ID_OVERRIDE', path.read_text()))
elif args[0] == 'run':
    if env.get('DRAIN_DISCOVERY_STDIN') == '1':
        sys.stdin.read()
    if env.get('FAIL_UID') == '1':
        fail('uid discovery failed')
    value = env.get('WRITER_OWNER', '1000:1000')
    if env.get('MISMATCH_OWNER') == '1' and ids['worker'] in args:
        value = '1001:1000'
    print(value)
elif args[0] == 'compose':
    for key in ('LIFECYCLE_RELEASE_ID', 'LIFECYCLE_API_IMAGE_DIGEST', 'LIFECYCLE_WORKER_IMAGE_DIGEST', 'LIFECYCLE_COLLABORATION_IMAGE_DIGEST'):
        if not env.get(key):
            fail('required runtime lifecycle interpolation: ' + key)
    command = args[5:]
    if command[0] == 'config':
        if env.get('FAIL_CONFIG') == '1':
            fail('config failed')
    elif command[0] == 'up':
        if env.get('FAIL_UP') == '1':
            fail('up failed')
        if env.get('UNCHANGED_COMPOSE') != '1' or '--force-recreate' in command or not (root / 'active.sha').exists():
            (root / 'active.sha').write_text(env['DEPLOY_SHA'])
            (root / 'corrected-service').write_text(env.get('MISMATCH_SERVICE', ''))
    elif command[0] == 'run':
        if env.get('DRAIN_SMOKE_STDIN') == '1':
            sys.stdin.read()
        if env.get('FAIL_SMOKE') == '1':
            fail('smoke failed')
    elif command[:2] == ['ps', '-aq']:
        role = command[-1]
        if env.get('MISSING_CONTAINER') == role:
            sys.exit(0)
        print(role + '-container')
        if env.get('AMBIGUOUS_CONTAINER') == role:
            print(role + '-extra-container')
    elif command == ['ps']:
        print('container status snapshot')
    else:
        fail('unexpected Compose command: ' + repr(command))
elif args[0] == 'inspect':
    fmt = args[args.index('--format') + 1]
    role = args[-1].removesuffix('-container')
    active = (root / 'active.sha').read_text().strip() if (root / 'active.sha').exists() else ''
    if 'config_files' in fmt:
        if env.get('MISMATCH_SERVICE') == role and (not (root / 'corrected-service').exists() or (root / 'corrected-service').read_text() != role):
            active = env['OTHER_SHA']
        print(str(root / 'releases' / active / 'deployment/production/compose.yml') + ' running')
    elif '.Config.Env' in fmt:
        release = env.get('ADVERTISED_RELEASE', active)
        digest = env.get('ADVERTISED_DIGEST', ids.get(role, ''))
        values = ['LIFECYCLE_RELEASE_ID=' + release, 'LIFECYCLE_IMAGE_DIGEST=' + digest]
        if env.get('DUPLICATE_ENV') == '1':
            values.append(values[0])
        print('\n'.join(values))
    elif '.Image' in fmt:
        print(env.get('ACTUAL_IMAGE', ids.get(role, '')))
    elif role == 'migrate':
        print('exited 1' if env.get('FAIL_MIGRATION') == '1' else 'exited 0')
    else:
        print('exited' if env.get('FAIL_' + role.upper()) == '1' else 'running')
else:
    fail('unexpected Docker command: ' + repr(args))
