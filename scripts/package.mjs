import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';
const targets = [['darwin', 'arm64'], ['darwin', 'x64'], ['linux', 'x64'], ['win32', 'x64']]
  .filter(([platform])=>!process.argv.includes('--windows-only')||platform==='win32')
  .filter(([platform])=>!process.argv.includes('--mac-only')||platform==='darwin');
const root = process.cwd();
// A separate output directory lets reviewers keep an older app/study open.
const outputRoot = process.env.LASERTOOL_PACKAGE_OUT || 'dist';
const pkg = JSON.parse(readFileSync('package.json'));
const crossBuild = JSON.parse(readFileSync('build/cross-build.json'));
const stage = path.join(root, 'build/package-source');
rmSync(stage, { force: true, recursive: true }); mkdirSync(stage, { recursive: true });
cpSync('LICENSE', path.join(stage, 'LICENSE'));
cpSync('THIRD_PARTY.md', path.join(stage, 'THIRD_PARTY.md'));
cpSync('desktop', path.join(stage, 'desktop'), { recursive: true });
let revision=null;
try {
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  if(!git('rev-parse','--show-prefix')){
    revision={commit:git('rev-parse','HEAD'),dirty:!!git('status','--porcelain','--untracked-files=normal')};
  }
} catch { /* Source distributions may lack Git metadata. */ }
writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ name: pkg.name, version: pkg.version, main: pkg.main,revision }));
const proof = { revision, host: `${process.platform}/${process.arch}`, electron: pkg.devDependencies.electron, packager: pkg.devDependencies['@electron/packager'], crossBuild, builtAt: new Date().toISOString(), note: 'Go application backend compiled from source. Electron runtime is upstream prebuilt. Unsigned development bundles; target launch qualification is separate.', packages: [] };
for (const [platform, arch] of targets) {
  const backend = path.join(root, 'build/staging', `${platform}-${arch}`, 'backend');
  mkdirSync(backend, { recursive: true });
  const name = `lasertool-core${platform === 'win32' ? '.exe' : ''}`;
  const built = crossBuild.targets.find(target => target.platform === platform && target.arch === arch);
  assert.equal(createHash('sha256').update(readFileSync(`build/${platform}-${arch}/${name}`)).digest('hex'), built.sha256, 'Backend differs from cross-build evidence');
  cpSync(`build/${platform}-${arch}/${name}`, path.join(backend, name));
  const outputs = await packager({ electronZipDir:process.env.LASERTOOL_ELECTRON_ZIPS, dir: stage, out: outputRoot, name: 'LaserTool', platform, arch, electronVersion: pkg.devDependencies.electron, overwrite: true, asar: true, extraResource: [backend], appBundleId: 'dev.jule.lasertool.stage0', extendInfo: { NSLocalNetworkUsageDescription: 'Connect to the laser controller address you enter to read diagnostics and manage jobs.', NSCameraUsageDescription: 'Show the laser bed in the USB workshop when you start the camera.' }, executableName: 'LaserTool', download: { cacheRoot: path.join(root, '.cache/electron') } });
  const output = outputs[0];
  const resources = platform === 'darwin' ? path.join(output, 'LaserTool.app/Contents/Resources') : path.join(output, 'resources');
  const executable = platform === 'darwin' ? path.join(output, 'LaserTool.app/Contents/MacOS/LaserTool') : path.join(output, `LaserTool${platform === 'win32' ? '.exe' : ''}`);
  const hashes = {};
  for (const file of [executable, path.join(resources, 'app.asar'), path.join(resources, 'backend', name)]) hashes[path.relative(output, file)] = createHash('sha256').update(readFileSync(file)).digest('hex');
  let binaryTypes = 'Run file(1) on a Unix host to inspect binary types.';
  if (process.platform !== 'win32') binaryTypes = execFileSync('file', [executable, path.join(resources, 'backend', name)], { encoding: 'utf8' }).trim();
  proof.packages.push({ platform, arch, output: path.relative(root, output), hashes, binaryTypes });
  writeFileSync('build/package-proof.json', JSON.stringify(proof, null, 2) + '\n');
  console.log(`Packaged ${platform}/${arch}: ${output}`);
}
