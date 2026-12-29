const { contextBridge, ipcRenderer } = require('electron');
// Keep transport wrapper details out of actionable user-facing errors.
async function invoke(channel,...args){try{return await ipcRenderer.invoke(channel,...args);}catch(error){throw new Error(String(error.message||error).replace(/^Error invoking remote method '[^']+': (?:Error: )?/,''));}}
contextBridge.exposeInMainWorld('laserTool', {
  usb:(action,name)=>invoke('usb',action,name),
  onUSB:callback=>ipcRenderer.on('usb-line',(_event,line)=>callback(line)),
  lab:(action,payload)=>invoke('lab',action,payload),
  onCommand:callback=>{ipcRenderer.on('workshop-command',(_event,id)=>callback(id))},
  mcpAccess:mode=>invoke('mcp-access',mode),
  onMCP:callback=>{ipcRenderer.on('mcp-tool',async(_e,msg)=>{
    try{ipcRenderer.send('mcp-result',{key:msg.key,value:await callback(msg)})}
    catch(e){ipcRenderer.send('mcp-result',{key:msg.key,error:String(e.message||e).slice(0,2000)})}
  })},
  heartbeat:()=>ipcRenderer.send('ui-heartbeat'),
  host:()=>invoke('host'),
  onHostLifecycle:callback=>ipcRenderer.on('host-lifecycle',(_event,value)=>callback(value)),
  onLabSnapshot:callback=>ipcRenderer.on('lab-snapshot',(_event,value)=>callback(value)),
  onLabHistoryError:callback=>ipcRenderer.on('lab-history-error',(_event,message)=>callback(message)),
  onLabFailure:callback=>ipcRenderer.on('lab-failure',(_event,message)=>callback(message)),
  request: action => invoke('simulator', action),
  study: (action, payload) => invoke('study', action, payload),
  onFailure: callback => ipcRenderer.on('backend-failure', (_event, message) => callback(message))
});
