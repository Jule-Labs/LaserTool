const fs=require('node:fs/promises');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const os=require('node:os');
const path=require('node:path');
const execute=promisify(execFile);

// Inventory only: no serial handles, termios changes, DTR toggles or probes.
async function listPorts(platform=process.platform,readDir=fs.readdir,run=execute){
 let names=[];
 if(platform==='darwin')names=(await readDir('/dev')).filter(n=>/^cu\.[A-Za-z0-9_.-]+$/.test(n)).map(n=>'/dev/'+n);
 else if(platform==='linux')names=(await readDir('/dev')).filter(n=>/^tty(?:USB|ACM)\d+$/.test(n)).map(n=>'/dev/'+n);
 else if(platform==='win32'){
  const {stdout}=await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference = 'Stop'; [System.IO.Ports.SerialPort]::GetPortNames() | ConvertTo-Json -Compress"],{timeout:5000,maxBuffer:64*1024,windowsHide:true});
  const parsed=stdout.trim()?JSON.parse(stdout):[];
  names=(Array.isArray(parsed)?parsed:[parsed]).filter(n=>typeof n==='string'&&/^COM[1-9]\d*$/i.test(n));
 }else throw new Error('Port inventory is unavailable on this OS.');
 return [...new Set(names)].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).slice(0,128).map(name=>({path:name,identity:'Unverified device',canOpen:false}));
}
async function transportReport(binary,run=execute){
 if(!binary)return {available:false,error:'Transport implementation information unavailable.'};
 try{
  const {stdout}=await run(binary,['--transport-info'],{timeout:3000,maxBuffer:32*1024,windowsHide:true});
  const value=JSON.parse(stdout);
  if(value.physicalEnabled!==false||value.nativeRuntimeQualified!==false||typeof value.nativeAPI!=='string'||typeof value.nativeImplementation!=='string'||value.baud!==115200||value.dataBits!==8||value.stopBits!==1||value.parity!=='none')throw new Error('Invalid transport implementation response');
  return {...value,available:true};
 }catch(e){return {available:false,error:e.message.slice(0,500)};}
}
async function connectionReport(lab,{binary,run}={}){
 const report={format:'LaserTool-connection-report',version:1,createdAt:new Date().toISOString(),host:{platform:process.platform,arch:process.arch,osRelease:os.release()},hardwareEnabled:false,ports:[],inventoryStatus:'available',inventoryError:null,simulator:{available:false},physicalQualification:{status:'not performed',remaining:['USB/serial adapter behavior on Mac and Windows','Manual head movement and machine/work coordinate reference','Actual travel and unpowered framing','Falcon air-assist command mapping and off behavior','Supervised pause, abort and disconnect response','Material settings and measured kerf/fit']}};
 report.hostLifecycle=lab.hostSnapshot?.()||null;
 report.transport=await transportReport(binary,run);
 try{report.ports=await listPorts();}catch(e){report.inventoryStatus='unavailable';report.inventoryError=e.message;}
 const root=process.env.LASERTOOL_VIRTUALCNC_ROOT||path.join(os.homedir(),'Projects/Jule Labs/VirtualCNC');
 const supported=['darwin','linux'].includes(process.platform);
 report.virtualCNC={supported,installed:false};
 if(supported){try{await fs.access(path.join(root,'build/bin/vcnc-sim'),fs.constants.X_OK);await fs.access(path.join(root,'profiles/falcon2/machine.conf'));report.virtualCNC.installed=true;}catch{}}
 try{
  const s=await lab.request('snapshot');
  report.simulator={available:true,transport:s.transport||'In-memory lab',state:s.state,reason:s.reason,identity:s.identity||[],settings:s.settings||[],checks:s.profileChecks||[],hardwareEnabled:false,referenceVerified:false};
 }catch(e){report.simulator={available:false,error:e.message};}
 return report;
}
module.exports={listPorts,connectionReport,transportReport};
