import {evidence} from './dat-evidence.mjs';
import {arcSummary} from './arc-export.mjs';
import {formats,normalize,defaults,defaultField} from './post-model.mjs';
const $=id=>document.getElementById(id);
const invoke=(action,value)=>window.laserTool.study(action,value);
function modal(id,title,html){
 const d=document.createElement('dialog');d.className='tool-dialog post-dialog';d.id=id;
 d.setAttribute('aria-labelledby',id+'Title');
 d.innerHTML='<div class="dialog-heading"><h2 id="'+id+'Title">'+title+'</h2><button data-close-dialog="'+id+'">Close</button></div>'+html+'<p class="post-status" role="status"></p><p class="dialog-error error" role="alert"></p>';
 document.body.append(d);
 d.querySelector('[data-close-dialog]').onclick=()=>d.close();
 d.oncancel=e=>{if(d.dataset.busy==='yes')e.preventDefault()};
 return d;
}
function status(d,message='',error=false){
 const el=d.querySelector('.post-status');el.textContent=message;el.classList.toggle('error',error);
}
async function run(d,fn){
 if(d.dataset.busy==='yes')return;
 d.dataset.busy='yes';
 const controls=[...d.querySelectorAll('button,input,select,textarea')].filter(el=>!el.disabled);
 controls.forEach(el=>el.disabled=true);
 try{await fn()}catch(err){status(d,err.message,true)}
 finally{controls.forEach(el=>el.disabled=false);d.dataset.busy='no'}
}
function installFiles(){
 const d=modal('lecBrowser','Controller files',`
  <div class="post-grid">
   <label>LEC IPv4 address<input id="lecHost" placeholder="192.168.1.100" autocomplete="off"></label>
   <label>Storage<select id="lecFolder"><option value="flash">Internal flash</option><option value="usb">Attached USB</option></select></label>
   </div>
  <section class="post-hint" id="lecFirstVisit">
   <strong>First connection · read-only diagnostics</strong>
   <p>Enter the controller address above. Choose a new local file to start. Reads both job lists, configuration names, I/O levels and status. No FTP, exclusive control, job load or marking.</p>
   <label>Optional notes<input id="lecVisitNotes" maxlength="1000" placeholder="Lens label, connected accessories, controller display…"></label>
   <p>Review before sharing. The report includes filenames, device replies and your notes. Nothing is sent to us automatically.</p>
   <button id="lecVisit" class="primary">Save first-visit report…</button>
   <div id="lecVisitResult" role="status"></div>
  </section>
  <div class="post-row"><button id="lecInspect" >Inspect local DAT or JOB…</button><button id="lecReport" disabled>Save report…</button></div>
  <details><summary>Compare a saved inspection with a DAT offline</summary>
   <p>For one object, choose its controller report JSON and corresponding DAT. No connection needed.</p>
   <button id="lecReference">Choose report and DAT…</button>
   <pre id="lecReferenceRows" role="status" style="max-height:240px;overflow:auto;white-space:pre-wrap"></pre>
  </details>
  <details id="lecValidation"><summary>Validate a disabled reference square</summary>
   <p>Rehearse with simulated replies offline, or save the fixed zero-power DAT for a supervised controller check. The square spans 20,000 raw units.</p>
   <div class="post-row"><button id="lecRehearse">Rehearse offline</button><button id="lecCreateProbe">Save reference DAT…</button></div>
   <p>For a controller check, place the same LT2D16B2.dat in the selected storage (USB folder &#92;LEC&#92;Jobs). Check firmware &amp; jobs below. Keep the local copy for comparison.</p>
   <p id="lecProbeHint">Requires application 2.2.30.4 and no active job.</p>
   <button id="lecValidate" hidden>Verify local copy and review load…</button>
  </details>
  <div id="lecSummary"   hidden></div>
<div class="post-row"><button id="lecInventory">Check firmware &amp; jobs</button><span class="muted">Read only · no FTP login needed</span></div>
  <div id="lecVersion" hidden></div>
  <div id="lecDifferences" role="status" class="error"></div>
  <details id="lecEvidence" hidden><summary>Compare controller and local DAT profile</summary>
  <table><thead><tr><th>Property</th><th>Value</th><th>Source</th></tr></thead><tbody id="lecRows"></tbody></table>
  <p>Session snapshot only. Matching values do not verify calibration. No machine settings are changed.</p></details>
  <details id="lecDriver"><summary>Check a local laser driver XML</summary>
   <p class="muted">The API identifies the active driver by name. Open a copy from the controller to inspect its power map and timing. Nothing is sent or applied.</p>
   <label>Driver file<input id="lecDriverFile" type="file" accept=".xml"></label>
   <p id="lecDriverInfo" role="status"></p>
  </details>
  <section id="jobReview" hidden>
    <div class="post-row"><strong>Inspect controller job</strong><span class="muted">No FTP needed</span></div>
    <label>Original job<select id="inspectChoice"></select></label>
    <label id="allowLoadRow"><input id="allowLoad" type="checkbox"> If no job is active, allow loading this original from flash</label>
    <p class="muted">Checks the active job by name. Requires temporary exclusive control. No start, motion or save commands.</p>
    <button id="inspectActive" class="primary">Inspect job…</button>
    <div id="backupRow" hidden>
      <p class="muted" id="backupHint"></p>
      <button id="backupUSB" hidden>Save active job to controller USB…</button>
      <div id="backupState" role="status"></div>
    </div>
  </section>
  <section id="jobResult" hidden>
    <div id="jobDetails" role="status"></div>
    <label>Observations (optional)<textarea id="jobNotes" rows="2" maxlength="2000" placeholder="Known diameter, lens marking, messages on the controller…"></textarea></label>
    <p class="muted">Includes job and error object names, driver and lens inventory, versions, raw API replies, geometry, pen profiles and notes. Review before sharing. No login fields or controller address included.</p>
    <button id="saveJobReport" class="primary">Save diagnostic report…</button>
    <span id="jobSaved" role="status"></span>
  </section>
  <details id="ftpOptions"><summary>FTP file transfers</summary>
  <div id="lecSaved" hidden><div class="post-row"><label><input id="useSaved" type="checkbox"> Use saved login for this address and OS</label><button id="forgetLogin">Forget</button></div></div>
  <div id="lecManual"><div class="post-grid"><label>FTP user<input id="lecUser" autocomplete="off" spellcheck="false"></label>
   <label>FTP password<input id="lecPass" type="password" autocomplete="off"></label>
  </div>
  <label id="rememberRow" hidden><input id="rememberLogin" type="checkbox"> Remember on this Mac after a successful listing</label></div>
  <div class="post-hint">Active FTP · TCP 21 · Use an isolated, trusted LAN. Login and file data are unencrypted. Manual fields clear on close.</div>
  <div class="post-row"><strong id="lecDir"></strong><button class="primary" id="lecList">List FTP jobs</button></div>
  <div id="lecJobs"></div>
  <div class="post-row"><button id="lecUp">Upload existing DAT…</button><button id="lecDown" disabled>Download original…</button></div>
  <div class="post-hint">Copy only. No load or start commands. Use validated original jobs only. Keep LaserTool test exports off physical controllers.</div></details>`);
 const options=()=>({host:$('lecHost').value.trim(),folder:$('lecFolder').value,user:$('lecUser').value,password:$('lecPass').value,saved:$('useSaved').checked,remember:$('rememberLogin').checked});
 let selected='';
 function summary(report){
   const details=[report.file+' · '+report.bytes.toLocaleString()+' bytes · '+report.signature,
     report.outlineImport.supported?report.outlineImport.objects+' object(s) · raw outlines readable':'Outline import unavailable · '+report.outlineImport.reason];
   for(const r of report.records.slice(0,4)){
     const v=r.properties.find(p=>p.key==='NativeOutlineList')?.vectors;
     if(v?.rawCentre)details.push(v.triples+' triples · '+v.widthHeightMMIfMicrometres.join(' × ')+' mm assuming µm · raw radius '+v.rawRadiusRange.join('–'));
   }
   details.push(...report.warnings,'SHA-256 '+report.sha256);
   $('lecSummary').textContent=details.join('\n');$('lecSummary').hidden=false;$('lecReport').disabled=false;
 }
 $('lecReference').onclick=()=>run(d,async()=>{
   $('lecReferenceRows').textContent='';
   const rows=await invoke('compare-lec-reference');
   if(rows)$('lecReferenceRows').textContent=rows.join('\n');
   status(d,rows?'Compared locally. Files unchanged.':'Cancelled.');
 });
 $('lecInspect').onclick=()=>run(d,async()=>{
   const result=await invoke('inspect-dat');
   if(result){summary(result.report);status(d,'Original unchanged. Save the report for comparison.')}
 });
 $('lecReport').onclick=()=>run(d,async()=>{
   const file=await invoke('save-inspection');if(file)status(d,'Saved '+file)
 });
 function clear(){
   selected='';$('lecJobs').textContent='List jobs to browse this folder.';$('lecDown').disabled=true;
   $('lecDir').textContent=($('lecFolder').value==='flash'?'/Disk':'/USBFlash')+'/LEC/Jobs';
   status(d)
 }
 function account(saved=false,checked=false){
   $('lecSaved').hidden=!saved;
   $('useSaved').checked=saved;
   $('lecManual').hidden=saved;
   $('rememberRow').hidden=!checked;
   $('rememberLogin').checked=false;
   $('lecUser').value=$('lecPass').value='';
   clear();
 }
 $('useSaved').onchange=()=>{clear();$('lecManual').hidden=$('useSaved').checked};
 $('forgetLogin').onclick=()=>run(d,async()=>{
   await invoke('lec-forget',{host:options().host});account(false,true);status(d,'Saved login removed.');
 });
 let activeLaser=null,inventory=null,optics=null;
 function compare(xml){
   $('lecEvidence').hidden=!inventory;
   $('lecRows').replaceChildren();
   $('lecDifferences').textContent='';
   if(!inventory)return;
   const {rows,warnings}=evidence(inventory,optics,xml);
   for(const cells of rows){
     const tr=document.createElement('tr');
     for(const cell of cells){
       const td=document.createElement('td');td.textContent=cell;tr.append(td);
     }
     $('lecRows').append(tr);
   }
   $('lecDifferences').textContent=warnings.join(' ');
 }
 $('lecDriverFile').onchange=()=>run(d,async()=>{
   const file=$('lecDriverFile').files[0];
   const info=$('lecDriverInfo');
   info.textContent='';compare();
   if(!file)return;
   if(file.size>1024*1024)throw Error('Driver XML exceeds 1 MiB.');
   const bytes=new Uint8Array(await file.arrayBuffer());
   const encoding=bytes[0]===255&&bytes[1]===254||bytes[1]===0?'utf-16le':
     bytes[0]===254&&bytes[1]===255||bytes[0]===0?'utf-16be':'utf-8';
   const text=new TextDecoder(encoding,{fatal:true}).decode(bytes);
   if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('XML declarations with external definitions are unsupported.');
   // The vendor file contains XML 1.0-invalid NUL references in unused
   // InitString elements. Preserve a nonnumeric sentinel so a corrupt value
   // cannot become a valid setting by concatenating its digits.
   const xml=new DOMParser().parseFromString(text.replace(/&#x0;/g,'\uFFFD'),'application/xml');
   const root=xml.documentElement;
   if(root.tagName!=='Data'||root.getAttribute('type')!=='LaserConfigData'||xml.querySelector('parsererror'))
     throw Error('Expected a LaserConfigData XML file.');
   const read=(key,re)=>{
     const nodes=Array.from(root.children).filter(el=>el.tagName===key);
     if(!nodes.length)return 'missing';
     const value=nodes[0].textContent.trim();
     if(nodes.length!==1||nodes[0].childElementCount||!re.test(value))throw Error('Invalid or duplicate '+key);
     return value;
   };
   const map=read('LsrPowerMap',/^[012]$/), timing=read('LsrTiming',/^[1-9]\d{0,8}$/);
   const name=activeLaser?.split(/[\\/]/).pop();
   const match=!name?'Active driver unknown':name.toLowerCase()===file.name.toLowerCase()
     ?'Filename matches inventory. Contents unverified':'Filename differs from active driver';
   compare({name:file.name,map,timing});
   info.textContent='Local XML · LsrPowerMap '+map+' · LsrTiming '+timing+' · '+match+'.';
 });
 function resetReview(){
   activeLaser=inventory=optics=null;compare();
   $('lecValidate').hidden=true;
   $('lecProbeHint').textContent='Requires application 2.2.30.4 and no active job.';
   $('lecDriverFile').value='';
   $('lecDriverInfo').textContent='';
   $('jobResult').hidden=true;
   $('jobReview').hidden=true;$('allowLoad').checked=false;
   $('inspectChoice').replaceChildren();
 }
 function displayReport(r){
   $('jobResult').hidden=false;
   $('jobSaved').textContent='';
   $('jobNotes').value='';
   const v=r.validation;
   $('saveJobReport').textContent=v?.simulated?'Save simulated report…':'Save diagnostic report…';
   const lines=v?[(v.simulated?'SIMULATION · ':'Controller · ')+v.outcome+' · Control '+r.control,r.name+' · '+r.folder]:[r.name+' · '+(r.complete?'Inspection complete':'Partial report')+' · Control '+r.control];
   if(r.load!=='not requested')lines.push('RAM load · '+r.load);
   if(v&&!v.simulated&&r.load!=='not requested')lines.push('Check locally before restoring operation. The reference may still be active.');
   if(v?.simulated)lines.push('Offline rehearsal only. No controller connection.');
   if(r.error)lines.push(r.error);
   lines.push(...new Set(r.warnings));
   if(r.objectCount!==undefined)lines.push(r.objectCount+' object(s) · coordinate units '+r.coordinateUnit);
   for(const o of r.objects){
     const strategy=o.strategy;
     const mode=strategy?' · '+strategy.label+(strategy.mode===1?' × '+(strategy.passes??'?'):''):'';
     lines.push('#'+o.index+' '+(o.label||'Unknown')+(o.size?' · '+o.size.join(' × '):'')+(o.center?' · centre '+o.center.join(', '):'')+mode+' · '+o.profiles.length+' profiles'+(o.profiles.some(p=>p.list===1)?' (includes fill)':''));
   }
   if(v){
     for(const diff of v.differences)lines.push(diff.field+' · expected '+diff.expected+' · received '+(diff.actual??'missing'));
     lines.push(v.scope,'Local SHA-256 '+v.localSHA256);
   }
   $('jobDetails').textContent=lines.join('\n');
   $('jobDetails').classList.toggle('error',!r.complete);
   $('jobResult').scrollIntoView({block:'nearest'});
 }
 $('lecCreateProbe').onclick=()=>run(d,async()=>{
   const saved=await invoke('create-lec-probe');
   status(d,saved?'Saved '+saved+' locally. No controller connection.':'Cancelled.');
 });
 $('lecRehearse').onclick=()=>run(d,async()=>{
   displayReport(await invoke('rehearse-lec-probe'));
   status(d,'Offline rehearsal · simulated responses only.');
 });
 $('lecValidate').onclick=()=>run(d,async()=>{
   const {host,folder}=options();
   $('jobResult').hidden=true;
   const r=await invoke('validate-lec-probe',{host,folder});
   if(!r)return status(d,'Cancelled.');
   resetReview();$('lecVersion').hidden=true;
   displayReport(r);
   status(d,'Controller check finished. Refresh the inventory before another operation.');
 });
 $('inspectChoice').onchange=()=>{$('allowLoad').checked=false;$('backupState').textContent=''};
 $('backupUSB').onclick=()=>run(d,async()=>{
   const {host}=options();
   $('backupState').textContent='';
   const r=await invoke('backup-controller-usb',{host,name:$('inspectChoice').value});
   if(!r)return status(d,'Cancelled.');
   const warning=r.control==='unconfirmed'?' Control release unconfirmed. Verify locally before further use.':'';
   const message=r.state==='listed'?'Listed on USB. Inspect the file on your computer before relying on it.':
     r.state==='not sent'?'No save sent.':'Check the stick before retrying. Save status: '+r.state+'.';
   $('backupState').textContent=[r.target,message,r.error,warning].filter(Boolean).join(' ');
   $('backupState').classList.toggle('error',!!r.error);
   status(d,'');
 });
 $('inspectActive').onclick=()=>run(d,async()=>{
   const {host,folder}=options();
   const allowLoad=$('allowLoad').checked;
   $('allowLoad').checked=false;
   status(d,'Waiting for confirmation and controller replies…');
   const r=await invoke('inspect-controller-job',{host,folder,name:$('inspectChoice').value,allowLoad});
   if(!r)return status(d,'Cancelled.');
   displayReport(r);status(d,'Save the diagnostic report to share it.');
 });
 $('saveJobReport').onclick=()=>run(d,async()=>{
   const file=await invoke('save-controller-report',{notes:$('jobNotes').value});
   $('jobSaved').textContent=file?'Saved '+file:'Cancelled.';
 });
 $('lecVisit').onclick=()=>run(d,async()=>{
   const result=$('lecVisitResult');
   result.textContent='Choose a new file. Collection can take up to 30 seconds.';
   try{
     const r=await invoke('lec-first-visit',{host:$('lecHost').value.trim(),notes:$('lecVisitNotes').value});
     if(!r){result.textContent='Cancelled. No connection requested.';return}
     const lines=['Saved '+r.name+' · '+r.state+' · '+r.replies+' replies in '+r.elapsedMs+' ms'];
     if(r.error)lines.push('Connection stopped · '+r.error+'. Keep the report for troubleshooting.');
     if(r.application)lines.push('Application '+r.application+' · Owner '+(r.owner||'unknown')+' · Active job '+(r.active||'none reported'));
     if(r.signals)lines.push('High at first sample · '+(Object.keys(r.signals).filter(k=>r.signals[k]).join(', ')||'none')+'. Levels cannot verify safety.');
     if(r.warnings.length)lines.push(...r.warnings);
     result.textContent=lines.join('\n');
   }catch(e){result.textContent=e.message}
 });
 $('lecHost').addEventListener('input',()=>{$('lecVisitResult').textContent=''});
 $('lecInventory').onclick=()=>run(d,async()=>{
   resetReview();
   account();
   $('lecVersion').hidden=true;status(d,'Reading controller inventory…');
   const {host,folder}=options();
   const result=await invoke('lec-inventory',{host,folder});
   $('lecVersion').textContent='FPGA '+result.versions[0]+' · OS '+result.versions[1]+' · Application '+result.versions[2]+'\n'+
     (result.error?'Job list returned code '+result.error:result.names.join(', ')||'No stored jobs reported.');
   const cfg=result.configuration;
   activeLaser=cfg.laser;
   inventory=result;
   const supported=result.versions[2]==='2.2.30.4';
   const found=!result.error&&result.names.includes('LT2D16B2.dat');
   $('lecValidate').hidden=!supported||!found;
   $('lecProbeHint').textContent=!supported?'Controller check requires application 2.2.30.4.':
     !found?'Reference file absent or listing unavailable.':'Reference name listed. Verify physical isolation before loading. No execution command will be sent.';
   if(supported&&found)$('lecValidation').open=true;
   optics=await invoke('optics-info').catch(()=>null);
   compare();
   $('lecVersion').textContent+='\nLaser driver '+(cfg.laser||'unavailable')+' · Lens '+(cfg.lens||'unavailable')+
     ' · KFactor '+(cfg.kFactor??'unavailable')+'\nPower mapping and timing require the driver XML.';
   if(cfg.catalogs){
     for(const [label,entries,active] of [['Lenses',cfg.catalogs.lenses,cfg.lens],['Laser drivers',cfg.catalogs.lasers,cfg.laser]]){
       const lines=entries?.map(e=>(e.matchesActive?'✓ ':'')+e.displayName+' · '+e.filename);
       const missing=entries&&active&&!entries.some(e=>e.matchesActive);
       $('lecVersion').textContent+='\n'+label+(missing?' (active filename not listed)':'')+'\n'+
         (lines?lines.join('\n')||'Empty catalog':'Catalog unavailable');
     }
   }
   account(result.saved,true);
   $('lecVersion').hidden=false;
   const names=result.names.filter(n=>/\.dat$/i.test(n));
   $('inspectChoice').replaceChildren(...names.map(n=>new Option(n,n)));
   $('allowLoadRow').hidden=folder!=='flash';
   $('backupRow').hidden=folder!=='flash';
   $('backupState').textContent='';
   $('backupUSB').hidden=result.versions[2]!=='2.2.30.4';
   $('backupHint').textContent=$('backupUSB').hidden?
     'USB save is limited to application 2.2.30.4. Older firmware may lose vectors on subsequent saves. Preserve original jobs before any update.':
     'Separate action · saves the active job to a blank stick in the controller under a new name. Never loads a job. No FTP required.';
   $('jobReview').hidden=!names.length||!!result.error;
   status(d,$('jobReview').hidden?'No DAT jobs listed. Check storage.':'Select the original job to inspect it without FTP.');
   if(supported&&found)$('lecValidation').scrollIntoView({block:'nearest'});
   else if(!$('jobReview').hidden)$('jobReview').scrollIntoView({block:'nearest'});
 });
 $('lecHost').addEventListener('input',()=>{resetReview();$('lecVersion').hidden=true;account()});
 $('lecFolder').addEventListener('input',()=>{resetReview();$('lecVersion').hidden=true});
 for(const id of ['lecHost','lecFolder','lecUser','lecPass'])$(id).oninput=clear;
 $('lecFiles').onclick=()=>{clear();$('ftpOptions').open=false;d.showModal();d.scrollTop=0};
 d.onclose=()=>{resetReview();$('lecVersion').hidden=true;account()};
 async function activity(action){
   const opt=options();
   if(action==='list')clear();
   await run(d,async()=>{
     status(d,action==='list'?'Reading directory…':'Waiting for file selection or transfer…');
     const result=await invoke('lec-'+action,{...opt,name:selected});
     if(!result){status(d,'Cancelled.');return}
     if(action==='list'){
       if(opt.remember&&!opt.saved)account(true,true);
       $('lecJobs').replaceChildren();
       if(!result.length)$('lecJobs').textContent='No DAT files in this folder.';
       for(const entry of result){
         const row=document.createElement('button'),size=document.createElement('span');
         row.type='button';row.textContent=entry.name;row.disabled=!entry.supported;
         row.setAttribute('aria-pressed','false');
         size.textContent=entry.size.toLocaleString()+' B';row.append(size);
         row.onclick=()=>{
           for(const b of $('lecJobs').children)b.setAttribute('aria-pressed','false');
           row.setAttribute('aria-pressed','true');selected=entry.name;$('lecDown').disabled=false;
         };
         $('lecJobs').append(row)
       }
       status(d,result.length+' job(s) · Select a file to download its original bytes.');
     }else{
       if(result.report)summary(result.report);
       if(action==='upload')clear();
       status(d,(action==='upload'?'Uploaded and verified ':'Downloaded and verified twice ')+result.name+' · '+result.size.toLocaleString()+' bytes · SHA-256 '+result.hash);
     }
   });
   $('lecDown').disabled=!selected;
 }
 for(const [id,action] of [['lecList','list'],['lecDown','download'],['lecUp','upload']])$(id).onclick=()=>activity(action)
}
export function installPosts(getLayout,onProfile){
 installFiles();
 const d=modal('postEditor','Post processors',`
   <div class="post-row"><select id="postPick" aria-label="Profile to edit"></select><button id="postAdd">Duplicate</button><button id="postRemove">Remove</button></div>
   <div class="post-grid">
    <label>Profile name<input id="postName" maxlength="48"></label>
    <label>Output format<select id="postKind"></select></label>
    <label>Machine field<select id="fieldPreset"></select></label>
    <div class="post-grid"><label>W (mm)<input type="number" step="any" id="fieldWidth"></label><label>H (mm)<input type="number" step="any" id="fieldHeight"></label></div>
    <label>Filename prefix<input id="postStem" maxlength="48"></label>
    <label id="postPathLabel">Geometry<select id="postPath"><option value="outline">Artwork outlines</option><option value="planned">Workshop toolpaths</option></select></label>
    <label id="postExtLabel">File extension<select id="postExt"><option>nc</option><option>gcode</option><option>tap</option></select></label>
   </div>
   <p class="post-hint" id="postHelp"></p>
   <div class="post-row"><button id="postDefaults">Restore defaults</button><button class="primary" id="postSave">Save &amp; use</button></div>`);
 const output=modal('postReview','Post process',`
   <div class="post-summary"><strong id="outName"></strong><span id="outStem"></span></div>
   <p class="post-hint" id="outHelp"></p>
   <label id="arcChoice"><input type="checkbox" id="outArcs"> Fit G2/G3 arcs · experimental file only · 0.015 mm</label>
   <div class="post-row"><button id="outPreview">Inspect red dot…</button><button class="primary" id="outSave">Export…</button></div>`);
 let config,draft,ready=false,blocked=false,saving=false;
 const selected=c=>c.profiles.find(p=>p.id===c.active);
 const label=p=>p.name+'  ·  .'+p.extension;
 const description=p=>p.kind==='dat'?
  (p.planned?'Uses powered workshop paths with passes and fills. Configure operations and resolve Preview errors first.':'Uses centred outlines of included layers, including hidden ones. No workshop operations required.')+' Offline DAT only. Marking flags are off. Keep the file off physical controllers.':
  p.kind==='grbl'?'Uses the workshop planner. Review the experimental G-code before use. This only saves a local file.':'Saves the workshop geometry, placement and diagnostics as JSON.';
 function buttons(){
   $('machineEdit').disabled=$('machineChoice').disabled=$('postChoice').disabled=!config||blocked||saving;$('postSetup').disabled=blocked||saving;
   $('postOutput').disabled=!config||blocked||saving||!ready;$('lecFiles').disabled=blocked||saving;
 }
 function sync(){
   const p=selected(config);
   $('fieldSummary').textContent=p.name+' · '+p.field.width+' × '+p.field.height+' mm';
   $('machineChoice').replaceChildren(...config.profiles.map(v=>new Option(v.id==='grbl'&&v.name==='GRBL'?'Creality Falcon · GRBL':v.name,v.id,false,v.id===p.id)));
   $('machineField').textContent=p.field.width+' × '+p.field.height+' mm  ·  '+p.extension.toUpperCase();
   $('machineDat').hidden=p.kind!=='dat';$('falconTools').hidden=p.kind==='dat';
   $('machineGeometry').textContent=p.planned?'DAT · Workshop toolpaths':'DAT · Centred artwork outlines';
   onProfile(p);
   $('postChoice').replaceChildren(...config.profiles.map(v=>new Option(label(v),v.id,false,v.id===p.id)));
   $('postOutput').textContent='Post process .'+p.extension+'…';
   $('postOutput').title=description(p);buttons()
 }
 const lenses=[['100',61.5],['160',98.9],['254',157],['420',290.6]];
 const presets=[['Creality Falcon',400,415],...lenses.map(([f,w])=>['Miyachi 2D · f'+f,w,w])];
 $('fieldPreset').add(new Option('Custom field',''));
 presets.forEach(([name,w,h],i)=>$('fieldPreset').add(new Option(name+' · '+w+' × '+h,i)));
 function dimensions(){
   const {width,height}=selected(draft).field;
   const i=presets.findIndex(([,w,h])=>w===width&&h===height);
   $('fieldPreset').value=i<0?'':String(i);
   $('fieldWidth').value=width;$('fieldHeight').value=height;
 }
 $('fieldPreset').onchange=()=>{
   if(!$('fieldPreset').value)return $('fieldWidth').select();
   const [,width,height]=presets[$('fieldPreset').value];
   selected(draft).field={width,height};dimensions()
 };
 for(const key of ['Width','Height'])$('field'+key).oninput=()=>{
   selected(draft).field[key.toLowerCase()]=$('field'+key).valueAsNumber;
   $('fieldPreset').value=''
 };
 $('machineChoice').onchange=()=>{$('postChoice').value=$('machineChoice').value;$('postChoice').onchange()};
 $('machineFiles').onclick=()=>$('lecFiles').click();
 $('machinePens').onclick=()=>$('openMiyachi').click();
 $('machineEdit').onclick=$('configureField').onclick=()=>$('postSetup').click();
 function editor(){
   dimensions();
   const p=selected(draft);
   $('postPick').replaceChildren(...draft.profiles.map(v=>new Option(label(v),v.id,false,v.id===p.id)));
   $('postName').value=p.name;$('postKind').value=p.kind;$('postPath').value=p.planned?'planned':'outline';
   $('postExt').value=p.extension;$('postStem').value=p.stem;
   $('postExtLabel').hidden=p.kind!=='grbl';$('postPathLabel').hidden=p.kind!=='dat';
   $('postRemove').disabled=draft.profiles.length===1;
   $('postHelp').textContent=description(p);status(d)
 }
 for(const [k,v] of Object.entries(formats))$('postKind').add(new Option(v.label,k));
 for(const [id,key] of [['postName','name'],['postStem','stem'],['postPath','planned'],['postExt','extension']]){
   $(id).oninput=()=>{
     const p=selected(draft);p[key]=key==='planned'?$(id).value==='planned':$(id).value;
     $('postPick').selectedOptions[0].textContent=label(p);$('postHelp').textContent=description(p)
   }
 }
 $('postKind').onchange=()=>{
   const p=selected(draft);p.kind=$('postKind').value;p.field=defaultField(p.kind);p.extension=formats[p.kind].ext;p.planned=p.kind!=='dat';editor()
 };
 $('postPick').onchange=()=>{draft.active=$('postPick').value;editor()};
 $('postAdd').onclick=()=>{
   if(draft.profiles.length>=32)return status(d,'Maximum 32 profiles',true);
   const p={...structuredClone(selected(draft)),id:crypto.randomUUID(),name:(selected(draft).name.slice(0,39)+' copy')};
   draft.profiles.push(p);draft.active=p.id;editor();$('postName').select()
 };
 $('postRemove').onclick=()=>{if(draft.profiles.length>1){draft.profiles=draft.profiles.filter(p=>p.id!==draft.active);draft.active=draft.profiles[0].id;editor()}};
 $('postDefaults').onclick=()=>{draft=defaults();editor()};
 $('postSetup').onclick=()=>{draft=structuredClone(config||defaults());editor();d.showModal()};
 $('postSave').onclick=()=>run(d,async()=>{config=await invoke('save-posts',normalize(draft));sync();d.close()});
 $('postChoice').onchange=async()=>{
   saving=true;buttons();
   try{config=await invoke('save-posts',{...config,active:$('postChoice').value})}
   catch(e){$('artworkError').textContent=e.message}
   finally{saving=false;sync()}
 };
 $('postOutput').onclick=()=>{
   const p=selected(config);
   $('arcChoice').hidden=p.kind!=='grbl';$('outArcs').checked=false;
   $('outName').textContent=label(p);$('outStem').textContent=p.stem+(p.kind==='dat'?'-OFFLINE-TEST':'')+'.'+p.extension;
   $('outHelp').textContent=description(p);$('outPreview').hidden=p.kind!=='dat';
   $('outSave').textContent='Export '+(p.kind==='dat'?'test DAT':p.extension.toUpperCase())+'…';status(output);output.showModal()
   if(p.kind==='dat')invoke('optics-info').then(v=>{$('outHelp').textContent=description(p)+' '+v.label+' · Change in Setup → Lens tables.'}).catch(e=>status(output,e.message,true))
 };
 $('outPreview').onclick=()=>{output.close();$('openMiyachi').click()};
 $('outSave').onclick=()=>run(output,async()=>{
   status(output,'Building output…');
   const res=await invoke('post-process',{id:config.active,layout:getLayout(),arcs:$('outArcs').checked});
   status(output,res?'Saved '+res.name+' · '+res.size.toLocaleString()+' bytes'+arcSummary(res.arcReport):'Cancelled.')
 });
 invoke('get-posts').then(c=>{config=c;sync()}).catch(e=>{$('artworkError').textContent=e.message});
 return {refresh(imported,busy){ready=imported;blocked=busy;buttons()},planned:()=>config&&selected(config).kind==='dat'&&selected(config).planned};
}
