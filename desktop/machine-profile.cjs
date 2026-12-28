const reported=require('./falcon-reported.json');
const text=(v,n)=>typeof v==='string'&&v.length<=n&&!/[\u0000-\u0008\u000b-\u001f]/.test(v);
function validateProfile(value){
 if(!value||value.version!==1||!text(value.name,80)||!value.name.trim()||!text(value.notes,4000)||!text(value.preferredPort,200)||value.preferredPort&&!/^(\/dev\/cu\.[A-Za-z0-9_.-]+|\/dev\/tty(?:USB|ACM)\d+|COM[1-9]\d*)$/i.test(value.preferredPort))throw new Error('Enter a machine name and a supported port name (or leave the port blank).');
 let observation=null;
 if(value.lastSimulatorObservation!==null){const o=value.lastSimulatorObservation;if(!o||o.transport!=='VirtualCNC PTY'||!Number.isFinite(Date.parse(o.capturedAt))||!['identity','settings'].every(key=>Array.isArray(o[key])&&o[key].length<=(key==='identity'?20:100)&&o[key].every(s=>text(s,1024))))throw new Error('Invalid simulator observation.');observation={transport:o.transport,capturedAt:o.capturedAt,identity:[...o.identity],settings:[...o.settings]};}
 return {version:1,name:value.name.trim(),notes:value.notes,preferredPort:value.preferredPort,lastSimulatorObservation:observation};
}
const defaults=()=>({version:1,name:'Creality Falcon 2 40W',notes:'',preferredPort:'',lastSimulatorObservation:null});
function profileView(value){return {...validateProfile(value),reported:structuredClone(reported),hardwareEnabled:false,qualification:'Physical qualification not performed',declared:{model:'Falcon 2 40W',studyTravel:[400,415],units:'mm',powerScale:[0,1000],laserMode:true,baud:115200,dataBits:8,stopBits:1,parity:'none',resetLines:'Not qualified; no physical open permitted',air:'M8/M9 simulator convention; physical mapping unqualified',interlock:'No external interlock monitoring',reference:'Unverified after hand movement',finish:'Stay at final position'},transport:{physical:{canOpen:false,reason:'Hardware gate closed'},privatePTY:{platforms:['darwin','linux'],exclusive:true,ownership:'Cooperating process lock plus OS exclusive-mode request',kernelExclusiveOpenQualified:false},windowsVirtualCOM:{canOpen:false,reason:'Native Windows serial/virtual-COM qualification pending'}}};}
module.exports={validateProfile,defaults,profileView};
