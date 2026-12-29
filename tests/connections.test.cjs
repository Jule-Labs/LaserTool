const test=require('node:test');const assert=require('node:assert/strict');
const {listPorts,connectionReport,transportReport}=require('../desktop/connections.cjs');
test('inventory lists names only and never treats physical ports as openable',async()=>{
 const mac=await listPorts('darwin',async p=>{assert.equal(p,'/dev');return ['cu.usbmodem123','tty.usbmodem123','ttys001','cu.Bluetooth-Incoming-Port','null','cu.bad/name'];});
 assert.deepEqual(mac.map(p=>p.path),['/dev/cu.Bluetooth-Incoming-Port','/dev/cu.usbmodem123']);assert.ok(mac.every(p=>p.canOpen===false));
 const linux=await listPorts('linux',async()=>['ttyUSB0','ttyACM2','tty0','pts','ttyUSBfake']);assert.deepEqual(linux.map(p=>p.path),['/dev/ttyACM2','/dev/ttyUSB0']);
 const win=await listPorts('win32',async()=>{throw Error('unexpected filesystem scan');},async(cmd,args,opts)=>{assert.equal(cmd,'powershell.exe');assert.ok(args.includes("$ErrorActionPreference = 'Stop'; [System.IO.Ports.SerialPort]::GetPortNames() | ConvertTo-Json -Compress"));assert.equal(opts.timeout,5000);return {stdout:'["COM10","COM2","COM2","bad","COM0"]'};});
 assert.deepEqual(win.map(p=>p.path),['COM2','COM10']);
 assert.deepEqual(await listPorts('win32',null,async()=>({stdout:''})),[]);
 await assert.rejects(listPorts('win32',null,async()=>({stdout:'broken JSON'})));
});
test('transport report asks only for implementation metadata and never accepts it as qualification',async()=>{
 const value={physicalEnabled:false,nativeRuntimeQualified:false,nativeAPI:'Win32 communications API',nativeImplementation:'present, gated; physical runtime unqualified',baud:115200,dataBits:8,parity:'none',stopBits:1};
 const report=await transportReport('/trusted/backend',async(file,args,options)=>{assert.equal(file,'/trusted/backend');assert.deepEqual(args,['--transport-info']);assert.equal(options.windowsHide,true);assert.equal(options.timeout,3000);return {stdout:JSON.stringify(value)};});
 assert.equal(report.available,true);assert.equal(report.physicalEnabled,false);assert.equal(report.nativeRuntimeQualified,false);
 for(const bad of [{...value,physicalEnabled:true},{...value,nativeRuntimeQualified:true},{...value,baud:9600}])assert.equal((await transportReport('backend',async()=>({stdout:JSON.stringify(bad)}))).available,false);
 assert.equal((await transportReport('backend',async()=>{throw Error('backend missing');})).available,false);
 assert.equal((await transportReport('backend',async()=>({stdout:'not JSON'}))).available,false);
});
test('report only requests a passive snapshot; failure is distinct from no device',async()=>{
 const calls=[];const report=await connectionReport({request:async action=>{calls.push(action);throw Error('offline');}},{run:async()=>{throw Error('mock')}});
 assert.deepEqual(calls,['snapshot']);assert.equal(report.hardwareEnabled,false);assert.equal(report.simulator.available,false);assert.equal(report.simulator.error,'offline');assert.equal(report.physicalQualification.status,'not performed');
});
test('Mac comparison separates USB enumeration, serial ports and visible handles',async()=>{
 const {macInventory}=require('../desktop/connections.cjs');
 const {comparison}=await import('../desktop/ui/usb-inventory.mjs');
 const ports=[{path:'/dev/cu.usbmodem0001'}];
 const run=async(cmd,args)=>{
   if(cmd.endsWith('ioreg')){
     assert.deepEqual(args,['-p','IOUSB','-w','0']);
     return {stdout:'+-o private@01010000  <class IOUSBHostDevice, id 1>'};
   }
   assert.equal(cmd,'/usr/sbin/lsof');
   return {stdout:'p327\nn/dev/tty.usbmodem0001\nn/private\n'};
 };
 const appleUSB=await macInventory(ports,run);
 assert.deepEqual(appleUSB,{locations:['01010000'],held:[ports[0].path]});
 const a={ports:[],appleUSB:{locations:[],held:[]},inventoryStatus:'available'};
 assert.match(comparison(a,a),/No new USB/);
 assert.match(comparison(a,{...a,appleUSB}),/No new serial/);
 assert.match(comparison(a,{...a,ports,appleUSB}),/Open handles/);
 const missing=await macInventory([],async()=>{throw Error('no access')});
 assert.match(comparison(a,{...a,appleUSB:missing}),/cannot be determined/);
});
