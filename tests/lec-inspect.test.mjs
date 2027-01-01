import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {once} from 'node:events';
import {backupUSB,inspectJob,inventory,firstVisit} from '../desktop/lec-inspect.mjs';
import {validateProbe,rehearseProbe} from '../desktop/lec-inspect.mjs';
import {makeProbe,probeName} from '../desktop/lec-validation.mjs';
const request={host:'127.0.0.1',folder:'flash',name:'Circle.dat',versions:['fpga','os','2.2.30.4']};
async function fixture(patches={},options={}){
  const seen=[];
  const replies={43:'fpga,os,2.2.30.4',203:'0,Circle.dat,Unrelated.dat',204:'0,Circle.dat',209:'1',214:'JobIdle',5:'HostLANStream',2:'0',4:'4',3:'0',
    218:'0,1,Circle.dat',210:'0,',211:'0,1','120,0':'0,0','105,0':'0,0','103,0':'-200,200,200,-200','104,0':'0,0',...patches};
  const server=net.createServer(s=>{
    s.on('data',data=>{
      const cmd=data.toString().trim();seen.push(cmd);
      const value=replies[cmd]??(/^116,0,0,[0-7]$/.test(cmd)?'0,'+Array(23).fill('1').join(','):'8');
      if(value==='drop')return s.end();
      s.write((Array.isArray(value)?value.shift():value)+'\r\n');
    });
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const port=server.address().port;
    if(options.visit){
      const snapshots=[];
      const report=await firstVisit({host:request.host,save:async r=>snapshots.push(structuredClone(r))},port);
      return {seen,snapshots,report};
    }
    if(options.probe)return {seen,report:await validateProbe({...request,folder:options.folder,name:probeName},makeProbe(),port)};
    if(options.inventory){const result=await inventory(request,port);options.trace?.push(...seen);return result}
    if(options.backup)return {seen,report:await backupUSB({...request,versions:['fpga','os','2.2.30.4']},'LT8F42D1.dat',port)};
    const report=await inspectJob({...request,...options},port);
    assert.ok(seen.every(c=>/^(43|203|204|209|214|5|2|4|3|218|210|211|120,0|118,0|105,0|103,0|104,0|116,0,0,[0-7]|116,0,1,0|205,Circle\.dat)$/.test(c)));
    return {seen,report};
  }finally{server.close()}
}
test('active circle and all eight raw outline profiles, no unrelated names or addresses',async()=>{
  const {seen,report}=await fixture();
  assert.ok(report.complete);
  assert.deepEqual(report.objects[0].size,[400,400]);
  assert.equal(report.objects[0].profiles.length,8);
  assert.equal(report.objects[0].profiles[7].values.laserPower,1);
  assert.equal(seen.at(-1),'3');
  assert.doesNotMatch(JSON.stringify(report),/127\.0|Unrelated|password/);
  assert.deepEqual((await fixture({},{inventory:true})).names,['Circle.dat','Unrelated.dat']);
});
test('refuse busy, unknown, changed or conflicting state before control',async()=>{
  for(const p of [{209:'Busy'},{214:'2'},{214:'0'},{5:'HostLan'},{43:'fpga,os,other'},{203:'0,other.dat'}]){
    const {seen,report}=await fixture(p);
    assert.ok(report.error);assert.ok(!seen.includes('2'));
  }
});
test('denial, missing job, changed job, failed release and disconnect produce partial reports',async()=>{
  for(const p of [{2:'55'},{4:'5'},{218:'109'},{218:'0,0,other.dat'},{211:'drop'},{211:'8'},{3:'8'},{214:['1','Busy']}]){
    const {seen,report}=await fixture(p);
    assert.ok(!report.complete);assert.ok(!seen.includes('205,Circle.dat'));
    if(p[2])assert.ok(!seen.includes('3'));
    else if(p[211]==='drop'||p[3])assert.equal(report.control,'unconfirmed');
    else assert.equal(seen.at(-1),'3');
  }
});
test('load only original from flash with explicit opt-in and no active job',async()=>{
  const {seen,report}=await fixture({218:['109','0,0,Circle.dat','0,0,Circle.dat'],'205,Circle.dat':'0'},{allowLoad:true});
  assert.equal(report.complete,true);assert.equal(seen.filter(c=>c.startsWith('205')).length,1);
  assert.ok(!(await fixture({218:'0,0,other.dat'},{allowLoad:true})).seen.includes('205,Circle.dat'));
  await assert.rejects(inspectJob({...request,allowLoad:true,folder:'usb'}));
  await assert.rejects(inspectJob({...request,name:'a\n2.dat'}));
});
test('retain raw unknown profiles and geometry without fabricating units',async()=>{
  const {report}=await fixture({'103,0':'211','116,0,0,0':'0,1,2','116,0,0,1':'118'});
  assert.equal(report.complete,false);assert.equal(report.objects[0].rect,null);
  assert.equal(report.objects[0].profiles[0].values,null);
  assert.equal(report.control,'released');
});
const backup=(patch={})=>fixture({43:'fpga,os,2.2.30.4',204:['0,','0,lt8f42d1.DAT'],'220,LT8F42D1.dat':'0',...patch},{backup:true});
test('USB save scopes command 220 to active job, checks directory and releases',async()=>{
  const {seen,report}=await backup();
  assert.equal(report.backup.state,'listed');
  assert.equal(report.control,'released');
  assert.deepEqual(seen,['43','203','209','214','5','2','4','209','214','218','204','209','214','218','220,LT8F42D1.dat','204','3']);
  assert.throws(()=>backupUSB({...request,versions:['fpga','os','2.1']},'LT8F42D1.dat'),/version/);
  assert.throws(()=>backupUSB(request,'../x.dat'),/filename/);
  assert.throws(()=>backupUSB({...request,allowLoad:true},'LT8F42D1.dat'),/active/);
});
test('no USB write for collisions, missing drive, inactive, changed or busy jobs',async()=>{
  for(const p of [{204:'0,lt8f42d1.DAT'},{204:'NoDrive'},{204:'0'},{218:'109'},
    {218:['0,1,Circle.dat','0,2,Circle.dat']},{209:['1','1','Busy']}]){
    const {seen,report}=await backup(p);
    assert.ok(report.error);
    assert.equal(report.backup.state,'not sent');
    assert.ok(!seen.some(c=>/^(205|220)/.test(c)));
    assert.equal(seen.at(-1),'3');
  }
});
test('lost reply, absent output and release errors never retry a USB save',async()=>{
  for(const [patch,state] of [[{'220,LT8F42D1.dat':'drop'},'unknown'],[{204:'0,'},'acknowledged'],[{3:'1'},'listed']]){
    const {seen,report}=await backup(patch);
    assert.ok(report.error);
    assert.equal(report.backup.state,state);
    assert.equal(seen.filter(c=>c.startsWith('220')).length,1);
    if(state!=='acknowledged')assert.equal(report.control,'unconfirmed');
  }
});

test('inventory reads active file names and KFactor, without inferring power or timing', async()=>{
 const result=await fixture({43:'fpga,os,2.2.22.9',49:'0,driver.xml',50:'0,table.ctb',10:'590'},{inventory:true});
 assert.deepEqual(result.configuration,{laser:'driver.xml',lens:'table.ctb',kFactor:590});
 const malformed=await fixture({43:'fpga,os,unknown',49:'108',50:'0,bad,extra',10:'0,590'},{inventory:true});
 assert.deepEqual(malformed.configuration,{laser:null,lens:null,kFactor:null});
 const partial=await fixture({43:'fpga,os,unknown',49:'0,driver.xml',50:'drop'},{inventory:true});
 assert.deepEqual(partial.configuration,{laser:'driver.xml',lens:null,kFactor:null,incomplete:true});
 assert.deepEqual(partial.names,result.names);
});

const versionFixture=(version,extra={})=>fixture({43:'fpga,os,'+version,...extra},{versions:['fpga','os',version]});
test('application version controls profile addressing and units',async()=>{
 for(const version of ['6.0.1.37','7.0.1.36']){
   const {seen,report}=await versionFixture(version,{'116,0,1,0':'0,'+Array(23).fill('9').join(',')});
   assert.deepEqual(seen.filter(x=>x.startsWith('116,')),['116,0,0,0','116,0,1,0']);
   assert.equal(report.coordinateUnit,'µm');
   assert.ok(!seen.includes('120,0')&&!seen.includes('118,0'));
   assert.deepEqual(report.objects[0].profiles.map(p=>[p.kind,p.slot,p.values.laserPower]),[['outline',0,1],['fill',0,9]]);
   assert.ok(report.complete);
 }
 const {seen,report}=await versionFixture('2.2.24.12');
 assert.deepEqual(seen.filter(x=>x.startsWith('116,')),Array.from({length:8},(_,i)=>'116,0,0,'+i));
 assert.equal(report.coordinateUnit,'bits');
});
test('skip unsupported profile reads and preserve partial inspection',async()=>{
 for(const version of ['2.2.24.11','2.2.24','6.2.1','unknown','8.0.1.2']){
   const {seen,report}=await versionFixture(version);
   assert.ok(!seen.some(x=>x.startsWith('116,')));
   assert.equal(report.complete,false);
   assert.equal(report.control,'released');
 }
 const {report}=await versionFixture('7.0.1.37',{'116,0,1,0':'0,9'});
 assert.equal(report.objects[0].profiles[1].values,null);
 assert.equal(report.control,'released');
 assert.ok(report.queries.some(q=>q.reply==='0,9'));
});

test('catalog pairs match active filenames independently of case',async()=>{
 const trace=[];
 const {configuration:c}=await fixture({43:'fpga,os,2.2.22.10',49:'0,A.xml',50:'0,x.ctb',38:'0,X.ctb,Wide,y.ctb,Narrow',44:'0,a.xml,Driver'},{inventory:true,trace});
 assert.deepEqual(trace,['43','203','49','50','10','38','44']);
 assert.deepEqual(c.catalogs.lenses.map(e=>e.matchesActive),[true,false]);
 assert.equal(c.catalogs.lasers[0].displayName,'Driver');
 assert.equal(c.catalogs.lasers[0].matchesActive,true);
 for(const version of ['2.2.22.9','unknown']){
   const trace=[];
   await fixture({43:'fpga,os,'+version},{inventory:true,trace});
   assert.deepEqual(trace,['43','203','49','50','10']);
 }
});
test('failed catalogs preserve completed inventory and distinguish empty lists',async()=>{
 for(const patch of [{38:'0,unpaired',44:'8'},{38:'drop'},{38:'0,',44:'drop'},{38:'0, ,bad',44:'0'}]){
   const {names,configuration:c}=await fixture({43:'fpga,os,6.0.1.37',10:'590',...patch},{inventory:true});
   assert.equal(c.incomplete,true);
   assert.deepEqual(names,['Circle.dat','Unrelated.dat']);
   assert.equal(c.kFactor,590);
   assert.deepEqual(c.catalogs.lenses,patch[38]==='0,'?[]:null);
   assert.deepEqual(c.catalogs.lasers,patch[44]==='0'?[]:null);
 }
});

test('4.2 mode determines pass count source and preserves raw errors',async()=>{
 for(const mode of [0,1,2,3,4]){
   const {seen,report}=await fixture({'120,0':'0,'+mode,'118,0':'0,7'});
   assert.deepEqual(seen.filter(x=>x==='118,0'),mode===1?['118,0']:[]);
   assert.equal(report.objects[0].strategy.passes,[1,7,2,3,4][mode]);
   assert.ok(report.complete);
 }
 for(const value of ['0,1','0,0','0,2.2','0,9007199254740993','109']){
   const {report}=await fixture({'120,0':'0,1','118,0':value});
   assert.equal(report.objects[0].strategy.passes,null);
   assert.equal(report.control,'released');
   assert.equal(report.complete,false);
   assert.equal(report.objects[0].profiles.length,8);
 }
 const {seen,report}=await fixture({'120,0':'0,5'});
 assert.ok(!seen.includes('118,0'));
 assert.equal(report.complete,false);
 assert.equal(seen.at(-1),'3');
});

const probeReply='0,1,'+probeName;
const probeProfile='0,150,500'+',0'.repeat(21);
function probe(patches={},folder='usb'){
  return fixture({
    203:'0,'+probeName,204:'0,'+probeName,218:['109','109',probeReply,probeReply],
    ['205,'+probeName]:'0',['206,'+probeName]:'0','105,0':'0,4','103,0':'-10000,10000,10000,-10000',
    ...Object.fromEntries(Array.from({length:8},(_,i)=>['116,0,0,'+i,probeProfile])),...patches
  },{probe:true,folder});
}
test('only the pinned reference and expected firmware reach validation',async()=>{
  await assert.rejects(validateProbe({...request,name:probeName},Buffer.alloc(10)),/unchanged/);
  await assert.rejects(validateProbe(request,makeProbe()),/reference square/);
  await assert.rejects(validateProbe({...request,name:probeName,versions:['a','b','2.1']},makeProbe()),/2.2.30/);
  await assert.rejects(inspectJob({...request,name:probeName,allowLoad:true}),/reference validation/);
  const r=await rehearseProbe();
  assert.ok(r.complete&&r.validation.simulated);
  assert.equal(r.validation.remoteBytesVerified,false);
});
test('validation uses one scoped RAM load and readback, never execute, activate, save or write I/O',async()=>{
  for(const folder of ['usb','flash']){
    const {seen,report}=await probe({},folder);
    assert.deepEqual(seen,['43',folder==='usb'?'204':'203','209','214','5','2','4','209','214','218',
      '209','214','4','218',(folder==='usb'?'206,':'205,')+probeName,'209','214','218','210','211',
      '209','214','105,0','103,0','104,0','120,0',...Array.from({length:8},(_,i)=>'116,0,0,'+i),
      '209','214','4','218','3','5']);
    assert.ok(report.complete&&!report.validation.simulated);
    assert.equal(report.validation.outcome,'readback matched');
    assert.equal(report.control,'released');
  }
});
test('never load over an active or ambiguous selection or without idle and exclusive control',async()=>{
  for(const patch of [{218:probeReply},{218:['109',probeReply]},{218:'8'},{204:'0,other.dat'},
    {204:'0,'+probeName+','+probeName.toLowerCase()},{5:'HostLocalIO'},{5:'HostPendant'},
    {209:'Busy'},{214:['1','1','Busy']},{2:'55'},{4:['4','5']},{43:'fpga,os,changed'}]){
    const {seen,report}=await probe(patch);
    assert.equal(report.validation.outcome,'inconclusive');
    assert.ok(!seen.some(c=>c.startsWith('206,')));
    if(seen.includes('2')&&!patch[2])assert.deepEqual(seen.slice(-2),['3','5']);
  }
});
test('interrupted or inconsistent validation never retries or reports a match',async()=>{
  for(const patch of [{['206,'+probeName]:'drop'},{['206,'+probeName]:'8'},{218:['109','109','109']},
    {218:['109','109',probeReply,'0,2,'+probeName]},{211:'0,2'},{210:'19,error'},{'105,0':'0,109'},
    {'116,0,0,0':'0,1'},{4:['4','4','5']},{214:['1','1','1','Busy']},{5:['HostLANStream','HostGUI']},{3:'drop'},{3:'8'}]){
    const {seen,report}=await probe(patch);
    assert.equal(seen.filter(x=>x.startsWith('206,')).length,1);
    assert.equal(report.validation.outcome,'inconclusive');
    assert.equal(report.complete,false);
    if(patch[3])assert.equal(report.control,'unconfirmed');
  }
});
test('geometry, mode and nonzero profile power differences are explicit',async()=>{
  const vals=probeProfile.split(',');vals[6]='12.5';
  const {report}=await probe({'103,0':'-9999,10000,10000,-10000','120,0':'0,2','116,0,0,7':vals.join(',')});
  assert.equal(report.validation.outcome,'mismatch');
  assert.deepEqual(report.validation.differences.map(d=>d.field),['Mark once','Left','Slot 7 laserPower']);
  assert.equal(report.complete,false);
});

const visit=(extra={})=>fixture({43:'alpha,ce,2.2.30.4',31:['131089,2147483648','131088,0'],33:'7',41:'0,1,0',
  67:'3',24:'789',52:'0,1024,0',49:'0,driver.xml',50:'0,table.ctb',10:'590',38:'0,table.ctb,Test',
  44:'0,driver.xml,Test',...extra},{visit:true});
test('first visit captures two I/O snapshots and only documented getters',async()=>{
  const {seen,snapshots,report:r}=await visit();
  assert.deepEqual(seen,['43','5','209','214','31','210','49','50','10','203','218','67','33','41','24','52','38','44','204','31']);
  assert.equal(r.state,'complete');
  assert.equal(r.data.ioFirst.standard['Start Mark'],1);
  assert.equal(r.data.ioFirst.extendedIfInstalled['User Out 20'],1);
  assert.deepEqual(r.data.changedStandardSignals,['User In 1']);
  assert.equal(r.data.freeStorage.usbKB,0);
  assert.equal(r.data.outputPreferences.settingRequiresControl,false);
  assert.ok(r.queries.every(q=>q.elapsedMs>=0&&q.ending==='CRLF'&&q.receivedBytes>0));
  assert.ok(r.transport.connectMs>=0);
  assert.equal(snapshots[0].queries.length,0);
  assert.deepEqual(snapshots.at(-1),r);
  assert.doesNotMatch(JSON.stringify(r),/127\.0\.0\.1|password/);
});
test('partial evidence survives malformed I/O, missing media, unknown firmware and dropped connections',async()=>{
  const {report:r}=await visit({31:'262144,0',204:'8',218:'109',210:'0,127.0.0.1'});
  assert.equal(r.state,'partial');
  assert.equal(r.data.ioFirst,undefined);
  assert.deepEqual(r.data.activeJob,{present:false});
  assert.equal(r.data.historicalError,'0,[controller]');
  const u=await visit({43:'other,version,9.0.1.1'});
  assert.deepEqual(u.seen,['43']);
  assert.equal(u.report.state,'partial');
  const drop=await visit({49:'drop'});
  assert.equal(drop.report.state,'partial');
  assert.equal(drop.report.queries.at(-1).code,49);
  assert.equal(drop.report.data.owner,'HostLANStream');
  assert.equal(drop.snapshots.at(-1).state,'partial');
  assert.equal((await visit({43:'drop'})).report.state,'failed');
});

test('refused connection leaves a portable report without endpoint or stack',async()=>{
  const server=net.createServer();
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=server.address().port;
  await new Promise(resolve=>server.close(resolve));
  let saved;
  const r=await firstVisit({host:request.host,save:async value=>{saved=structuredClone(value)}},port);
  assert.equal(r.state,'failed');
  assert.equal(r.error,'ECONNREFUSED');
  assert.deepEqual(saved,r);
  assert.equal(saved.queries[0].code,43);
  assert.doesNotMatch(JSON.stringify(saved),/127\.0\.0\.1|stack/);
});
