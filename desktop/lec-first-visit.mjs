// The first-visit recorder has no free-form command or renderer-supplied query list.
// ML-7300 990-561J appendix D. Word levels do not establish physical safety.
const signals=['User In 1','User In 2','User In 3','User In 4','Start Mark','Job Load',
  'Interlock 1','Interlock 2','Interlock 3','Interlock 4','User Out 1','User Out 2',
  'User Out 3','User Out 4','Mark in Progress','Job Busy','System Error','Ready'];
const extended=Array.from({length:32},(_,i)=>'User '+(i<16?'In ':'Out ')+(5+i%16));
const levels=(word,names)=>Object.fromEntries(names.map((name,i)=>[name,(word>>>i)&1]));
const integer=(s,max=0xffffffff)=>/^\d{1,10}$/.test(s)&&Number(s)<=max?Number(s):null;
function io(reply){
  const pair=reply.split(',');
  const standard=integer(pair[0],0x3ffff),extra=integer(pair[1]);
  if(pair.length!==2||standard===null||extra===null)return null;
  return {standard:levels(standard,signals),extendedIfInstalled:levels(extra,extended)};
}
const jobs=s=>s==='0'?[]:/^0,/.test(s)?s.slice(2).split(',').filter(Boolean):null;
const status=s=>['JobIdle','Busy','1','2'].includes(s)?s:null;
const filename=s=>/^0,([^,\x00-\x1f]+)$/.exec(s)?.[1]??null;
function storage(s){
  const parts=s.split(',');
  const [flashKB,usbKB]=parts.slice(1).map(x=>integer(x));
  return parts.length===3&&parts[0]==='0'&&flashKB!==null&&usbKB!==null?{flashKB,usbKB}:null;
}
function preferences(s){
  const m=/^0,([01]),([01])$/.exec(s);
  return m?{resetOnAbortOrInterlock:m[1]==='1',settingRequiresControl:m[2]==='1'}:null;
}
function active(s){
  if(s==='109')return {present:false};
  const match=/^0,(-?\d+),(.+)$/.exec(s);
  return match?{present:true,index:Number(match[1]),name:match[2]}:null;
}
const getters=[
  [5,'owner',s=>/^Host[A-Za-z]+$/.test(s)?s:null],
  [209,'loading',status],[214,'execution',status],[31,'ioFirst',io],
  [210,'historicalError',s=>/^\d+,/.test(s)?s:null],
  [49,'laser',filename],[50,'lens',filename],[10,'kFactor',s=>integer(s)||null],
  [203,'flashJobs',jobs],[218,'activeJob',active,true],
  [67,'historicalInterlockWord',s=>integer(s)],[33,'startupOutputWord',s=>integer(s,0xfffff)],
  [41,'outputPreferences',preferences],[24,'availableRAMRaw',s=>integer(s)],
  [52,'freeStorage',storage],[38,'lenses',null,true],[44,'drivers',null,true],
  [204,'usbJobs',jobs],[31,'ioLast',io]
];
const milliseconds=start=>Math.round((performance.now()-start)*10)/10;
const safeError=e=>e.code&&/^E[A-Z_]+$/.test(e.code)?e.code:
  /^(LEC |Unexpected extra LEC|Oversized LEC)/.test(e.message)?e.message:'Connection interrupted';

export async function collect({connect,catalog,capabilities,host,build,notes,save}){
  const start=performance.now();
  const report={format:'LaserTool LEC first visit',schema:1,build,created:new Date().toISOString(),
    state:'in progress',notes:notes.slice(0,1000),transport:{protocol:'TCP',port:12500},
    scope:'Read-only snapshots. Extended levels require the optional card. Historical values may predate this session. No safety or wiring inference.',
    data:{},queries:[],warnings:[]};
  const checkpoint=async()=>{
    report.elapsedMs=milliseconds(start);
    await save(report);
  };
  await checkpoint();
  let saving=false;
  try{
    await connect(async ask=>{
      async function record(code,key,parse){
        const row={code,key,offsetMs:milliseconds(start)};
        report.queries.push(row);
        const t=performance.now();
        try{
          const reply=await ask(code,row);
          row.reply=reply.replaceAll(host,'[controller]');
          const value=parse(row.reply);
          if(value===null)report.warnings.push(key+' unavailable or unrecognized');
          else report.data[key]=value;
        }catch(e){
          row.error=safeError(e);
          throw e;
        }finally{row.elapsedMs=milliseconds(t)}
        saving=true;
        await checkpoint();
        saving=false;
      }
      await record(43,'versions',s=>{
        const parts=s.split(',');
        return parts.length===3&&parts.every(v=>v.length>0&&v.length<100)?parts:null;
      });
      const caps=capabilities(report.data.versions?.[2]);
      if(!caps.platform){
        report.warnings.push('Unrecognized application version. No further requests sent.');
        return;
      }
      report.data.inferredPlatform=caps.platform;
      for(const [code,key,parse,modern] of getters){
        if(modern&&!caps.catalogs){report.warnings.push(key+' skipped for this version');continue}
        await record(code,key,parse||(s=>catalog(s,code===38?report.data.lens:report.data.laser)));
      }
      const {ioFirst,ioLast}=report.data;
      if(ioFirst&&ioLast)report.data.changedStandardSignals=signals.filter(k=>ioFirst.standard[k]!==ioLast.standard[k]);
    },report.transport);
    report.state=report.warnings.length?'partial':'complete';
  }catch(e){
    if(saving)throw e;
    report.error=safeError(e);
    report.state=report.queries.some(q=>q.reply!==undefined)?'partial':'failed';
  }
  report.finished=new Date().toISOString();
  await checkpoint();
  return report;
}
