import { execFileSync } from 'node:child_process';
import { goEnv } from './toolchain.mjs';
execFileSync('go', ['test', './...'], { stdio: 'inherit', env: goEnv });
execFileSync(process.execPath, ['--test', 'tests/drawing.test.mjs', 'tests/lec-inspect.test.mjs', 'tests/posts.test.mjs', 'tests/miyachi.test.mjs', 'tests/bridge.test.cjs', 'tests/study.test.cjs', 'tests/layout.test.mjs', 'tests/project.test.mjs', 'tests/packing.test.mjs', 'tests/storage.test.cjs', 'tests/clipboard.test.cjs', 'tests/connections.test.cjs', 'tests/stock.test.mjs', 'tests/nesting.test.mjs', 'tests/materials.test.mjs', 'tests/diagnostics.test.mjs', 'tests/material-tests.test.mjs', 'tests/lifecycle.test.cjs', 'tests/machine-profile.test.cjs', 'tests/artwork-worker.test.cjs'], { stdio: 'inherit' });
