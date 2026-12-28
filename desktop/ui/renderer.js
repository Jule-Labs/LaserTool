const $ = id => document.getElementById(id);
let busy = false, connected = false, failed = false;
function controls() {
  $('connect').disabled = busy || connected || failed;
  for (const id of ['disconnect', 'status', 'alarm', 'reset', 'drop']) $(id).disabled = busy || !connected || failed;
}
function fail(message) { failed = true; connected = false; $('state').textContent = 'Interrupted / state unknown'; $('raw').textContent = 'Unknown'; $('firmware').textContent = '—'; $('error').textContent = message; controls(); }
async function request(action) {
  busy = true; controls();
  try {
    const state = await window.laserTool.request(action);
    connected = state.connected;
    $('state').textContent = state.state;
    $('raw').textContent = state.rawState;
    $('firmware').textContent = state.firmware || '—';
    $('log').textContent = state.log.join('\n') || 'Waiting for connection.';
    $('log').scrollTop = $('log').scrollHeight;
    $('error').textContent = '';
  } catch (error) { fail(error.message); }
  finally { busy = false; controls(); }
}
for (const action of ['connect', 'disconnect', 'status', 'alarm', 'reset', 'drop']) $(action).addEventListener('click', () => request(action));
window.laserTool.onFailure(fail);
request('snapshot');


window.laserTool.heartbeat();setInterval(()=>window.laserTool.heartbeat(),1000);
