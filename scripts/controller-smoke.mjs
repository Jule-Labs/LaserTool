import {ribbonClick} from './workspace-test-ui.mjs';
import {_electron as electron} from 'playwright';
import {encodeDAT} from '../desktop/miyachi.mjs';
import {newProject} from '../desktop/ui/project.mjs';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import net from 'node:net';
import {once} from 'node:events';
import assert from 'node:assert/strict';
const dir=mkdtempSync(path.resolve('build/controller-'));
const seen=[];
let validating=false,loaded=false;
const probe='LT2D16B2.dat';
const server=net.createServer(socket=>{
 socket.on('data',data=>{
   const cmd=data.toString().trim();seen.push(cmd);
   if(validating){
     if(cmd==='206,'+probe)loaded=true;
     const reply={43:'fpga,os,2.2.30.4',204:'0,'+probe,49:'0,laser100.xml',50:'0,table.ctb',10:'590',38:'0,',44:'0,',
       209:'1',214:'1',5:'HostLANStream',2:'0',4:'4',218:loaded?'0,1,'+probe:'109',['206,'+probe]:'0',
       210:'0,',211:'0,1','120,0':'0,0','105,0':'0,4','103,0':'-10000,10000,10000,-10000','104,0':'0,0',3:'0'}[cmd]??
       (/^116,0,0,[0-7]$/.test(cmd)?'0,150,500'+',0'.repeat(21):'8');
     socket.write(reply+'\n');return;
   }
   const answer={43:'fpga,os,2.2.40',203:'0,Circle.dat',49:'0,laser100.xml',50:'0,table.ctb',10:'590',38:'0,table.ctb,Wide lens',44:'0,laser100.xml,Test driver',209:'1',214:'1',5:'HostLANStream',2:'0',4:'4',218:'0,1,Circle.dat',210:'0,',211:'0,1','120,0':'0,1','118,0':'0,7','105,0':'0,0','103,0':'-25,25,25,-25','104,0':'0,0',3:'0'}[cmd]??(/^116,0,0,[0-7]$/.test(cmd)?'0,'+Array(23).fill('1').join(','):'8');
   socket.write(answer+'\n');
 });
});
server.listen(12500,'127.0.0.1');await once(server,'listening');
let app;
try{
 const executablePath=process.env.LASERTOOL_EXECUTABLE;
 app=await electron.launch({...executablePath?{executablePath,args:[]}:{args:['.']},env:{...process.env,LASERTOOL_USER_DATA:dir,LASERTOOL_TEST_HIDDEN:'1'}});
 const p=await app.firstWindow();p.setDefaultTimeout(7500);
 const file=path.join(dir,randomUUID()+'.json');
 await app.evaluate(({dialog},file)=>{
   let confirm=false;
   dialog.showMessageBox=async()=>{const response=confirm?1:0;confirm=true;return {response}};
   dialog.showSaveDialog=async()=>({canceled:false,filePath:file});
 },file);
 await ribbonClick(p,'#lecFiles');await p.fill('#lecHost','127.0.0.1');
 await p.click('#lecInventory');await p.waitForSelector('#inspectActive');
 assert.equal(await p.inputValue('#inspectChoice'),'Circle.dat');
 await p.click('#inspectActive');await p.waitForFunction(()=>document.querySelector('#lecBrowser .post-status').textContent==='Cancelled.');
 assert.deepEqual(seen,['43','203','49','50','10','38','44']);
 assert.match(await p.innerText('#lecVersion'),/✓ Wide lens/);
 assert.match(await p.innerText('#lecVersion'),/laser100.xml.*table.ctb.*590/);
 await p.click('#lecEvidence summary');
 assert.match(await p.innerText('#lecRows'),/590/);
 assert.match(await p.innerText('#lecDifferences'),/Check scale/);
 await p.click('#lecEvidence summary');
 await p.click('#lecDriver summary');
 const fileXML=async(name,xml,encoding='utf8')=>p.setInputFiles('#lecDriverFile',{name,mimeType:'application/xml',buffer:Buffer.from(xml,encoding)});
 const sample='<Data type="LaserConfigData"><LsrPowerMap>2</LsrPowerMap><LsrTiming>25</LsrTiming></Data>';
 await fileXML('laser100.xml',sample,'utf16le');
 await p.waitForFunction(()=>document.querySelector('#lecDriverInfo').textContent.includes('Filename matches'));
 assert.match(await p.innerText('#lecDriverInfo'),/LsrPowerMap 2.*LsrTiming 25/);
 await fileXML('other.xml','<?xml version="1.0" encoding="utf-16"?>'+sample.replace('</Data>','<InitStrings><InitString>&#x0;</InitString></InitStrings></Data>'));
 await p.waitForFunction(()=>document.querySelector('#lecDriverInfo').textContent.includes('differs'));
 await fileXML('bad-timing.xml',sample.replace('25','2&#x0;5'));
 await p.waitForFunction(()=>document.querySelector('#lecBrowser .post-status').textContent.includes('duplicate'));
 assert.equal(await p.innerText('#lecDriverInfo'),'');
 await fileXML('bad.xml',sample.replace('</Data>','<LsrTiming>50</LsrTiming></Data>'));
 await p.waitForFunction(()=>document.querySelector('#lecBrowser .post-status').textContent.includes('duplicate'));
 assert.equal(await p.innerText('#lecDriverInfo'),'');
 await p.click('#lecDriver summary');
 await p.click('#inspectActive');await p.waitForSelector('#jobDetails');
 assert.match(await p.innerText('#jobDetails'),/Inspection complete/);
 assert.match(await p.innerText('#jobDetails'),/Repeat × 7/);
 await p.fill('#jobNotes','Reference circle');await p.click('#saveJobReport');
 await p.waitForFunction(()=>document.querySelector('#jobSaved').textContent.startsWith('Saved'));
 const r=JSON.parse(readFileSync(file));
 const {catalogs,...active}=r.inventoryConfiguration;
 assert.equal(catalogs.lasers[0].matchesActive,true);
 assert.deepEqual(active,{laser:'laser100.xml',lens:'table.ctb',kFactor:590});
 assert.equal(r.objects[0].strategy.passes,7);
 assert.equal(r.notes,'Reference circle');assert.equal(r.control,'released');assert.deepEqual(r.objects[0].size,[50,50]);
 assert.equal(seen.at(-1),'3');assert.equal(r.objects[0].profiles.length,8);
 const dat=path.join(dir,'reference.dat');
 const doc={paths:[{layer:'Outline',closed:false,points:[{x:0,y:0},{x:1,y:2}]}]};
 writeFileSync(dat,encodeDAT(doc,newProject(doc,{groups:[{dx:0,dy:0,items:[{index:0,dx:0,dy:0}]}]})));
 await app.evaluate(({dialog},paths)=>{
   dialog.showOpenDialog=async()=>({canceled:false,filePaths:[paths.shift()]});
 },[file,dat]);
 const count=seen.length;
 await p.click('#lecReferenceRows >> xpath=../summary');
 await p.click('#lecReference');
 await p.waitForFunction(()=>document.querySelector('#lecReferenceRows').textContent.includes('Outline present'));
 assert.match(await p.innerText('#lecReferenceRows'),/Width  50 → 1000/);
 assert.equal(seen.length,count);
 await p.screenshot({path:'build/inspection.png'});
 const local=path.join(dir,probe),sim=path.join(dir,'sim.json'),live=path.join(dir,'live.json');
 await app.evaluate(({dialog},[local,sim,live])=>{
   const saves=[local,sim,live];
   dialog.showOpenDialog=async()=>({canceled:false,filePaths:[local]});
   dialog.showSaveDialog=async()=>({canceled:false,filePath:saves.shift()});
   let attempts=0;
   dialog.showMessageBox=async()=>({response:attempts++});
 },[local,sim,live]);
 await p.click('#lecValidation summary');
 await p.click('#lecCreateProbe');
 await p.click('#lecRehearse');
 await p.waitForFunction(()=>document.querySelector('#jobDetails').textContent.includes('SIMULATION · readback matched'));
 await p.click('#saveJobReport');
 await p.waitForFunction(()=>document.querySelector('#jobSaved').textContent.includes('sim.json'));
 assert.ok(JSON.parse(readFileSync(sim)).validation.simulated);
 assert.equal(seen.length,count);
 validating=true;
 await p.selectOption('#lecFolder','usb');
 await p.click('#lecInventory');
 await p.waitForSelector('#lecValidate');
 const before=seen.length;
 await p.click('#lecValidate');
 await p.waitForFunction(()=>document.querySelector('#lecBrowser .post-status').textContent==='Cancelled.');
 assert.equal(seen.length,before);
 await p.click('#lecValidate');
 await p.waitForFunction(()=>document.querySelector('#jobDetails').textContent.includes('Controller · readback matched'));
 await p.click('#saveJobReport');
 await p.waitForFunction(()=>document.querySelector('#jobSaved').textContent.includes('live.json'));
 const checked=JSON.parse(readFileSync(live));
 assert.equal(checked.validation.simulated,false);
 assert.equal(checked.validation.remoteBytesVerified,false);
 assert.equal(checked.control,'released');
 assert.equal(seen.filter(x=>x==='206,'+probe).length,1);
 assert.equal(await p.isVisible('#lecValidate'),false);
 console.log('Controller UI, cancellation, report and release passed');
}finally{server.close();if(app)await app.evaluate(({app})=>app.exit(0)).catch(()=>{})}
