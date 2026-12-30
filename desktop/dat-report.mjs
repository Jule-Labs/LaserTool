import {hatchStats} from './dat-hatch.mjs';
// Structural evidence only. Never instantiate vendor classes, run jobs or repair input.
import {createHash} from 'node:crypto';
import {decodeDAT} from './miyachi.mjs';
function verify(ok,reason){if(!ok)throw Error(reason)}
const rounded=v=>Number(v.toPrecision(10));
export function inspectDAT(data,name){
 const report={format:'LaserTool DAT inspection 1',file:name,bytes:data.length,
   sha256:createHash('sha256').update(data).digest('hex'),
   first64:data.subarray(0,64).toString('hex').match(/../g)?.join(' ')||'',
   signature:data.length<2?'short':data.readUInt16LE(0).toString(16).padStart(4,'0').toUpperCase(),
   records:[],warnings:[]};
 const u=p=>data.readUInt16LE(p),g=p=>data.readInt32LE(p);
 const label=(p,n)=>data.toString('latin1',p,p+n).replace(/\0+$/,'').replace(/[^ -~]/g,'?');
 try{
   verify(data.length>=8&&['F00D','C0DE','FEED'].includes(report.signature),'Unknown header. Keep the original file for comparison.');
   if(report.signature==='FEED')report.warnings.push('WinLase JOB container. Structural inspection only. LEC-1 compatibility unknown.');
   if(report.signature==='C0DE')report.warnings.push('C0DE variant. Structural inspection only.');
   const count=u(2),table=g(4);
   report.directory={count,table};
   verify(count>=1&&count<=512&&table>=8&&table+8*count<=data.length,'Invalid or oversized directory');
   let budget=65536,points=300000,last=table+8*count;
   for(let i=0;i<count;i++){
     const start=g(table+i*8),end=start+g(table+i*8+4);
     verify(start>=last&&end>=start+206&&end<=data.length,'Unsupported object span at record '+i);
     last=end;
     const t=g(start+202),n=u(start+200);
     const record={type:label(start,200),start,end,table:t,count:n,properties:[]};
     report.records.push(record);
     verify(t>=start+206&&t+8*n<=end&&(budget-=n)>=0,'Invalid or oversized property directory');
     let prev=t+8*n;
     for(let j=0;j<n;j++){
       const p=g(t+8*j);
       verify(p>=prev&&p+110<=end,'Unsupported property header at '+p);
       const b=g(p+104),len=g(p);
       verify(b>=p+110&&len>=0&&b+len<=end,'Invalid property payload at '+b);
       prev=b+len;
       const item={header:p,group:label(p+4,50),key:label(p+54,50),slot:u(p+108),offset:b,size:len};
       record.properties.push(item);
       if(['NativeOutlineList','NativeFillList'].includes(item.key)&&len%12===0){
         verify((points-=len/12)>=0,'Vector inspection limit reached');
         item.vectors=vectorStats(data,b,len);
         if(!item.group && item.key==='NativeFillList'){
           const hatch=hatchStats(data.subarray(b,b+len),record.type);
           if(hatch)item.vectors.hatch=hatch;
         }
       }
       if(item.key==='AffineTransformArray'&&len%8===0&&len<=128)
         item.doubles=Array.from({length:len/8},(_,k)=>data.readDoubleLE(b+k*8));
     }
   }
   if(report.records.some(r=>r.type.split('.').at(-1)==='LECPolyline'))
     report.warnings.push('LEC-1 2.2.30.4 skips LECPolyline records. Local preview can show geometry that the controller would omit.');
   report.trailingBytes=data.length-last;
 }catch(e){report.warnings.push(e.message)}
 try{
   const decoded=decodeDAT(data);
   report.outlineImport={supported:true,objects:decoded.objects.length,ignored:decoded.ignored,
    rawBoundsAssumingMicrometres:decoded.bounds};
 }catch(err){report.outlineImport={supported:false,reason:err.message}}
 return report;
}
function vectorStats(data,b,len){
 const ops=new Map(),xy=[];
 let l=Infinity,r=-Infinity,t=-Infinity,d=Infinity;
 for(let p=b;p<b+len;p+=12){
   const op=data.readFloatLE(p),x=data.readFloatLE(p+4),y=data.readFloatLE(p+8);
   verify(Number.isFinite(op+x+y),'Nonfinite vector value');
   verify(ops.size<128||ops.has(op),'Too many distinct opcodes');
   ops.set(op,(ops.get(op)||0)+1);
   if([0,3,4,5,6,22].includes(op)){
     l=Math.min(l,x);r=Math.max(r,x);t=Math.max(t,y);d=Math.min(d,y);xy.push([x,y])
   }
 }
 const stats={triples:len/12,opcodes:Object.fromEntries(ops)};
 if(xy.length){
   const cx=(l+r)/2,cy=(t+d)/2;
   let min=Infinity,max=0;
   for(const [x,y] of xy){const distance=Math.hypot(x-cx,y-cy);min=Math.min(distance,min);max=Math.max(distance,max)}
   Object.assign(stats,{rawBounds:[l,d,r,t],rawCentre:[cx,cy],rawRadiusRange:[min,max].map(rounded),
     widthHeightMMIfMicrometres:[(r-l)/1000,(t-d)/1000].map(rounded)});
 }
 return stats;
}
