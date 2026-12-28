// Bounded offline subset of WinLase LAN 5.1.11.14. Never dispatch jobs.
import {settings,fields,fieldType} from './ui/miyachi-fields.mjs';
import {plan,extent,fromWorkshop} from './ui/miyachi-plan.mjs';
const types={int32:'Int32LE',uint32:'UInt32LE',float32:'FloatLE',float64:'DoubleLE',bool:'UInt8'};
const width=t=>t==='bool'?1:t==='float64'?8:4;
const requireOK=(x,msg='Malformed DAT directory')=>{if(!x)throw Error(msg)};
const maxBytes=10*1024*1024;
function scalar(t,v){
  if(t==='utf16le')return Buffer.from(v,'utf16le');
  const data=Buffer.alloc(width(t));
  data['write'+types[t]](Number(v),0);return data;
}
function properties(values,global){
  const out=[];
  for(const [key,value] of Object.entries(settings(values,global).miyachi||{})){
    const [section,name,slot]=key.split('.');
    if(['Laser','Lens'].includes(section))continue;
    const group=['Profiles','MotorSettingsProfile'].includes(section)?section:'';
    out.push([name,scalar(fieldType(key,global),value),group,Number(slot||0)]);
  }
  return out;
}
export function encodeDAT(doc,layout,compiled,field){
  const {objects,bounds}=compiled?fromWorkshop(compiled,layout):plan(doc,layout);
  if(field&&(bounds.width>field.width+1e-6||bounds.height>field.height+1e-6))
    throw Error('Centred DAT geometry exceeds the '+field.width+' × '+field.height+' mm machine field.');
  const records=[['LanmarkControls.LECJob',properties({'Job.GUIMessage':'LaserTool offline test only',...layout.miyachi},true)]];
  for(const {name,values,lines} of objects){
    const vectors=Buffer.alloc(extent(lines).count*12);let k=0;
    for(const line of lines)for(const [i,[x,y]] of line.entries()){
      vectors.writeFloatLE(i?3:0,k);vectors.writeFloatLE(x*1000,k+4);vectors.writeFloatLE(y*1000,k+8);k+=12;
    }
    records.push(['LanmarkControls.MarkerLib.NET.LECPolyline',[
      ['ObjectName',Buffer.from(name,'utf16le')],...['InternalEnable','ExternalEnable','MarkOutline','MarkFill'].map(n=>[n,Buffer.alloc(1)]),
      ['NativeOutlineList',vectors],...properties(values,false)
    ]]);
  }
  const bytes=8+records.reduce((n,[,ps])=>n+214+ps.reduce((s,[,b])=>s+118+b.length,0),0);
  requireOK(bytes<=maxBytes,'Test DAT exceeds 10 MiB');
  const data=Buffer.alloc(bytes);
  const w=(p,v)=>data.writeInt32LE(v,p),u=(p,v)=>data.writeUInt16LE(v,p);
  u(0,0xf00d);u(2,records.length);w(4,8);
  let pos=8+8*records.length;
  records.forEach(([type,ps],i)=>{
    const start=pos,t=start+206;
    w(8+8*i,start);data.write(type,start,'ascii');u(start+200,ps.length);w(start+202,t);pos=t+8*ps.length;
    ps.forEach(([name,b,group='',slot=0],j)=>{
      w(t+8*j,pos);w(pos,b.length);data.write(group,pos+4,'ascii');data.write(name,pos+54,'ascii');
      w(pos+104,pos+110);u(pos+108,slot);b.copy(data,pos+110);pos+=110+b.length;
    });
    w(12+8*i,pos-start);
  });
  const result=decodeDAT(data);
  requireOK(JSON.stringify(objects.map(o=>o.lines))===JSON.stringify(result.objects.map(o=>o.lines)),'Outline read-back mismatch');
  return data;
}

export function decodeDAT(data){
  requireOK(Buffer.isBuffer(data)&&data.length>=8&&data.length<=maxBytes,'Invalid DAT size');
  const u=p=>data.readUInt16LE(p),g=p=>data.readInt32LE(p);
  const label=(p,n)=>data.toString('latin1',p,p+n).replace(/\0+$/,'');
  requireOK(u(0)===0xf00d&&g(4)===8&&u(2)>=2&&u(2)<=65,'Expected an LEC F00D job with 1–64 objects');
  let cursor=8+8*u(2),points=0,paths=0,ignored=0;
  const objects=[],job={};
  requireOK(cursor<=data.length);
  for(let i=0;i<u(2);i++){
    const s=g(8+8*i),end=s+g(12+8*i);
    requireOK(s===cursor&&end>=s+206&&end<=data.length);
    const type=label(s,200),t=g(s+202),n=u(s+200);
    requireOK(i||type==='LanmarkControls.LECJob','Missing job descriptor');
    const values=i?{}:job,lines=[];
    let name='Object '+i,pos=t+8*n;
    requireOK(t===s+206&&pos<=end&&n<=4096);
    for(let j=0;j<n;j++){
      const p=g(t+8*j);requireOK(p===pos&&p+110<=end&&g(t+8*j+4)===0);
      const b=g(p+104),len=g(p),group=label(p+4,50),key=label(p+54,50),slot=u(p+108);
      pos=b+len;requireOK(b===p+110&&len>=0&&pos<=end);
      if(i&&!group&&key==='ObjectName'){name=data.toString('utf16le',b,Math.min(pos,b+160)).trim()||name;continue}
      if(i&&!group&&key==='NativeOutlineList'){
        requireOK(len%12===0,'Incomplete outline vector');
        let line;
        for(let q=b;q<pos;q+=12){
          const op=data.readFloatLE(q);
          if([1,2,7,13,14].includes(op)){ignored++;continue}
          requireOK([0,3,4,5,6,22].includes(op),'Unsupported vector opcode '+op);
          if(!line||op===0){line=[];lines.push(line);requireOK(++paths<=10000,'Too many subpaths')}
          requireOK(++points<=250000,'Too many vector points');
          line.push([data.readFloatLE(q+4)/1000,data.readFloatLE(q+8)/1000]);
        }
        continue;
      }
      const section=group||(i?'Object':'Job');
      if(!(i?['Object','MotorSettingsProfile','Profiles']:['Job']).includes(section)||!Object.hasOwn(fields[section],key)||slot>(section==='Profiles'?7:0)){ignored++;continue}
      const field=section+'.'+key+(section==='Profiles'?'.'+slot:''),kind=fields[section][key];
      requireOK(kind==='utf16le'?len%2===0&&len<=4096:len===width(kind),'Unexpected width for '+field);
      const value=kind==='utf16le'?data.toString('utf16le',b,pos):data['read'+types[kind]](b);
      if(kind==='bool')requireOK(value<=1,'Invalid boolean');
      values[field]=kind==='bool'?!!value:value;
    }
    requireOK(pos===end);cursor=end;
    settings(values,!i);
    if(i){
      requireOK(lines.length&&lines.every(l=>l.length>=2),'Object '+i+' has no complete vector outline. Import stopped to avoid missing geometry.');
      objects.push({name,lines,values});
    }
  }
  requireOK(cursor===data.length,'Trailing DAT data');
  const bounds=extent(objects.flatMap(o=>o.lines));
  return {objects,job,bounds,ignored};
}

export function asSVG(decoded){
  const {left,top,width,height}=decoded.bounds;
  const w=width+2,h=height+2;
  const paths=decoded.objects.flatMap(o=>o.lines.map(line=>{
    const d=line.map(([x,y],i)=>(i?'L':'M')+(x-left+1).toFixed(6)+' '+(top-y+1).toFixed(6)).join('');
    return '<path d="'+d+'"/>';
  }));
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'mm" height="'+h+'mm" viewBox="0 0 '+w+' '+h+'" fill="none" stroke="black">'+paths.join('')+'</svg>';
  requireOK(Buffer.byteLength(svg)<=4194304,'Decoded drawing exceeds SVG import limit');
  return svg;
}
