import net from 'node:net';
import {endpoint,jobName} from './lec-transfer.mjs';
function ensure(ok,message){if(!ok)throw Error(message)}
// One LF-framed request at a time. Never reuse a connection after a framing failure.

async function session({host,folder},port,fn){
  endpoint({host,folder,user:'unused',password:''});
  ensure(port===12500||host==='127.0.0.1','Test ports are loopback only');
  const socket=net.createConnection({host,port,family:4});
  const timer=setTimeout(()=>socket.destroy(Error('LEC session timed out')),30000);
  socket.setTimeout(4000,()=>socket.destroy(Error('LEC response timed out')));
  const chunks=socket[Symbol.asyncIterator]();
  let pending='';
  async function ask(code){
    ensure(!socket.destroyed,'Controller disconnected');
    socket.write(code+'\n');
    while(!pending.includes('\n')){
      const next=await chunks.next();
      ensure(!next.done,'LEC closed before replying');
      pending+=next.value.toString('latin1');
      ensure(pending.length<=65536,'Oversized LEC reply');
    }
    const cells=pending.split('\n');
    ensure(cells.length===2&&!cells[1],'Unexpected extra LEC messages');
    pending='';
    return cells[0].replace(/\r$/,'');
  }
  try{return await fn(ask)}
  finally{clearTimeout(timer);socket.destroy()}
}

// Manual 20.015, GetObjectProfile. Infer only documented application branches.
function capabilities(application){
  const match=/^(2\.2|6\.0|7\.0)\.(\d{1,5})(?:\.(\d{1,5}))?$/.exec(application);
  if(!match)return {platform:null,units:'unknown',profiles:[]};
  const [,branch,minor,patch]=match;
  if(branch!=='2.2')return {platform:branch,catalogs:true,units:'µm',profiles:[[0,0],[1,0]]};
  const since=(n,b)=>Number(minor)>n||(Number(minor)===n&&Number(patch)>=b);
  return {platform:'4.2',catalogs:since(22,10),units:'bits',profiles:since(24,12)?Array.from({length:8},(_,i)=>[0,i]):[]};
}

// Entries 38/44 contain pairs after a success code. Never present a
// truncated pair as a valid catalog or a filename match as calibration.
function catalog(reply,active){
  if(reply==='0'||reply==='0,')return [];
  const [status,...parts]=reply.split(',');
  if(status!=='0'||parts.length%2||parts.some(s=>!s.trim()||/[\x00-\x1f\x7f]/.test(s)))return null;
  const entries=[];
  for(let i=0;i<parts.length;i+=2){
    const filename=parts[i].trim();
    entries.push({filename,displayName:parts[i+1].trim(),matchesActive:active?filename.toLowerCase()===active.toLowerCase():null});
  }
  return entries;
}

export function inventory({host,folder},port=12500){
  return session({host,folder},port,async ask=>{
    const versions=(await ask(43)).split(',');
    ensure(versions.length===3&&versions.every(s=>s.length>0&&s.length<100),'Unexpected LEC version response');
    const [code,...names]=(await ask(folder==='flash'?203:204)).split(',');
    // Optional read-only metadata. Older controllers may close on an unsupported
    // request. Keep the completed job list and never guess a driver setting.
    const configuration={laser:null,lens:null,kFactor:null};
    if(capabilities(versions[2]).catalogs)configuration.catalogs={lenses:null,lasers:null};
    const filename=reply=>/^0,([^,\x00-\x1f\x7f]{1,255})$/.exec(reply)?.[1].trim()||null;
    try{
      configuration.laser=filename(await ask(49));
      configuration.lens=filename(await ask(50));
      const factor=await ask(10);
      if(/^[1-9]\d{0,8}$/.test(factor))configuration.kFactor=Number(factor);
      if(configuration.catalogs){
        const lists=configuration.catalogs;
        lists.lenses=catalog(await ask(38),configuration.lens);
        lists.lasers=catalog(await ask(44),configuration.laser);
        if(!lists.lenses||!lists.lasers)configuration.incomplete=true;
      }
    }catch{configuration.incomplete=true}
    return {versions,configuration,names:code==='0'?names.filter(Boolean):[],error:code==='0'?null:code};
  });
}

// Miyachi 990-561J, Appendix D. No generic command entry point.
const types=['Polyline','Barcode','Text','Bitmap','Vector graphic','Point','Line','Polygon','Rectangle','Rounded rectangle','Spiral'];
const fields='markSpeed jumpSpeed jumpDelay markDelay polyDelay laserPower laserOffDelay laserOnDelay zAxis frequency pulseWidth eightBitWord variJumpDelay variJumpLength wobbleAmplitude wobbleFrequency powerReset variPolyDelay powerRampStart powerRampEnd powerRampStartRate powerRampEndRate powerRampEndTime'.split(' ');
function numbers(reply,length){
  const a=reply.split(',');
  if(a.length===length+1&&a[0]==='0')a.shift();
  if(a.length!==length||a.some(v=>!v.trim()||!Number.isFinite(Number(v))))return null;
  return a.map(Number);
}
function active(reply,name){
  return /^0,-?\d+,/.test(reply)&&reply.split(',').slice(2).join(',')===name;
}
export function inspectJob(options,port=12500){
  return visitJob(options,port);
}

// 990-561J D-42. Separate entry point so inspection can never request a write.
export function backupUSB(options,target,port=12500){
  ensure(/^LT[A-F0-9]{6}\.dat$/.test(target)&&typeof target==='string','Invalid backup filename.');
  ensure(options.folder==='flash'&&!options.allowLoad,'Only an already active flash selection can be backed up.');
  ensure(options.versions?.[2]==='2.2.30.4','USB backup requires verified application version 2.2.30.4. Earlier firmware has a reported save defect.');
  return visitJob({...options,allowLoad:false},port,target);
}

// 20.015 commands 120 and 118 apply only to Platform 4.2.
async function readStrategy(query,obj,warnings){
  const reply=await query('120,'+obj.index);
  if(!/^0,[0-4]$/.test(reply)){
    warnings.push('Unknown marking mode for object '+obj.index);
    return;
  }
  const mode=Number(reply.slice(2));
  obj.strategy={mode,label:['Mark once','Repeat','2-pass Cut & Clean','3-pass Cut & Clean','4-pass Cut & Clean'][mode],passes:mode===1?null:mode||1};
  if(mode===1){
    const count=await query('118,'+obj.index);
    const n=Number(count.slice(2));
    obj.strategy.passes=/^0,[0-9]+$/.test(count)&&Number.isSafeInteger(n)&&n>1?n:null;
    if(obj.strategy.passes===null)warnings.push('Repeat count unavailable for object '+obj.index);
  }
}

async function visitJob({host,folder,name,versions,allowLoad=false},port,target){
  jobName(name);
  ensure(Array.isArray(versions)&&versions.length===3,'Check firmware & jobs first.');
  ensure(!allowLoad||folder==='flash','Only existing internal jobs may be loaded.');
  const caps=capabilities(versions[2]);
  const report={format:'LaserTool LEC inspection',schema:1,created:new Date().toISOString(),
    folder,name,versions,inferredPlatform:caps.platform,coordinateUnit:caps.units,
    units:'Controller coordinates ('+caps.units+'). Profile values are raw controller units.',
    control:'not requested',load:'not requested',objects:[],warnings:[],queries:[]};
  if(target)report.backup={target,state:'not sent'};
  try{
    await session({host,folder},port,async ask=>{
      async function query(code){
        const row={command:String(code)};
        report.queries.push(row);
        const value=await ask(code);
        ensure(value.length<=4096,'Reply exceeds diagnostic limit.');
        row.reply=value;
        return value;
      }
      async function idle(){
        for(const code of [209,214]){
          const reply=await query(code);
          ensure(['1','JobIdle'].includes(reply),'Controller busy or idle status unknown. Inspection stopped.');
        }
      }
      const version=await query(43);
      ensure(version===versions.join(','),'Controller version changed. Check firmware & jobs again.');
      const [ok,...jobs]=(await ask(folder==='flash'?203:204)).split(',');
      ensure(ok==='0'&&jobs.includes(name),'Selected job is no longer listed.');
      await idle();
      const prior=await query(5);
      ensure(['HostLANStream','HostPendant','HostGUI'].includes(prior),'Another interface has control or the current host is unknown.');
      report.control='unconfirmed';
      const grant=await query(2);
      if(grant!=='0'){
        if(/^\d+$/.test(grant)&&grant!=='4')report.control='denied';
        throw Error('Exclusive control not confirmed. See controller response in report.');
      }
      try{
        ensure(['4','InControl','In Control'].includes(await query(4)),'Host control not verified.');
        await idle();
        let reply=await query(218);
        if(reply==='109'){
          ensure(allowLoad,'No active job. Select the original at the controller or allow loading from flash.');
          report.load='requested';
          ensure(await query('205,'+name)==='0','Controller declined to load the job.');
          report.load='loaded into RAM';
          await idle();
          reply=await query(218);
        }
        ensure(active(reply,name),'Active job could not be matched. Verify the selected job locally.');
        report.activeIndex=Number(reply.split(',')[1]);
        if(target){
          const list=async()=>{
            const response=await ask(204);
            ensure(response.startsWith('0,'),'Cannot verify USB job directory. Check the drive at the controller.');
            return response.slice(2).split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
          };
          ensure(!(await list()).includes(target.toLowerCase()),'USB filename already listed. No write requested.');
          await idle();
          ensure(await query(218)===reply,'Active job changed before backup.');
          report.backup.state='unknown';
          const result=await query('220,'+target);
          ensure(result==='0','Controller did not acknowledge the save. Check the USB drive.');
          report.backup.state='acknowledged';
          ensure((await list()).includes(target.toLowerCase()),'Save acknowledged but file not listed. Check the drive.');
          report.backup.state='listed';
          return;
        }
        // This is historical and can predate our session (manual D, GetLastError).
        report.lastServerError=await query(210);
        const count=await query(211);
        ensure(/^0,\d{1,6}$/.test(count),'Object count unavailable.');
        report.objectCount=Number(count.slice(2));
        if(report.objectCount>16)report.warnings.push('Limited to the first 16 objects.');
        if(report.objectCount&&!caps.profiles.length)report.warnings.push('Profile queries skipped for unverified application version.');
        for(let i=0;i<Math.min(16,report.objectCount);i++){
          await idle();
          const type=await query('105,'+i);
          const obj={index:i,profiles:[]};report.objects.push(obj);
          if(!/^0,\d+$/.test(type)){report.warnings.push('Object '+i+' type unavailable.');continue}
          obj.type=Number(type.slice(2));obj.label=types[obj.type]||'Other';
          if(!types[obj.type]){report.warnings.push('Skipped nonstandard object '+i);continue}
          obj.rect=numbers(await query('103,'+i),4);
          obj.center=numbers(await query('104,'+i),2);
          if(obj.rect){
            const [l,t,r,b]=obj.rect;
            obj.size=[Math.abs(r-l),Math.abs(t-b)];
          }
          if(!obj.rect||!obj.center)report.warnings.push('Incomplete geometry for object '+i);
          if(caps.platform==='4.2'&&caps.profiles.length)await readStrategy(query,obj,report.warnings);
          for(const [list,slot] of caps.profiles){
            const kind=list?'fill':'outline';
            const profile=await query(['116',i,list,slot].join(','));
            if(!profile.startsWith('0,')){
              report.warnings.push('Unavailable '+kind+' profile for object '+i+', slot '+slot);
              if(caps.platform==='4.2')break;
              continue;
            }
            const values=numbers(profile.slice(2),fields.length);
            obj.profiles.push({list,kind,slot,values:values?Object.fromEntries(fields.map((f,j)=>[f,values[j]])):null});
            if(!values)report.warnings.push('Unrecognized '+kind+' profile layout for object '+i+', slot '+slot);
          }
        }
        await idle();
        ensure(active(await query(218),name),'Active job changed during inspection.');
      }finally{
        if(await query(3)==='0')report.control='released';
        else throw Error('Release not acknowledged.');
      }
    });
  }catch(e){
    report.error=e.code?'Controller connection failed ('+e.code+').':e.message;
  }
  if(report.control==='unconfirmed')report.warnings.unshift('Control release unconfirmed. Verify controller state locally before further use.');
  report.complete=!report.error&&!report.warnings.length;
  return report;
}
