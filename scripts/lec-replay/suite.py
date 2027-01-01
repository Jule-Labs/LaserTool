"""Run all isolated preparation and simulated dispatch checks. Supply a local LCF path."""
from pathlib import Path
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
scripts = Path(__file__).resolve().parent
if len(sys.argv) != 2 or not Path(sys.argv[1]).is_file():
    raise SystemExit('Usage: python3 scripts/lec-replay/suite.py path/to/lec.lcf')
firmware = Path(sys.argv[1]).resolve()

with tempfile.TemporaryDirectory(prefix='lasertool-disabled-') as directory:
    subprocess.run(['node', scripts/'fixtures.mjs', directory], cwd=root, check=True)
    for name in ['marking', 'profiles', 'curves', 'fills', 'pens', 'strategies', 'dispatch']:
        command = [sys.executable, '-B', scripts/(name+'.py'), firmware]
        if name == 'marking':
            command.append(directory)
        print('Checking', name, flush=True)
        subprocess.run(command, cwd=root, check=True, timeout=300)
print('PASS all seven LEC replay groups')
