const { app, dialog, clipboard } = require('electron');
const {createArtworkWorker}=require('./artwork-worker.cjs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { LocalStore } = require('./storage.cjs');
const { validateLayout, initialLayout } = require('./study.cjs');
const { captureSelection, pasteSelection } = require('./clipboard.cjs');
const { connectionReport } = require('./connections.cjs');

const studyVersion=require('./study-version.cjs');
const STUDY_LIMIT = 24 * 1024 * 1024;
async function readBounded(file, limit, binary=false) {
  const handle = await fs.open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit) throw new Error('File exceeds the study size limit');
    const buffer = Buffer.alloc(limit + 1); let offset = 0;
    while (offset <= limit) { const { bytesRead } = await handle.read(buffer, offset, limit + 1 - offset, null); if (!bytesRead) break; offset += bytesRead; }
    if (offset > limit) throw new Error('File exceeds the study size limit');
    if(binary)return buffer.subarray(0,offset);
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, offset));
  } finally { await handle.close(); }
}
async function atomicWrite(file, text) {
  if (Buffer.byteLength(text)>STUDY_LIMIT) throw new Error('Study exceeds the 24 MiB limit');
  const temp=path.join(path.dirname(file),`.${path.basename(file)}.${randomUUID()}.tmp`);
  try { await fs.writeFile(temp,text,{flag:'wx'});await fs.rename(temp,file); }
  finally { await fs.rm(temp,{force:true}).catch(()=>{}); }
}
function installFiles(ipcMain, getWindow, page, binary, lab) {
  const model = import('./ui/project.mjs');
  const store=new LocalStore(path.join(app.getPath('userData'),'offline-v3'));
  const accounts=require('./lec-account.cjs').accounts(store,require('electron').safeStorage);
  let datLab;
  const optics=import('./optics.mjs').then(({optics})=>optics(store,readProfiles,dialog,getWindow,readBounded));
  let recoveredFrom=null;
  let inspection,inventorySnapshot,jobReport,pendingImport;
  let active, dirty=false, busy=false, closing=false, autosaving=null, resetBarrier=null, finishReset=null;
  const clearRenderer=()=>{datLab?.clear();accounts.reset();pendingImport=inventorySnapshot=jobReport=null;active=null;dirty=false;recoveredFrom=null;};
  function trusted(event) {
    const win=getWindow();
    if(event.senderFrame!==win.webContents.mainFrame||event.senderFrame.url!==page)throw new Error('Untrusted sender');
  }
  async function discard() {
    if(!dirty)return true;
    const {response}=await dialog.showMessageBox(getWindow(),{type:'question',message:'Discard unsaved artwork changes?',buttons:['Keep editing','Discard changes'],defaultId:0,cancelId:0});
    return response===1;
  }
  const compiler=createArtworkWorker(binary),worker=(mode,request)=>{
    if(!request.layout)return compiler.request(mode,request);
    const {image,variants,...layout}=request.layout;
    return compiler.request(mode,require('./drawing.cjs').prepare({...request,layout},active.doc));
  };
  const parse=sources=>Array.isArray(sources)&&!sources.length?{paths:[],warnings:[]}:worker('--import-artwork',sources);
  const key='post-processors.json';
  async function readProfiles(){
    const {normalize,defaults}=await import('./ui/post-model.mjs');
    try{return normalize(await store.read(key,32768))}
    catch(err){if(err.code!=='ENOENT')throw err;return defaults()}
  }
  async function mixed(layout,emit=false){
    if(!layout.image?.enabled)return null;
    const c=await readProfiles();
    const p=c.profiles.find(v=>v.id===c.active);
    const {prepareImage}=await import('./ui/study-image.mjs');
    return prepareImage(layout,p,emit);
  }
  async function assemble(layout,vector){
    if(!layout.image?.enabled)return vector;
    const {combineProgram}=await import('./ui/study-image.mjs');
    return combineProgram(await mixed(layout,true),vector);
  }
  async function machine(dat=false){
    const c=await readProfiles();
    const p=c.profiles.find(v=>v.id===c.active);
    if(dat&&p.kind!=='dat')return (await import('./ui/post-model.mjs')).defaultField('dat');
    return p.field;
  }
  async function sizeStock(layout){
    const {width,height}=await machine();
    Object.assign(layout.stock,{width,height:Math.min(height,400)});
  }
  async function sourceFile(file){const format=path.extname(file).slice(1).toLowerCase();if(!['dxf','svg'].includes(format))throw new Error('Choose a DXF or SVG file');return {name:path.basename(file),format,text:await readBounded(file,4*1024*1024)};}
  const {createHandoff,acknowledge}=require('./handoff.cjs')
  const handoff=createHandoff({store,compiler,parse,version:app.getVersion(),
    profile:async()=>{const c=await readProfiles();return c.profiles.find(p=>p.id===c.active)},
    choose:async()=>{
      const result=await dialog.showOpenDialog(getWindow(),{title:'Select the shared LaserTool workshop folder',properties:['openDirectory','createDirectory']})
      return result.canceled?null:result.filePaths[0]
    }})
  ipcMain.handle('study',async(event,action,payload)=>{
    trusted(event);
    if(action==='cancel-preview')return {cancelled:compiler.cancelPreview()};
    if(resetBarrier)await resetBarrier;
    if(action==='dirty'){if(typeof payload!=='boolean')throw new Error('Invalid dirty flag');dirty=payload;if(!dirty)await store.clearRecovery();return null;}
    // A background recovery write must not make the user's next file action fail.
    if(autosaving&&action!=='autosave')await autosaving;
    // Profile reads at startup can overlap the material library load.
    if(action==='get-posts')return readProfiles();
    if(busy)throw new Error('A file operation is already in progress');busy=true;
    let finishAutosave;if(action==='autosave')autosaving=new Promise(resolve=>{finishAutosave=resolve;});
    try{
      const {validateProject,upgradeV1,upgradeV2,validatePreset,newProject,newLayer}=await model;
      if(typeof action==='string'&&action.startsWith('optics-'))return await (await optics).run(action,payload);
      if(typeof action==='string'&&action.startsWith('handoff-')){
        const result=await handoff.run(action.slice(8),payload,active)
        if(action!=='handoff-open')return result
        if(!await discard())return null
        const {doc,layout,sources,name,match,folder,file}=result
        await store.clearRecovery()
        active={doc,sources,name};dirty=true;recoveredFrom=null
        let notice=match?'Workshop copy · review placement and rebuild Preview.':'Workshop copy · output disabled. Check machine and layer settings.'
        if(payload.receipt===true){
          try{await acknowledge(folder,file)}catch{notice+=' Could not write pickup receipt.'}
        }
        return {doc,layout,name,dirty:true,notice}
      }
      if(action==='save-run-evidence'){
        const {sanitizeRun}=await import('./ui/run-report.mjs');
        const summary=sanitizeRun(payload);
        const {revision=null,version}=require('../package.json');
        const report={format:'LaserTool-run-evidence',schema:1,version,revision,...summary};
        const out=await dialog.showSaveDialog(getWindow(),{defaultPath:'LaserTool-run-'+summary.planId.slice(0,12)+'.json',filters:[{name:'Run report',extensions:['json']}]});
        if(out.canceled||!out.filePath)return null;
        if(path.extname(out.filePath).toLowerCase()!=='.json')throw Error('Choose a JSON file.');
        await atomicWrite(out.filePath,JSON.stringify(report,null,2)+'\n');
        return true;
      }
      if(['raster-open','raster-save','raster-export','raster-calibration'].includes(action)){
        const {settings,planRaster,scanTest,machineKey}=await import('./ui/raster.mjs');
        const image=bytes=>{
          if(!(bytes instanceof Uint8Array)||bytes.length>16000000)throw Error('Use an image up to 16 MB.');
          const b=Buffer.from(bytes);
          if(!(b[0]===255&&b[1]===216&&b[2]===255)&&b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Choose a PNG or JPEG.');
          return b;
        };
        if(action==='raster-open'){
          const o=await dialog.showOpenDialog(getWindow(),{properties:['openFile'],filters:[{name:'Images and raster jobs',extensions:['png','jpg','jpeg','ltraster']}]});
          if(o.canceled)return null;
          const file=o.filePaths[0],name=path.basename(file);
          if(path.extname(file).toLowerCase()!=='.ltraster')return {name,bytes:image(await readBounded(file,16000000,true))};
          const job=JSON.parse(await readBounded(file,STUDY_LIMIT));
          if(job?.format!=='LaserTool-raster'||job.version!==1||typeof job.source!=='string')throw Error('Invalid raster job.');
          return {name,binding:typeof job.binding==='string'?job.binding:null,bytes:image(Buffer.from(job.source,'base64')),config:settings(job.config)};
        }
        let text,ext,audit;
        if(action==='raster-save'){
          ext='ltraster';
          text=JSON.stringify({format:'LaserTool-raster',version:1,binding:payload.binding,config:settings(payload.config),source:image(payload.bytes).toString('base64')});
        }else{
          const profiles=await readProfiles(),p=profiles.profiles.find(v=>v.id===profiles.active);
          if(p.kind!=='grbl'||p.id!==payload.profile||payload.binding!==machineKey(p))throw Error('Select the same GRBL profile and reopen the editor.');
          ext=p.extension;
          const compiled=(action==='raster-calibration'?scanTest:planRaster)(payload,p.field,true);
          text=compiled.code;audit=compiled.audit;
        }
        const out=await dialog.showSaveDialog(getWindow(),{defaultPath:(action==='raster-calibration'?'Scan-calibration.':'Raster.')+ext,filters:[{name:ext==='ltraster'?'Raster job':'GRBL file',extensions:[ext]}]});
        if(out.canceled||!out.filePath)return null;
        if(path.extname(out.filePath).toLowerCase()!=='.'+ext)throw Error('Choose a .'+ext+' file.');
        await atomicWrite(out.filePath,text);
        return audit?{name:path.basename(out.filePath),audit}:path.basename(out.filePath);
      }
      if(action==='section-sheet'||action==='section-csv'){
        const png=action==='section-sheet',ext=png?'png':'csv'
        let data
        if(png){
          if(!(payload instanceof Uint8Array)||payload.length>4000000)throw Error('Invalid sheet.')
          const bytes=Buffer.from(payload)
          if(bytes.length<24||bytes.readUInt32BE(16)!==1520||bytes.readUInt32BE(20)!==800)throw Error('Invalid sheet size.')
          const image=require('electron').nativeImage.createFromBuffer(bytes)
          if(image.isEmpty())throw Error('Unreadable sheet.')
          data=image.toPNG()
        }else{
          if(typeof payload!=='string'||payload.length>3000000||!/^x_mm,y_mm,target_(passes|um),planned_\1,error_\1,stacked,datum_below_top_\1,down_sign\n([0-9.,e+\-]+\n)+$/.test(payload))throw Error('Invalid section data.')
          data=payload
        }
        const out=await dialog.showSaveDialog(getWindow(),{defaultPath:'Relief-section.'+ext,filters:[{name:'Relief inspection',extensions:[ext]}]})
        if(out.canceled||!out.filePath)return null
        if(path.extname(out.filePath).toLowerCase()!=='.'+ext)throw Error('Choose a .'+ext+' file.')
        await atomicWrite(out.filePath,data)
        return path.basename(out.filePath)
      }
      if(action==='decode-depth'){
        if(!(payload instanceof Uint8Array)||payload.length>16000000)throw Error('Invalid PNG payload.')
        const {width,height,samples}=await worker('--gray16',Buffer.from(payload).toString('base64'))
        return {width,height,samples:Buffer.from(samples,'base64')}
      }
      if(action==='camera-target'){
        if(!['pdf','svg'].includes(payload))throw Error('Unknown target format')
        const {tiles,svg}=await import('./ui/bed-markers.mjs')
        const out=await dialog.showSaveDialog(getWindow(),{title:'Save 400 × 415 mm camera target',defaultPath:'LaserTool-bed.'+payload,filters:[{name:'Calibration target',extensions:[payload]}]})
        if(out.canceled)return false
        if(path.extname(out.filePath).toLowerCase()!=='.'+payload)throw Error('Use the selected file extension.')
        await atomicWrite(out.filePath,payload==='pdf'?tiles():svg())
        return true
      }
      if(action==='dat-lab'){
        datLab??=(await import('./dat-lab.mjs')).inspector();
        const {mode,side}=payload;
        if(mode==='close'){datLab.clear();return null}
        if(mode==='open'){
          const pick=await dialog.showOpenDialog(getWindow(),{title:side==='b'?'Compare with DAT':'Inspect DAT',properties:['openFile'],filters:[{name:'LEC jobs',extensions:['dat','job']}]});
          if(pick.canceled||!pick.filePaths.length)return null;
          const file=pick.filePaths[0];
          return datLab.load(side,path.basename(file),await readBounded(file,10*1024*1024,true));
        }
        if(['copy','report'].includes(mode)){
          const ext=mode==='copy'?datLab.run({mode:'extension'}):'json';
          const out=await dialog.showSaveDialog(getWindow(),{defaultPath:mode==='copy'?'preserved-copy.'+ext:'DAT-comparison.json',filters:[{name:ext.toUpperCase(),extensions:[ext]}]});
          if(out.canceled||!out.filePath)return null;
          if(path.extname(out.filePath).toLowerCase()!=='.'+ext)throw Error('Choose a new .'+ext+' file');
          await fs.writeFile(out.filePath,datLab.run(payload),{flag:'wx',mode:0o600});
          return path.basename(out.filePath);
        }
        return datLab.run(payload);
      }
      if(action==='save-posts'||action==='post-process'){
        const {normalize}=await import('./ui/post-model.mjs');
        if(action==='save-posts'){
          const config=normalize(payload);
          await store.write(key,config,32768);return config;
        }
        const config=await readProfiles();

        const post=config.profiles.find(p=>p.id===config.active);
        if(post.id!==payload.id)throw Error('Post selection changed. Reopen setup.');
        if(!active)throw Error('Open a study or artwork first');
        const layout=validateProject(payload.layout,active.doc);
        if(layout.image?.enabled&&post.kind!=='grbl')throw Error('Image output requires the GRBL file post. Turn off image output to export vectors alone.');
        const request={sources:active.sources,layout,field:post.field};
        let data,arcReport;
        if(post.kind==='dat'){
          const {encodeDAT}=await import('./miyachi.mjs');
          data=encodeDAT(active.doc,layout,post.planned?await worker('--preview',request):null,post.field,await (await optics).options());
        }else if(post.kind==='grbl'){
          const encoded=await worker(payload.arcs===true?'--export-arcs':'--export-gcode',request);
          data=await assemble(layout,encoded.gcode);arcReport=encoded.arcReport;
        }else data=JSON.stringify(await worker('--preview',request),null,2)+'\n';
        const defaultPath=post.stem+(arcReport?'-arcs':'')+(post.kind==='dat'?'-OFFLINE-TEST':'')+'.'+post.extension;
        const result=await dialog.showSaveDialog(getWindow(),{title:'Post process · '+post.name,defaultPath,filters:[{name:post.name,extensions:[post.extension]}]});
        if(result.canceled||!result.filePath)return null;
        if(path.extname(result.filePath).toLowerCase()!=='.'+post.extension)throw Error('Choose a .'+post.extension+' filename');
        if(post.kind==='dat')await fs.writeFile(result.filePath,data,{flag:'wx'});
        else await atomicWrite(result.filePath,data);
        return {name:path.basename(result.filePath),size:Buffer.byteLength(data),arcReport};
      }
      if(action==='compare-lec-reference'){
        const pick=async(title,ext)=>{
          const result=await dialog.showOpenDialog(getWindow(),{title,properties:['openFile'],filters:[{name:ext.toUpperCase(),extensions:[ext]}]});
          return result.canceled?null:result.filePaths[0];
        };
        const json=await pick('Choose a saved controller inspection','json');
        if(!json)return null;
        const report=JSON.parse(await readBounded(json,4*1024*1024));
        const file=await pick('Choose the corresponding single-object DAT','dat');
        if(!file)return null;
        const {compareReference}=await import('./lec-compare.mjs');
        return [path.basename(json)+' → '+path.basename(file),...compareReference(report,await readBounded(file,10*1024*1024,true))];
      }
      if(action==='create-lec-probe'){
        const {probeName,makeProbe}=await import('./lec-validation.mjs');
        const result=await dialog.showSaveDialog(getWindow(),{title:'Save disabled LEC reference square',defaultPath:probeName,filters:[{name:'Reference square',extensions:['dat']}]});
        if(result.canceled||!result.filePath)return null;
        if(path.basename(result.filePath)!==probeName)throw Error('Keep the reference filename '+probeName+'.');
        await fs.writeFile(result.filePath,makeProbe(),{flag:'wx'});
        return probeName;
      }
      if(action==='rehearse-lec-probe'){
        const {rehearseProbe}=await import('./lec-inspect.mjs');
        jobReport={...await rehearseProbe(),laserTool:app.getVersion()};
        return jobReport;
      }
      if(action==='validate-lec-probe'){
        const {probeName,verifyProbe}=await import('./lec-validation.mjs');
        const snapshot=inventorySnapshot;
        if(!snapshot||snapshot.error||snapshot.host!==payload.host||snapshot.folder!==payload.folder||
           snapshot.versions[2]!=='2.2.30.4'||!snapshot.names.includes(probeName))
          throw Error('Refresh firmware and jobs. Validation requires '+probeName+' on application 2.2.30.4.');
        const pick=await dialog.showOpenDialog(getWindow(),{title:'Verify the local copy of '+probeName,properties:['openFile'],filters:[{name:'Reference square',extensions:['dat']}]});
        if(pick.canceled||!pick.filePaths.length)return null;
        if(path.basename(pick.filePaths[0])!==probeName)throw Error('Select '+probeName+'.');
        const bytes=await readBounded(pick.filePaths[0],1024*1024,true);
        verifyProbe(bytes);
        const choice=await dialog.showMessageBox(getWindow(),{
          type:'warning',title:'Controller validation',message:'Load '+probeName+' from '+snapshot.folder.toUpperCase()+' on '+snapshot.host+' into RAM?',
          detail:'Confirm physical emission isolation, SYSTEM ENABLE off, external starts inhibited and no other user or automation. Only the local copy was verified. Confirm the same file is on the controller. LaserTool takes exclusive control and requests release to LANStream. The job may remain active. No execution, motion or save command is sent.',
          buttons:['Cancel','Confirm isolation and validate'],defaultId:0,cancelId:0});
        if(choice.response!==1)return null;
        if(inventorySnapshot!==snapshot)throw Error('Inventory changed. Check firmware and jobs again.');
        inventorySnapshot=null;
        const {validateProbe}=await import('./lec-inspect.mjs');
        jobReport={...await validateProbe({...snapshot,name:probeName},bytes),inventoryConfiguration:snapshot.configuration,laserTool:app.getVersion()};
        return jobReport;
      }
      if(action==='lec-first-visit'){
        const {endpoint}=await import('./lec-transfer.mjs');
        const host=payload.host;
        endpoint({host,folder:'flash',user:'unused',password:''});
        const result=await dialog.showSaveDialog(getWindow(),{
          title:'Choose a new local report before reading controller status',
          defaultPath:'LEC-first-visit-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json',
          filters:[{name:'First visit diagnostics',extensions:['json']}]});
        if(result.canceled||!result.filePath)return null;
        const file=result.filePath;
        if(!file.toLowerCase().endsWith('.json'))throw Error('Choose a new JSON file.');
        const {version,revision=null}=require('../package.json');
        const {firstVisit}=await import('./lec-inspect.mjs');
        const build={version,revision,platform:process.platform,arch:process.arch,
          osRelease:require('node:os').release(),electron:process.versions.electron};
        let first=true;
        const save=async report=>{
          const text=JSON.stringify(report,null,2)+'\n';
          if(first){
            await fs.writeFile(file,text,{flag:'wx',mode:0o600});
            first=false;
          }else await atomicWrite(file,text);
        };
        const report=await firstVisit({host,build,notes:String(payload.notes||''),save});
        return {name:path.basename(file),state:report.state,error:report.error,elapsedMs:report.elapsedMs,
          replies:report.queries.filter(q=>q.reply!==undefined).length,warnings:report.warnings,
          application:report.data.versions?.[2],owner:report.data.owner,active:report.data.activeJob?.name,
          signals:report.data.ioFirst?.standard};
      }
      if(action==='lec-inventory'){
        accounts.reset();inventorySnapshot=null;
        const result=await (await import('./lec-transfer.mjs')).inventory(payload);
        inventorySnapshot={host:payload.host,folder:payload.folder,...result};
        const saved=await accounts.checked(payload.host,result.versions[1]).catch(()=>false);
        return {...result,saved};
      }
      if(action==='backup-controller-usb'){
        const snapshot=inventorySnapshot;
        const {jobName}=await import('./lec-transfer.mjs');
        const name=jobName(payload.name);
        if(!snapshot||snapshot.error||snapshot.host!==payload.host||snapshot.folder!=='flash'||!snapshot.names.includes(name))
          throw Error('Check firmware & jobs on internal flash again.');
        if(snapshot.versions[2]!=='2.2.30.4')throw Error('USB backup currently supports application 2.2.30.4 only.');
        const target='LT'+require('node:crypto').randomBytes(3).toString('hex').toUpperCase()+'.dat';
        const choice=await dialog.showMessageBox(getWindow(),{
          type:'warning',title:'Save active job to controller USB',message:'Save active '+name+' on '+snapshot.host+' as '+target+'?',
          detail:'Use a blank USB stick in the controller. Confirm SYSTEM ENABLE is OFF, external starts are inhibited, the machine is idle and nobody else is using it. LaserTool requests exclusive control, checks the active name, writes the in-memory job to USB and requests release to LANStream. This cannot verify file contents or unsaved edits. No load or start command.',
          buttons:['Cancel','Save to controller USB'],defaultId:0,cancelId:0});
        if(choice.response!==1)return null;
        const {backupUSB}=await import('./lec-inspect.mjs');
        const r=await backupUSB({...snapshot,name},target);
        return {target,state:r.backup.state,error:r.error,control:r.control};
      }
      if(action==='inspect-controller-job'){
        const snapshot=inventorySnapshot;
        const {jobName}=await import('./lec-transfer.mjs');
        const name=jobName(payload.name);
        if(!snapshot||snapshot.error||snapshot.host!==payload.host||snapshot.folder!==payload.folder||!snapshot.names.includes(name))
          throw Error('Check firmware & jobs again before inspecting.');
        const allowLoad=payload.allowLoad===true&&snapshot.folder==='flash';
        const choice=await dialog.showMessageBox(getWindow(),{
          type:'warning',title:'Inspect controller job',message:'Inspect '+name+' on '+snapshot.host+'?',
          detail:'Confirm the machine is idle, SYSTEM ENABLE is OFF, external starts are inhibited and no other operator or automation is using the controller. LaserTool will request exclusive control and then request release to LANStream. '+(allowLoad?'If no job is active, this will load the selected original from flash into RAM and may leave it active.':'Only the currently active job will be inspected.')+' No execution or file writes are requested.',
          buttons:['Cancel',allowLoad?'Allow load and inspect':'Inspect active job'],defaultId:0,cancelId:0});
        if(choice.response!==1)return null;
        const {inspectJob}=await import('./lec-inspect.mjs');
        jobReport={...await inspectJob({...snapshot,name,allowLoad}),inventoryConfiguration:snapshot.configuration,laserTool:app.getVersion()};
        return jobReport;
      }
      if(action==='save-fixture'){
        const {markingBatch}=await import('./ui/marking-batch.mjs');
        const {manifest}=markingBatch(payload.values,payload.bed);
        const result=await dialog.showSaveDialog(getWindow(),{defaultPath:'fixture.json',filters:[{name:'Artwork fixture',extensions:['json']}]});
        if(result.canceled||!result.filePath)return null;
        if(!result.filePath.toLowerCase().endsWith('.json'))throw Error('Choose a new .json filename');
        await fs.writeFile(result.filePath,JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
        return path.basename(result.filePath);
      }
      if(action==='save-controller-report'){
        if(!jobReport)throw Error('Inspect the controller first.');
        const result=await dialog.showSaveDialog(getWindow(),{title:'Save controller diagnostic report',defaultPath:(jobReport.validation?.simulated?'SIMULATED-LEC-':jobReport.validation?'LEC-validation-':'LEC-inspection-')+jobReport.created.replace(/[:.]/g,'-')+'.json',filters:[{name:'Controller report',extensions:['json']}]});
        if(result.canceled||!result.filePath)return null;
        if(!result.filePath.toLowerCase().endsWith('.json'))throw Error('Choose a new .json filename');
        const notes=String(payload?.notes||'').trim().slice(0,2000);
        await fs.writeFile(result.filePath,JSON.stringify({...jobReport,notes},null,2)+'\n',{flag:'wx',mode:0o600});
        return path.basename(result.filePath);
      }
      if(action==='lec-forget'){
        await accounts.forget(payload.host);return true;
      }
      if(action==='save-inspection'){
        if(!inspection)throw Error('Inspect a DAT first');
        const result=await dialog.showSaveDialog(getWindow(),{defaultPath:'DAT-'+inspection.sha256.slice(0,12)+'.json',filters:[{name:'DAT analysis',extensions:['json']}]});
        if(result.canceled||!result.filePath)return null;
        if(!result.filePath.toLowerCase().endsWith('.json'))throw Error('Choose a new .json filename');
        await fs.writeFile(result.filePath,JSON.stringify(inspection,null,2)+'\n',{flag:'wx'});
        return path.basename(result.filePath);
      }
      if(['lec-list','lec-upload','lec-download','inspect-dat'].includes(action)){
        if(action!=='inspect-dat')payload=await accounts.resolve(payload);
        const result=await require('./lec-files.cjs').controllerFiles({action,payload,dialog,win:getWindow(),readBounded});
        if(action==='lec-list'&&payload.remember&&!payload.saved)await accounts.save(payload);
        if(result?.report)inspection=result.report;
        return result;
      }
      if(action==='open-dat'){
        const {decodeDAT,asSVG}=await import('./miyachi.mjs');
        const {canceled,filePaths}=await dialog.showOpenDialog(getWindow(),{properties:['openFile'],filters:[{name:'LEC outline study',extensions:['dat']}]});
        if(canceled||!filePaths.length)return null;
        const file=filePaths[0],name=path.basename(file);
        const units=await (await optics).options();
        const bytes=await readBounded(file,10*1024*1024,true);
        const {readContainer}=await import('./dat-container.mjs');
        let nativeFill=false;
        if(readContainer(bytes).records.some(r=>r.properties.some(p=>p.key==='NativeFillList'&&p.bytes.length))){
          const {response}=await dialog.showMessageBox(getWindow(),{
            type:'question',buttons:['Outlines only','Include fill strokes','Cancel'],defaultId:0,cancelId:2,
            message:'This DAT contains separate fill strokes.',
            detail:'Including fills converts them to ordinary editable paths, even for disabled objects. Applying a new fill afterwards can duplicate strokes.'
          });
          if(response===2)return null;
          nativeFill=response===1;
        }
        const decoded=decodeDAT(bytes,{...units,nativeFill});
        const sources=[{name:'lec-outlines.svg',format:'svg',text:asSVG(decoded)}],doc=await parse(sources);
        const layers=[],groups=[];
        let index=0;
        for(const [i,obj] of decoded.objects.entries()){
          const id='lec-'+i;
          const layer=newLayer(obj.name,i,id);layer.miyachi=obj.values;
          layers.push(layer);
          const items=obj.lines.map(()=>({index:index++,matrix:[1,0,0,1],dx:0,dy:0}));
          groups.push({id:'group-'+i,name:obj.name,layerId:id,items,dx:9,dy:9,repairTolerance:0});
        }
        if(index!==doc.paths.length)throw Error('Outline count changed during import');
        const layout=validateProject({...newProject(doc,{groups:[]}),layers,groups,miyachi:decoded.job},doc);await sizeStock(layout);
        if(!await discard())return null;
        await store.clearRecovery();active={sources,doc,name};dirty=true;recoveredFrom=null;
        return {doc,layout,name,dirty,notice:(nativeFill?'DAT outlines and fill strokes':'DAT raw outlines')+' · '+units.scale+(units.fieldUnits?' bits/mm from selected lens':' bits/mm assumed for editing')+', repositioned to stock. Original transforms and unsupported fields omitted ('+decoded.ignored+' skipped). Keep the original file.'};
      }
      if(action==='preview-dat'||action==='export-dat'){
        if(!active)throw Error('Import a drawing first');
        const {encodeDAT,decodeDAT}=await import('./miyachi.mjs');
        const layout=validateProject(payload.layout,active.doc);
        if(layout.image?.enabled)throw Error('DAT does not support image output.');
        const field=await machine(true);
        const compiled=payload.planned===true?await worker('--preview',{sources:active.sources,layout,field}):null;
        const units=await (await optics).options();
        if(payload.generateHatch===true){
          Object.assign(units,{managed:true,nativeFill:true,generateHatch:true,
            label:'Managed native hatch · '+units.scale+' bits/mm '+(units.fieldUnits?'from lens':'assumed')});
        }
        const data=encodeDAT(active.doc,layout,compiled,field,units),decoded=decodeDAT(data,units);
        if(action==='preview-dat'){
          let original;
          if(units.toleranceMM){
            const {plan,fromWorkshop}=await import('./ui/miyachi-plan.mjs');
            original=(compiled?fromWorkshop(compiled,layout):plan(active.doc,layout)).lines;
          }
          const bounds=decoded.bounds;
          const rangeWarning=Math.min(bounds.left,bounds.bottom)*units.scale < -32768 ||
            Math.max(bounds.right,bounds.top)*units.scale > 32767;
          return {original,rangeWarning,scale:units.scale,fieldUnits:units.fieldUnits,connected:units.connected,units:units.label,lines:decoded.objects.flatMap(o=>o.lines),bounds:decoded.bounds,bytes:data.length};
        }
        const {canceled,filePath}=await dialog.showSaveDialog(getWindow(),{defaultPath:'LaserTool-OFFLINE-TEST.dat',filters:[{name:'Offline LEC test only',extensions:['dat']}]});
        if(canceled||!filePath)return null;
        if(path.extname(filePath).toLowerCase()!=='.dat')throw Error('Choose a .dat filename');
        // A lossy test export must never replace a source job.
        await fs.writeFile(filePath,data,{flag:'wx'});
        return {name:path.basename(filePath),bytes:data.length};
      }
      if(action==='machine-profile'){const {profileView}=require('./machine-profile.cjs');return profileView(await store.machineProfile());}
      if(action==='save-machine-profile'){const {profileView}=require('./machine-profile.cjs');return profileView(await store.changeMachineProfile('edit',payload));}
      if(action==='capture-machine-observation'){
        const snapshot=await lab.request('snapshot');
        if(snapshot.transport!=='VirtualCNC PTY'||!snapshot.identity?.length||snapshot.state.startsWith('Interrupted'))throw new Error('Connect the private VirtualCNC and complete its handshake before capturing a simulator observation.');
        const {profileView}=require('./machine-profile.cjs');return profileView(await store.changeMachineProfile('observe',{transport:'VirtualCNC PTY',capturedAt:new Date().toISOString(),identity:snapshot.identity,settings:snapshot.settings}));
      }
      if(action==='connection-report'||action==='export-connection-report'){
        const report=await connectionReport(lab,{binary});
        if(action==='connection-report')return report;
        const {canceled,filePath}=await dialog.showSaveDialog(getWindow(),{defaultPath:'LaserTool-connection-report.json',filters:[{name:'Connection diagnostics',extensions:['json']}]});
        if(canceled||!filePath)return null;
        await atomicWrite(filePath,JSON.stringify(report,null,2)+'\n');return {name:path.basename(filePath)};
      }
      if(action==='copy'){
        const copied=await captureSelection(active,payload);
        await clipboard.writeText(copied.text);
        return {count:copied.count};
      }
      if(action==='paste'){
        const replace=active?.example&&!dirty;
        const pasted=await pasteSelection(await clipboard.readText(),replace?null:active,payload,parse,payload.pasteMode);
        if(replace)await sizeStock(pasted.layout);
        active={sources:pasted.sources,doc:pasted.doc,name:replace?'Pasted artwork':active?.name||'Pasted artwork'};dirty=true;
        return {doc:pasted.doc,layout:pasted.layout,addedFrom:replace?undefined:pasted.addedFrom,addedLayerId:pasted.addedLayerId,dirty:true};
      }
      if(action==='example'){
        if(active||dirty)throw Error('A study is already open.');
        const field=await machine();
        const side=Math.min(30,field.width/2,field.height/2);
        const inset=Math.min(10,side/2);
        const sources=[{name:'Square.svg',format:'svg',text:`<svg xmlns="http://www.w3.org/2000/svg" width="${side}mm" height="${side}mm" viewBox="0 0 ${side} ${side}"><rect width="${side}" height="${side}"/></svg>`}];
        const doc=await parse(sources);
        const layout=newProject(doc,initialLayout(doc));
        await sizeStock(layout);
        layout.placement.x=layout.placement.y=inset;
        layout.layers[0].name='Square';layout.layers[0].operation.kind='cut';
        for(const g of layout.groups){g.name='Square';g.dx=g.dy=inset}
        active={sources,doc,name:'Example square',example:true};
        return {doc,layout,name:active.name,dirty:false};
      }
      if(action==='lightburn'){
        const doc={paths:[],warnings:[]},layout=validateProject(payload,doc);
        if(!layout.groups.length||layout.layers.some(l=>l.include||l.operation.kind!=='unassigned'||l.operation.speed!==null||l.operation.power!==null))throw Error('Import requires disabled, unassigned layers.');
        await sizeStock(layout);
        if(!await discard())return null;
        await store.clearRecovery();if(recoveredFrom)await store.clearRecovery(recoveredFrom);
        active={sources:[],doc,name:'LightBurn import'};dirty=true;recoveredFrom=null;
        return {doc,layout,dirty:true,name:active.name,notice:'Imported geometry only. Output is disabled. Verify orientation, stock and layer settings.'};
      }
      if(action==='new'){
        if(!await discard())return null;
        const doc={paths:[],warnings:[]};
        const layout=validateProject({version:4,layers:[newLayer('Artwork')],groups:[],placement:{mode:'relative',anchor:'bottom-left',x:10,y:10},stock:{enabled:true,x:0,y:0,width:400,height:400}},doc);await sizeStock(layout);
        await store.clearRecovery();if(recoveredFrom)await store.clearRecovery(recoveredFrom);
        active={sources:[],doc,name:'Untitled study'};dirty=false;recoveredFrom=null;
        return {doc,layout,name:'Untitled study',dirty:false};
      }
      if(action==='generate-tests'){
        const {generateMaterialTest}=await import('./ui/material-tests.mjs');
        const generated=generateMaterialTest(payload,await machine()),doc=await parse(generated.sources);
        if(doc.paths.length!==generated.sampleCount)throw new Error('Generated source mapping changed; no study was created.');
        const layout=validateProject(generated.layout,doc);
        if(!await discard())return null;
        await store.clearRecovery();if(recoveredFrom)await store.clearRecovery(recoveredFrom);
        active={sources:generated.sources,doc,name:layout.experiment.title};dirty=true;recoveredFrom=null;
        return {doc,layout,dirty:true,name:layout.experiment.title};
      }
      if(action==='run-history')return await store.runs();
      if(action==='export-run-history'){
       const runs=await store.runs();const {canceled,filePath}=await dialog.showSaveDialog(getWindow(),{defaultPath:'LaserTool-virtual-runs.json',filters:[{name:'Virtual run history',extensions:['json']}]});if(canceled||!filePath)return null;await atomicWrite(filePath,JSON.stringify({format:'LaserTool-virtual-run-history',version:1,hardwareEnabled:false,runs},null,2)+'\n');return {name:path.basename(filePath)};
      }
      if(action==='recoveries')return await store.recoveries();
      if(action==='material-library')return await store.materialLibrary();
      if(action==='material-edit'){if(!payload||typeof payload.action!=='string')throw new Error('Invalid material edit');return await store.changeMaterials(payload.action,payload.value);}
      if(action==='presets')return (await store.presets()).map(validatePreset);
      if(action==='preset-save')return await store.savePreset(validatePreset(payload));
      if(action==='preset-delete'){if(typeof payload!=='string')throw new Error('Invalid preset');return await store.deletePreset(payload);}
      if(action==='autosave'){
        if(!active||!dirty)return null;
        const layout=validateProject(payload.layout,active.doc);
        await store.saveRecovery({format:'LaserTool-offline-study',version:studyVersion(layout),units:'mm',sources:active.sources,layout},payload.name);
        if(recoveredFrom){await store.clearRecovery(recoveredFrom);recoveredFrom=null;}
        return {savedAt:new Date().toISOString()};
      }
      if(action==='recover'){
        if(!await discard())return null;
        const saved=await store.restore(payload);
        if(saved.format!=='LaserTool-offline-study'||![3,4,5,6,7,8,9,10,11,12,13,14].includes(saved.version)||saved.units!=='mm')throw new Error('Unsupported recovery file');
        const doc=await parse(saved.sources),layout=validateProject(saved.layout,doc);
        await store.clearRecovery();active={sources:saved.sources,doc,name:saved.recovery?.name||'Recovered study'};dirty=true;recoveredFrom=payload===store.recoveryId?null:payload;
        return {doc,layout,name:saved.recovery?.name||'Recovered study',dirty:true};
      }
      if(action==='inspect-import'){
        pendingImport=null;
        const pick=await dialog.showOpenDialog(getWindow(),{properties:['openFile'],filters:[{name:'Artwork',extensions:['svg','dxf']}]});
        if(pick.canceled||!pick.filePaths.length)return null;
        const source=await sourceFile(pick.filePaths[0]);
        const doc=await parse([source]);
        pendingImport=source;
        return {name:source.name,doc};
      }
      if(['import' ,'import-svg','append','open','place-import'].includes(action)){
        if(action==='open'&&!await discard())return null;
        const extensions=action==='open'?['ltstudy']:action==='import'?['dxf']:action==='import-svg'?['svg']:['dxf','svg'];
        const {canceled,filePaths}=action==='place-import'?{canceled:!pendingImport,filePaths:[pendingImport?.name]}:await dialog.showOpenDialog(getWindow(),{properties:['openFile'],filters:[{name:action==='open'?'LaserTool study':'Artwork',extensions}]});
        if(canceled||!filePaths.length)return null;
        const file=filePaths[0];let sources,layout,version=1,name=path.basename(file);
        if(action==='open'){
          const saved=JSON.parse(await readBounded(file,STUDY_LIMIT));
          if(saved.format!=='LaserTool-offline-study'||![1,2,3,4,5,6,7,8,9,10,11,12,13,14].includes(saved.version)||saved.units!=='mm')throw new Error('Unsupported study format/version');
          sources=saved.version>=3?saved.sources:[{name:saved.source?.name,format:'dxf',text:saved.source?.text}];layout=saved.layout;version=saved.version;
          if(!layout)throw new Error('Missing study layout');
        }else if(action==='place-import'){sources=[pendingImport];pendingImport=null}else sources=[await sourceFile(file)];
        const replaceExample=active?.example&&!payload?.image&&!payload?.groups?.some(g=>g.items.some(i=>i.draw))&&['import','import-svg','place-import'].includes(action);
        if(replaceExample&&!await discard())return null;
        if(action!=='open'&&active&&!replaceExample&&(active.sources.length||payload?.groups?.length||dirty)){
          const before=validateProject(payload,active.doc);const addedDoc=await parse(sources);const added=newProject(addedDoc,initialLayout(addedDoc));const offset=active.doc.paths.length;
          sources=[...active.sources,...sources];const doc=await parse(sources);
          const layerMap=new Map();for(const l of added.layers){const id=randomUUID();layerMap.set(l.id,id);l.id=id;l.name=`${name}: ${l.name}`.slice(0,80);}
          const points=addedDoc.paths.flatMap(p=>p.points),minX=points.reduce((n,p)=>Math.min(n,p.x),Infinity),minY=points.reduce((n,p)=>Math.min(n,p.y),Infinity);
          const corner=before.stock.enabled?before.stock:{x:0,y:0};
          for(const g of added.groups){g.id=randomUUID();g.layerId=layerMap.get(g.layerId);g.dx+=corner.x+10-minX;g.dy+=corner.y+10-minY;for(const item of g.items)item.index+=offset;}
          layout=validateProject({...before,layers:[...before.layers,...added.layers],groups:[...before.groups,...added.groups]},doc);
          active={sources,doc,name:active.name||name};dirty=true;return {doc,layout,dirty:true,addedFrom:before.groups.length,addedLayerId:added.layers[0].id};
        }
        const doc=await parse(sources);
        layout=version>=3?validateProject(layout,doc):version===2?upgradeV2(layout,doc):upgradeV1(layout?validateLayout(layout,doc.paths.length):initialLayout(doc),doc);
        if(action!=='open'){
          layout=newProject(doc,initialLayout(doc));await sizeStock(layout);
          const points=doc.paths.flatMap(p=>p.points),minX=points.reduce((n,p)=>Math.min(n,p.x),Infinity),minY=points.reduce((n,p)=>Math.min(n,p.y),Infinity);
          for(const g of layout.groups){g.dx+=10-minX;g.dy+=10-minY;}
        }
        await store.clearRecovery();active={sources,doc,name};dirty=action!=='open';recoveredFrom=null;return {doc,layout,name,dirty};
      }
      if(action==='lab-load'||action==='lab-frame'){
        if(!active)throw new Error('Import artwork first');
        const layout=validateProject(payload,active.doc);
        if(layout.image?.enabled)throw Error('Mixed jobs are GRBL file only.');
        const plan=await worker('--preview',{sources:active.sources,layout,field:await machine()});lab.checkPlan(plan);
        const result=await worker(action==='lab-frame'?'--frame-lab':'--export-gcode',{sources:active.sources,layout,field:await machine()});
        const jobId=result.planId+(action==='lab-frame'?'-frame':'');
        lab.describePlan({planId:jobId,studyName:active.name||active.sources[0].name,sourceHash:plan.sourceHash,mode:action==='lab-frame'?'frame':'job',placement:layout.placement,stock:layout.stock,stats:plan.stats,experiment:layout.experiment?{title:layout.experiment.title,material:layout.experiment.material}:null,layers:layout.layers.filter(l=>l.include).map(l=>({id:l.id,name:l.name,operation:l.operation}))});
        return await lab.request('load',{jobId,code:result.gcode,start:layout.placement.mode==='relative'?[layout.placement.x,layout.placement.y]:undefined});
      }
      if(action==='export-plan' ||action==='export-gcode'||action==='export-arcs'){
        if(!active)throw new Error('Import artwork first');
        const layout=validateProject(payload,active.doc);
        if(layout.image?.enabled&&action==='export-plan')throw Error('Mixed jobs require G-code export.');
        const result=await worker(action==='export-plan'?'--preview':action==='export-arcs'?'--export-arcs':'--export-gcode',{sources:active.sources,layout,field:await machine()});
        if(action!=='export-plan')result.gcode=await assemble(layout,result.gcode);
        const extension=action==='export-plan'?'json':'nc';
        const {canceled,filePath}=await dialog.showSaveDialog(getWindow(),{defaultPath:`LaserTool-offline-plan${result.arcReport?'-arcs':''}.${extension}`,filters:[{name:action==='export-plan'?'Offline plan':'Experimental GRBL G-code',extensions:[extension]}]});
        if(canceled||!filePath)return null;
        await atomicWrite(filePath,action==='export-plan'?JSON.stringify(result,null,2)+'\n':result.gcode);
        return {name:path.basename(filePath),arcReport:result.arcReport};
      }
      if(action==='preview'||action==='audit-linear'){
        if(!active)throw new Error('Import artwork first');
        const layout=validateProject(payload,active.doc);
        if(action==='audit-linear'&&layout.image?.enabled)throw Error('Mixed jobs use the raster check at export. Linear comparison is vector only.');
        const image=await mixed(layout);
        const result=await worker(action==='audit-linear'?'--audit-linear':'--preview',{sources:active.sources,layout,field:await machine()});
        if(image){
          result.imageSummary={rows:image.scanRows,left:image.left,right:image.right,scans:image.scans,seconds:image.seconds,marked:image.marked};
          result.id=require('node:crypto').createHash('sha256').update(result.id).update(JSON.stringify(layout.image)).digest('hex');
        }
        return result;
      }
      if(action==='export-artwork'){
        if(!active)throw Error('Create artwork first.');
        const layout=validateProject(payload,active.doc);
        if(layout.image?.enabled)throw Error('SVG output is vector only. Turn off image output first.');
        const text=await require('./drawing.cjs').artwork(active.doc,layout,await machine());
        const result=await dialog.showSaveDialog(getWindow(),{title:'Export visible artwork',defaultPath:'Drawing.svg',filters:[{name:'SVG artwork',extensions:['svg']}]});
        if(result.canceled||!result.filePath)return null;
        if(!result.filePath.toLowerCase().endsWith('.svg'))throw Error('Choose an SVG filename.');
        await atomicWrite(result.filePath,text);
        return path.basename(result.filePath);
      }
      if(action==='save'){
        if(!active)throw new Error('Import artwork first');
        const layout=validateProject(payload,active.doc);
        const saved={format:'LaserTool-offline-study',version:studyVersion(layout),units:'mm',sources:active.sources,layout};
        const {canceled,filePath}=await dialog.showSaveDialog(getWindow(),{defaultPath:(active.sources[0]?.name||'Drawing').replace(/\.(dxf|svg)$/i,'')+'.ltstudy',filters:[{name:'LaserTool study',extensions:['ltstudy']}]});
        if(canceled||!filePath)return null;
        if(!filePath.toLowerCase().endsWith('.ltstudy'))throw Error('Choose a .ltstudy file.');
        await atomicWrite(filePath,JSON.stringify(saved)+'\n');active.name=path.basename(filePath);active.example=false;dirty=false;await store.clearRecovery();if(recoveredFrom){await store.clearRecovery(recoveredFrom);recoveredFrom=null;}return {name:path.basename(filePath)};
      }
      throw new Error('Unknown study action');
    }finally{busy=false;if(finishAutosave){autosaving=null;finishAutosave();}if(finishReset){clearRenderer();const done=finishReset;finishReset=null;resetBarrier=null;done();}}
  });
  const install=()=>getWindow().on('close',event=>{
    if(closing)return;if(busy){event.preventDefault();return;}
    if(dirty){event.preventDefault();busy=true;discard().then(async ok=>{if(ok){await store.clearRecovery();if(recoveredFrom)await store.clearRecovery(recoveredFrom);closing=true;getWindow().close();}busy=false;}).catch(()=>{busy=false;});}
  });
  install.rendererReset=()=>{compiler.cancelPreview();if(resetBarrier)return;if(busy){resetBarrier=new Promise(resolve=>{finishReset=resolve;});}else clearRenderer();};
  return install;
}
module.exports={installFiles,readBounded,atomicWrite};
