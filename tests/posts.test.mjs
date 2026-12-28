import test from 'node:test';
import assert from 'node:assert/strict';
import {defaults,normalize} from '../desktop/ui/post-model.mjs';
import {endpoint,jobName,parseList} from '../desktop/lec-transfer.mjs';
import {controllerFiles} from '../desktop/lec-files.cjs';
test('independent default profiles, formats and invalid inputs',()=>{
 assert.deepEqual(normalize(defaults()),defaults());
 for(const key of ['extension','kind','stem','id','name']){
 const c=defaults();c.profiles[0][key]='';assert.throws(()=>normalize(c))}
 const c=defaults();c.profiles[0].name='grbl';assert.throws(()=>normalize(c));
});
test('controller targets cannot contain commands, outside addresses or paths',()=>{
 const o={host:'192.168.22.9',user:'user',password:'',folder:'flash'};
 assert.equal(endpoint(o),'/Disk/LEC/Jobs');assert.equal(endpoint({...o,folder:'usb'}),'/USBFlash/LEC/Jobs');
 for(const patch of [{host:'google.com'},{host:'10.0.0.256'},{host:'8.8.8.8'},{folder:'../'},{user:'foo\r\nSTOP'},{password:'\n'}])assert.throws(()=>endpoint({...o,...patch}));
 for(const name of ['../foo.dat','/test.dat','x\r\n.dat','abc.txt','CON.dat','a\\x.dat'])assert.throws(()=>jobName(name))
});
test('bounded CE and Unix file lists',()=>{
 const files=parseList('01-01-26 00:00 17 sample job.DAT\r\n01-01-26 00:00 <DIR> A.dat\r\n-rw-r--r-- 1 a b 8 Sep 5 10:11 B.dat\n');
 assert.deepEqual(files.map(f=>[f.name,f.size]),[['sample job.DAT',17],['B.dat',8]]);
 assert.throws(()=>parseList('partial response'));
});
test('cancelled upload needs no network and defaults to Cancel',async()=>{
 const dialog={showOpenDialog:async()=>({filePaths:['test.dat']}),showMessageBox:async(_,x)=>{assert.equal(x.defaultId,0);return {response:0}}};
 assert.equal(await controllerFiles({dialog,action:'lec-upload',readBounded:async()=>Buffer.from('test'),payload:{host:'127.0.0.1',folder:'usb',user:'test',password:''}}),null);
});
import {inspectDAT} from '../desktop/dat-report.mjs';
import {readFileSync} from 'node:fs';
test('reference report does not modify the source and still works with an unknown header',()=>{
 const sample=readFileSync('tests/fixtures/miyachi-offline.dat');
 const before=Buffer.from(sample);
 const r=inspectDAT(sample,'sample.dat');
 assert.ok(r.outlineImport.supported);assert.equal(r.records.length,2);
 assert.equal(r.records[1].properties.find(p=>p.vectors).vectors.triples,268);
 assert.deepEqual(sample,before);
 const other=inspectDAT(Buffer.from('other'),'sample.dat');
 assert.equal(other.outlineImport.supported,false);assert.equal(other.sha256.length,64);
});
test('circle reference has a raw radius and scale hypothesis independent of the outline importer',()=>{
 const sample=readFileSync('tests/fixtures/miyachi-offline.dat');
 const prop=inspectDAT(sample,'test.dat').records[1].properties.find(p=>p.vectors);
 for(let i=0;i<prop.vectors.triples;i++){
   const angle=i*Math.PI/2;
   sample.writeFloatLE(1000+5000*Math.cos(angle),prop.offset+i*12+4);
   sample.writeFloatLE(-3000+5000*Math.sin(angle),prop.offset+i*12+8)
 }
 const v=inspectDAT(sample,'circle.dat').records[1].properties.find(p=>p.vectors).vectors;
 assert.deepEqual(v.rawRadiusRange,[5000,5000]);assert.deepEqual(v.widthHeightMMIfMicrometres,[10,10]);
});
test('legacy posts gain nominal fields and reject invalid dimensions',()=>{
 const c=defaults();
 for(const post of c.profiles)delete post.field;
 assert.deepEqual(normalize(c),defaults());
 for(const width of [NaN,0,-1,401,'20']){
   c.profiles[0].field={width,height:50};
   assert.throws(()=>normalize(c),/field/);
 }
});
import {accounts} from '../desktop/lec-account.cjs';
test('match a saved FTP login only for the inventoried controller and OS',async()=>{
 let data={};
 const store={read:async()=>structuredClone(data),write:async(_,x)=>{data=x}};
 const vault={isEncryptionAvailable:()=>true,encryptString:x=>Buffer.from(x),decryptString:x=>x.toString()};
 const a=accounts(store,vault,'darwin'),host='192.168.10.11';
 const saved={host,saved:true};
 assert.equal(await a.checked(host,'2.1'),false);
 await a.save({host,user:'test',password:'example'});
 assert.equal(await a.checked(host,'2.1'),true);
 assert.equal((await a.resolve(saved)).user,'test');
 await assert.rejects(a.resolve({...saved,host:'192.168.10.12'}));
 assert.equal(await a.checked(host,'2.2'),false);
 await assert.rejects(a.resolve(saved));
 a.reset();await assert.rejects(a.resolve(saved));
 await a.checked(host,'2.1');await a.forget(host);
 assert.equal(await a.checked(host,'2.1'),false);
 await assert.rejects(a.resolve(saved));
});
