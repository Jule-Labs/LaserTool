import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { goEnv } from './toolchain.mjs';
export const targets = [ ['darwin', 'arm64'], ['darwin', 'x64'], ['linux', 'x64'], ['win32', 'x64'] ];
const selected = process.argv.includes('--host') ? [[process.platform, process.arch]] : process.argv.includes('--windows-only') ? targets.filter(([platform])=>platform==='win32') : targets;
const version = execFileSync('go', ['version'], { encoding: 'utf8', env: goEnv }).trim();
const env = { ...goEnv, CGO_ENABLED: '0' };
const proof = { host: `${process.platform}/${process.arch}`, go: version, node: process.version, builtAt: new Date().toISOString(), cgo: false, targets: [] };
for (const [platform, arch] of selected) {
  const goos = platform === 'win32' ? 'windows' : platform;
  const goarch = arch === 'x64' ? 'amd64' : arch;
  const directory = `build/${platform}-${arch}`;
  mkdirSync(directory, { recursive: true });
  const output = `${directory}/lasertool-core${platform === 'win32' ? '.exe' : ''}`;
  execFileSync('go', ['build', '-trimpath', '-buildvcs=false', '-ldflags=-s -w -buildid=', '-o', output, './cmd/lasertool-core'], { stdio: 'inherit', env: { ...env, GOOS: goos, GOARCH: goarch } });
  const sha256 = createHash('sha256').update(readFileSync(output)).digest('hex');
  proof.targets.push({ platform, arch, goos, goarch, output, sha256 });
  console.log(`Built ${output} ${sha256}`);
}
writeFileSync(`build/${process.argv.includes('--host') ? 'host' : 'cross'}-build.json`, JSON.stringify(proof, null, 2) + '\n');
