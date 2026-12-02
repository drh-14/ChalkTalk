#!/usr/bin/python3
"""Verify the effective distro maintenance timer schedule."""
import re
import subprocess
import sys


SERVICES = (('apt-daily.service', 'update'), ('apt-daily-upgrade.service', 'install'))


def check_services():
    for service, mode in SERVICES:
        command = subprocess.check_output(
            ['systemctl', 'show', service, '-p', 'ExecStart', '--value'], text=True, timeout=30).strip()
        match = re.fullmatch(r'\{ path=([^; ]+) ; argv\[\]=([^;]+) ;[^{}]*\}', command)
        wrapper = '/usr/local/lib/chalktalk-maintenance/apt-run.sh'
        if not match or match.group(1) != wrapper or match.group(2).strip() != f'{wrapper} {mode}':
            return False
    return True


def check():
    if not check_services():
        return False
    for unit, hour, service in (('apt-daily.timer', '03', 'apt-daily.service'),
                                ('apt-daily-upgrade.timer', '04', 'apt-daily-upgrade.service')):
        expected = {'Persistent': 'yes', 'RandomizedDelayUSec': '30min',
                    'AccuracyUSec': '1us', 'Unit': service}
        for key, value in expected.items():
            actual = subprocess.check_output(
                ['systemctl', 'show', unit, '-p', key, '--value'], text=True, timeout=30).strip()
            if actual != value:
                return False
        calendar = subprocess.check_output(
            ['systemctl', 'show', unit, '-p', 'TimersCalendar', '--value'],
            text=True, timeout=30)
        entries = re.findall(r'OnCalendar=([^;}]*)', calendar)
        if [entry.strip() for entry in entries] != [f'*-*-* {hour}:00:00 UTC']:
            return False
    return True


if __name__ == '__main__':
    try:
        valid = check_services() if sys.argv[1:] == ['--services-only'] else check() if len(sys.argv) == 1 else False
    except Exception:
        valid = False
    sys.exit(0 if valid else 1)
