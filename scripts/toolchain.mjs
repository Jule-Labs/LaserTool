import path from 'node:path';
import { readFileSync } from 'node:fs';
export const goEnv = {
  ...process.env,
  GOTOOLCHAIN: `go${readFileSync('.go-version', 'utf8').trim()}`,
  GOMODCACHE: path.join(process.cwd(), '.cache/go-mod'),
  GOPATH: path.join(process.cwd(), '.cache/go'),
  GOCACHE: path.join(process.cwd(), '.cache/go-build')
};
