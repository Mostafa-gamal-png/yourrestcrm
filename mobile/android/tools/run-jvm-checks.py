#!/usr/bin/env python3
"""Execute pure Java policies on a real JVM; this does not emulate Android hardware."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--jdk', type=Path, required=True)
parser.add_argument('--out', type=Path, required=True, help='Output directory outside Android source')
args = parser.parse_args()
project = Path(__file__).resolve().parents[1]
if args.out.resolve().is_relative_to(project):
    raise SystemExit('Keep JVM test output outside the source tree')
main = project / 'app/src/main/java'
tests = project / 'app/src/test/java'
sources = sorted(tests.rglob('*Check.java'))
if not sources:
    raise SystemExit('No JVM checks found')
args.out.mkdir(parents=True, exist_ok=True)
classes = args.out / 'jvm-classes'
classes.mkdir(exist_ok=True)
subprocess.run([str(args.jdk / 'bin/javac'), '--release', '17', '-encoding', 'UTF-8',
                '-sourcepath', str(main) + os.pathsep + str(tests), '-d', str(classes),
                *map(str, sources)], check=True)
results, output = {}, []
for source in sources:
    name = '.'.join(source.relative_to(tests).with_suffix('').parts)
    result = subprocess.run([str(args.jdk / 'bin/java'), '-cp', str(classes), name],
                            text=True, capture_output=True)
    output.append(result.stdout + result.stderr)
    print(result.stdout, end='')
    if result.stderr:
        print(result.stderr, end='')
    result.check_returncode()
    matches = re.findall(r'(\d+) checks passed', result.stdout)
    results[source.stem] = sum(map(int, matches)) if matches else {'passed': True, 'countReported': False}
report = {'checks': results, 'totalAssertions': sum(v for v in results.values() if isinstance(v, int)),
          'jvmExecuted': True, 'physicalDeviceTested': False,
          'scope': 'Pure policies and filesystem checks; no Android lifecycle, GPS, microphone, camera or installer emulation'}
(args.out / 'jvm-checks.log').write_text(''.join(output))
(args.out / 'jvm-checks.json').write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps(report, indent=2))
