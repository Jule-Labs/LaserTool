const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const binary = path.join(process.cwd(), 'build', `${process.platform}-${process.arch}`, `lasertool-core${process.platform === 'win32' ? '.exe' : ''}`);
test('stdio bridge rejects malformed and hardware requests and preserves session boundaries', () => {
  const input = ['invalid json', { id: 1, action: 'connect' }, { id: 2, action: 'M4 S1000' }, { id: 3, action: 'drop' }, { id: 4, action: 'connect' }].map(x => typeof x === 'string' ? x : JSON.stringify(x)).join('\n') + '\n';
  const result = spawnSync(binary, { input, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const responses = result.stdout.trim().split('\n').map(JSON.parse);
  assert.equal(responses.length, 5);
  assert.equal(responses[0].error, 'invalid request');
  assert.match(responses[2].error, /simulation only/);
  assert.equal(responses[3].snapshot.connected, false);
  assert.equal(responses[4].snapshot.state, 'Connected / not ready');
  for (const response of responses) assert.equal(response.snapshot.hardwareEnabled, false);
});
test('device command-line arguments fail closed', () => {
  assert.equal(spawnSync(binary, ['--device', '/dev/tty.usbserial']).status, 2);
});
test('transport metadata is read-only and cannot claim physical qualification', () => {
  const result=spawnSync(binary,['--transport-info'],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);const value=JSON.parse(result.stdout);
  assert.equal(value.physicalEnabled,false);assert.equal(value.nativeRuntimeQualified,false);assert.equal(value.virtualCOMEnabled,false);assert.equal(value.baud,115200);assert.equal(value.dataBits,8);assert.equal(value.stopBits,1);assert.equal(value.parity,'none');
  assert.match(value.resetLines,/unqualified/);
});
test('oversized input terminates without executing a request', () => {
  const result = spawnSync(binary, { input: 'x'.repeat(20000) + '\n', encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
});
