import {installMachineSetup} from './machine-setup.mjs';
const $=id=>document.getElementById(id);
import {comparison} from './usb-inventory.mjs';
let baseline,current;
$('pinPorts').onclick=()=>{
 if(!current||busy)return;
 baseline=current;
 $('portChanges').textContent='Pinned '+current.createdAt+' · Refresh to compare.';
};
let busy=false;
async function report(exportFile=false){
 if(busy)return;busy=true;$('refreshConnections').disabled=$('exportConnections').disabled=true;$('connectionError').textContent='';
 try{
  const value=await window.laserTool.study(exportFile?'export-connection-report':'connection-report');
  if(!value)return;
  if(exportFile){$('connectionSummary').textContent=`Saved ${value.name}`;return;}
  $('connectionSummary').textContent=`${value.host.platform} / ${value.host.arch} · ${value.ports.length} listed port(s) · inventory only`;
  current=value;
  $('usbComparison').hidden=!value.appleUSB;
  if(value.appleUSB){
    $('pinPorts').disabled=value.inventoryStatus!=='available';
    $('portChanges').textContent=baseline?comparison(baseline,value):'Pin a baseline to begin.';
  }
  $('connectionPorts').replaceChildren(...value.ports.map(p=>{const li=document.createElement('li');li.textContent=`${p.path} · ${p.identity} · ${value.appleUSB?.held?.includes(p.path)?'open handle observed':'inventory only'}`;return li;}));
  $('connectionInventory').textContent=value.inventoryStatus==='unavailable'?`Inventory unavailable: ${value.inventoryError}`:value.ports.length?'Names only; no device was opened or queried.':'No supported serial port names found. No device was opened or queried.';
  $('connectionVirtualCNC').textContent=!value.virtualCNC.supported?'External VirtualCNC is unavailable on this OS; use the in-memory lab.':value.virtualCNC.installed?'Local VirtualCNC is installed. Start it from Run lab.':'Local VirtualCNC build was not found. The in-memory lab remains available.';
  const s=value.simulator;
  $('connectionState').textContent=s.available?`${s.transport}: ${s.state}`:`Simulator unavailable: ${s.error}`;
  const t=value.transport;
  $('connectionTransport').textContent=t?.available?`Native transport foundation: ${t.nativeAPI}. Physical runtime qualification is pending; device opening remains disabled.`:t?.error?`Native transport information unavailable: ${t.error}. Physical device opening remains disabled.`:'Native transport qualification is pending. Physical device opening remains disabled.';
  $('connectionChecks').replaceChildren(...(s.checks||[]).map(c=>{const li=document.createElement('li');li.textContent=`${c.key} ${c.label}: ${c.status} · expected ${c.expected} · observed ${c.observed||'not received'}${c.required?' · required for simulator handshake':''}`;return li;}));
  $('connectionObserved').textContent=[...(s.identity||[]),...(s.settings||[])].join('\n')||'No external simulator identity/settings captured.';
 }catch(e){$('connectionError').textContent=e.message;}
 finally{busy=false;$('refreshConnections').disabled=$('exportConnections').disabled=false;}
}
$('refreshConnections').onclick=()=>report();$('exportConnections').onclick=()=>report(true);

installMachineSetup();
