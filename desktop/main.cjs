const { app, BrowserWindow, ipcMain, session, powerMonitor, powerSaveBlocker } = require('electron');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { createInterface } = require('node:readline');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { LocalStore } = require('./storage.cjs');
const { createRunRouter } = require('./virtualcnc.cjs');
const {createLifecycle}=require('./lifecycle.cjs');
const { installFiles } = require('./files.cjs');

if(process.env.LASERTOOL_USER_DATA) app.setPath('userData',path.resolve(process.env.LASERTOOL_USER_DATA));
// Opt-in only with an isolated profile: desktop tests must not steal user focus.
const hiddenTests=process.env.LASERTOOL_TEST_HIDDEN==='1'&&Boolean(process.env.LASERTOOL_USER_DATA);
if(hiddenTests&&process.platform==='darwin')app.setActivationPolicy('prohibited');
const primaryInstance=app.requestSingleInstanceLock();
if(!primaryInstance)app.quit();
let child, window, lab, lifecycle, runStore, lifecycleTimer, finalQuit=false, sequence = 0;
app.on('second-instance',()=>{if(window&&!hiddenTests){if(window.isMinimized())window.restore();window.show();window.focus();}});
let failure;
const pending = new Map();
const actions = new Set(['snapshot', 'connect', 'disconnect', 'status', 'alarm', 'reset', 'drop']);
const page = pathToFileURL(path.join(__dirname, 'ui/index.html')).href;

function fail(message) {
  failure = message;
  if(lab&&!finalQuit)lab.interrupt(message);
  for (const { reject, timer } of pending.values()) { clearTimeout(timer); reject(new Error(message)); }
  pending.clear();
  if (window && !window.isDestroyed()) window.webContents.send('backend-failure', message);
}
function backendPath() {
  const name = process.platform === 'win32' ? 'lasertool-core.exe' : 'lasertool-core';
  return app.isPackaged
    ? path.join(process.resourcesPath, 'backend', name)
    : path.join(__dirname, '..', 'build', `${process.platform}-${process.arch}`, name);
}
function startBackend() {
  child = spawn(backendPath(), [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  child.on('error', () => fail('Simulator could not start. Rebuild the host backend.'));
  child.on('exit', () => fail('Simulator stopped. State unknown; restart the application.'));
  child.stdin.on('error', () => fail('Simulator connection closed.'));
  child.stderr.on('data', data => console.error(String(data)));
  createInterface({ input: child.stdout }).on('line', line => {
    try {
      const result = JSON.parse(line);
      const entry = pending.get(result.id);
      if (!entry) return;
      clearTimeout(entry.timer); pending.delete(result.id);
      result.error ? entry.reject(new Error(result.error)) : entry.resolve(result.snapshot);
    } catch { fail('Invalid simulator response.'); child.kill(); }
  });
}
function request(action) {
  if (failure) return Promise.reject(new Error(failure));
  if (!actions.has(action) || pending.size >= 8) return Promise.reject(new Error('Request unavailable.'));
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { fail('Simulator timed out. State unknown.'); child.kill(); }, 3000);
    pending.set(id, { resolve, reject, timer });
    child.stdin.write(JSON.stringify({ id, action }) + '\n');
  });
}
app.whenReady().then(() => {
  if(!primaryInstance)return;
  const rev=require('../package.json').revision;
  app.setAboutPanelOptions({applicationName:'LaserTool',applicationVersion:app.getVersion(),
    version:rev?rev.commit.slice(0,12)+(rev.dirty?' · modified':' · clean'):'Source revision unavailable'});
  // Local workshop camera only. Never grant microphone, screen or subframe access.
  const cameraPage=(wc,permission,details)=>permission==='media'&&!!window&&!window.isDestroyed()&&
    wc===window.webContents&&details.isMainFrame&&details.requestingUrl===page&&wc.getURL()===page
  session.defaultSession.setPermissionRequestHandler((wc,permission,callback,details)=>{
    callback(cameraPage(wc,permission,details)&&details.mediaTypes?.length===1&&details.mediaTypes[0]==='video')
  })
  session.defaultSession.setPermissionCheckHandler((wc,permission,_origin,details)=>
    cameraPage(wc,permission,details)&&details.mediaType==='video')
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !details.url.startsWith('file://') }));
  startBackend();
  runStore=new LocalStore(path.join(app.getPath('userData'),'offline-v3'));const recorded=new Set(),runs=new Map();
  function recordSnapshot(snapshot){
    const key=`${snapshot.workerSession}:${snapshot.session}:${snapshot.run}:${snapshot.jobId}`;
    if(snapshot.state==='Running'&&!runs.has(key)){
      const record={runId:randomUUID(),planId:snapshot.jobId,session:snapshot.session,state:'Unfinished virtual run',startedAt:new Date().toISOString(),endedAt:new Date().toISOString(),total:snapshot.total,acknowledged:0,hardwareEnabled:false,reason:'No completion recorded; restarting never resumes this run.',context:snapshot.context||null,log:[]};runs.set(key,record);runStore.recordRun(record).catch(historyError);
    }
    if(snapshot.jobId&&!recorded.has(key)&&['Complete (virtual)','Aborted','Alarm','Interrupted / state unknown'].includes(snapshot.state)){
      recorded.add(key);const start=runs.get(key)||{runId:randomUUID(),startedAt:null};runStore.recordRun({...start,planId:snapshot.jobId,session:snapshot.session,state:snapshot.state,endedAt:new Date().toISOString(),total:snapshot.total,acknowledged:snapshot.acknowledged,hardwareEnabled:false,context:snapshot.context||start.context||null,reason:snapshot.reason,log:snapshot.log.slice(-20).map(line=>line.slice(0,240))}).catch(historyError);
    }
    lifecycle?.update();
    if(window&&!window.isDestroyed()){try{window.webContents.send('lab-snapshot',lab?.peek()||snapshot);}catch{}}
  }
  function historyError(error){if(window&&!window.isDestroyed())window.webContents.send('lab-history-error',error.message);}
  lab=createRunRouter(backendPath(),message=>{if(window&&!window.isDestroyed())window.webContents.send('lab-failure',message);},recordSnapshot);
  lifecycle=createLifecycle({lab,powerSaveBlocker,notify:value=>{if(window&&!window.isDestroyed())window.webContents.send('host-lifecycle',value);}});
  lab.hostSnapshot=()=>lifecycle.snapshot();
  lifecycleTimer=setInterval(()=>lifecycle.tick(),1000);lifecycleTimer.unref();
  for(const event of ['suspend','resume','shutdown'])powerMonitor.on(event,()=>lifecycle.event(event));
  ipcMain.on('ui-heartbeat',event=>{if(window&&!window.isDestroyed()&&event.senderFrame===window.webContents.mainFrame&&event.senderFrame.url===page)lifecycle.heartbeat();});
  ipcMain.handle('host',event=>{if(event.senderFrame!==window.webContents.mainFrame||event.senderFrame.url!==page)throw new Error('Untrusted sender');return lifecycle.snapshot();});
  const labActions=new Set(['snapshot','connect','virtualcnc-connect','start','pause','resume','abort','disconnect','alarm','reset','error','stall','tick','invalidate','jog','jog-cancel']);
  ipcMain.handle('lab',(event,action,payload)=>{if(event.senderFrame!==window.webContents.mainFrame||event.senderFrame.url!==page||!labActions.has(action))throw new Error('Virtual action unavailable');if(action==='jog'){const {validateJog}=require('./jog.cjs');return lab.request(action,{jog:validateJog(payload)});}if(payload!==undefined)throw new Error('Unexpected action payload');return lab.request(action);});
  ipcMain.handle('simulator', (event, action) => {
    if (event.senderFrame !== window.webContents.mainFrame || event.senderFrame.url !== page) throw new Error('Untrusted sender');
    return request(action);
  });
  window = new BrowserWindow({ show: !hiddenTests, width: 1280, height: 840, minWidth: 960, minHeight: 680, backgroundColor: '#101918', title: 'LaserTool · Offline workshop', webPreferences: { backgroundThrottling: !hiddenTests, preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true } });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  require('./usb.cjs')(ipcMain,window,page,backendPath(),powerMonitor);
  require('./mcp-pipe.cjs').install(ipcMain,window,page);
  require('./menu.cjs')(window);
  const fileHooks=installFiles(ipcMain, () => window, page, backendPath(), lab);fileHooks();
  window.on('close',()=>lifecycle.event('window'));
  window.on('query-session-end',()=>lifecycle.event('shutdown'));
  window.on('session-end',()=>lifecycle.event('shutdown'));
  window.on('unresponsive',()=>lifecycle.event('unresponsive'));
  window.webContents.on('render-process-gone',()=>{lifecycle.event('renderer');fileHooks.rendererReset();});
  let loaded=false;window.webContents.on('did-finish-load',()=>{loaded=true;lifecycle.heartbeat();});
  window.webContents.on('did-start-navigation',(_event,_url,_inPlace,isMainFrame)=>{if(loaded&&isMainFrame){lifecycle.event('renderer');fileHooks.rendererReset();}});
  window.loadFile(path.join(__dirname, 'ui/index.html'));
});
app.on('window-all-closed', () => app.quit());
// A cancelled unsaved-changes prompt must not kill the still-open simulator.
app.on('will-quit', event => {
 if(finalQuit){if(child)child.kill();lab?.close();return;}
 event.preventDefault();clearInterval(lifecycleTimer);lifecycle?.close();lab?.close();
 const deadline=new Promise(resolve=>{const timer=setTimeout(resolve,1500);timer.unref();});
 Promise.race([runStore?.flush()||Promise.resolve(),deadline]).catch(()=>{}).finally(()=>{finalQuit=true;setImmediate(()=>app.quit());});
});
