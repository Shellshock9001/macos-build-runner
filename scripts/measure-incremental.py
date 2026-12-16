"""Observe Xcode incremental execution in one isolated runner workspace."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import time

root = Path(__file__).resolve().parents[1]
out = root / 'out/incremental-evidence'
out.mkdir(parents=True, exist_ok=True)
work = root / 'out/incremental-workspace'
work.mkdir(exist_ok=False)
shutil.copytree(root / 'smoke', work / 'smoke')
source = work / 'smoke/RunnerProbe.swift'
derived = work / 'DerivedData'
app = derived / 'Build/Products/Debug-iphonesimulator/RunnerProbe.app/RunnerProbe'
toolchain = subprocess.check_output(['xcodebuild', '-version'], text=True).strip()
rows = []
for stage in ('initial', 'unchanged', 'modified'):
    if stage == 'modified':
        old = source.read_text(encoding='utf8')
        new = old.replace('Native iOS smoke test', 'Incremental native iOS qualification')
        assert old != new
        source.write_text(new, encoding='utf8')
    log = out / (stage + '.log')
    started = time.monotonic()
    subprocess.run(['bash', str(root / 'actions/xcode-incremental/build.sh')], cwd=work, check=True, env={**os.environ, 'PROJECT':'smoke/RunnerProbe.xcodeproj', 'SCHEME':'RunnerProbe', 'DESTINATION':'generic/platform=iOS Simulator', 'CONFIGURATION':'Debug', 'DERIVED_DATA':str(derived), 'BUILD_LOG':str(log)})
    elapsed = time.monotonic() - started
    text = log.read_text(errors='replace')
    compiles = len(re.findall(r'^SwiftCompile\b', text, re.M))
    rows.append({'stage':stage,'seconds':round(elapsed,3),'swiftCompileTasks':compiles,'binarySHA256':hashlib.sha256(app.read_bytes()).hexdigest()})
    (out / 'measurement.json').write_text(json.dumps({'xcode':toolchain,'scope':'same worker, same DerivedData, unsigned simulator binary','runs':rows},indent=2)+'\n')
assert rows[0]['swiftCompileTasks'] > 0 and rows[1]['swiftCompileTasks'] == 0 and rows[2]['swiftCompileTasks'] > 0, rows
assert rows[0]['binarySHA256'] == rows[1]['binarySHA256'] != rows[2]['binarySHA256'], rows
print(json.dumps(rows, indent=2))
