// The main process owns the pickers. Renderer requests never supply local paths.
const path=require('node:path');
const fs=require('node:fs/promises');
async function controllerFiles({action,payload,dialog,win,readBounded}){
  const {transfer,endpoint,jobName,maxJob}=await import('./lec-transfer.mjs');
  const {inspectDAT}=await import('./dat-report.mjs');
  if(action==='inspect-dat'){
    const pick=await dialog.showOpenDialog(win,{title:'Inspect DAT or JOB without importing',properties:['openFile'],filters:[{name:'LEC jobs',extensions:['dat','job']}]});
    if(pick.canceled||!pick.filePaths.length)return null;
    const file=pick.filePaths[0];
    return {report:inspectDAT(await readBounded(file,maxJob,true),path.basename(file))};
  }
  const folder=endpoint(payload);
  if(action==='lec-list')return transfer(payload,'list');
  if(action==='lec-download'){
    const name=jobName(payload.name);
    const dest=await dialog.showSaveDialog(win,{title:'Download original job as a new file',defaultPath:name,filters:[{name:'Original job',extensions:['dat']}]});
    if(dest.canceled||!dest.filePath)return null;
    if(path.extname(dest.filePath).toLowerCase()!=='.dat')throw Error('Save to a new .dat file');
    const {data,hash}=await transfer(payload,'download',name);
    await fs.writeFile(dest.filePath,data,{flag:'wx'});
    return {name:path.basename(dest.filePath),size:data.length,hash,report:inspectDAT(data,name)};
  }
  if(action!=='lec-upload')throw Error('Unsupported operation');
  const pick=await dialog.showOpenDialog(win,{title:'Choose an existing controller job',properties:['openFile'],filters:[{name:'LEC job',extensions:['dat']}]});
  if(pick.canceled||!pick.filePaths.length)return null;
  const file=pick.filePaths[0],name=jobName(path.basename(file));
  const data=await readBounded(file,maxJob,true);
  if(!data.length)throw Error('Empty job');
  const confirm=await dialog.showMessageBox(win,{type:'warning',title:'Copy to controller storage',message:'Upload '+name+' to '+payload.host+'?',
    detail:folder+'/'+name+' · '+data.length+' bytes\nOnly transfer a validated original with the machine idle and automatic starts inhibited. Never use experimental LaserTool DATs on hardware. FTP is unencrypted. This copies a file without sending a load or start command.',
    buttons:['Cancel','Upload new file'],defaultId:0,cancelId:0});
  if(confirm.response!==1)return null;
  return transfer(payload,'upload',name,data);
}
module.exports={controllerFiles};
