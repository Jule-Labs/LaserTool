import {ribbonClick} from './workspace-test-ui.mjs';
import {_electron as electron} from 'playwright';
import {mkdtempSync,readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import net from 'node:net';
import {once} from 'node:events';
import assert from 'node:assert/strict';
const dir=mkdtempSync(path.resolve('build/controller-'));
const seen=[];
const server=net.createServer(socket=>{
 socket.on('data',data=>{
   const cmd=data.toString().trim();seen.push(cmd);
   const answer={43:'fpga,os,2.2.40',203:'0,Circle.dat',209:'1',214:'1',5:'HostLANStream',2:'0',4:'4',218:'0,1,Circle.dat',210:'0,',211:'0,1','105,0':'0,0','103,0':'-25,25,25,-25','104,0':'0,0',3:'0'}[cmd]??(/^116,0,0,[0-7]$/.test(cmd)?'0,'+Array(23).fill('1').join(','):'8');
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
 assert.deepEqual(seen,['43','203']);
 await p.click('#inspectActive');await p.waitForSelector('#jobDetails');
 assert.match(await p.innerText('#jobDetails'),/Inspection complete/);
 await p.fill('#jobNotes','Reference circle');await p.click('#saveJobReport');
 await p.waitForFunction(()=>document.querySelector('#jobSaved').textContent.startsWith('Saved'));
 const r=JSON.parse(readFileSync(file));
 assert.equal(r.notes,'Reference circle');assert.equal(r.control,'released');assert.deepEqual(r.objects[0].size,[50,50]);
 assert.equal(seen.at(-1),'3');assert.equal(r.objects[0].profiles.length,8);
 await p.screenshot({path:'build/inspection.png'});
 console.log('Controller UI, cancellation, report and release passed');
}finally{server.close();if(app)await app.evaluate(({app})=>app.exit(0)).catch(()=>{})}
