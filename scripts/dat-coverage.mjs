// Local audit. Summarize field names and counts without dumping job values.
import {openSync, fstatSync, readFileSync, closeSync} from 'node:fs';
import {archive, compare} from '../desktop/dat-lab.mjs';
import {decodeDAT} from '../desktop/miyachi.mjs';
import {opcodeName, decodeVectors} from '../desktop/dat-vectors.mjs';

const paths=process.argv.slice(2);
if(!paths.length)throw Error('Provide one or more local DAT or JOB files.');
const counts={files:paths.length,exactCopies:0,editableOutlines:0,editableWithFills:0,
  properties:0,raw:0,vectors:0};
const classes=new Map(),instructions=new Map(),fields=new Set(),raw=new Set(),issues=[];
function add(map,key){map.set(key,(map.get(key)??0)+1)}
function read(path){
  const fd=openSync(path,'r');
  try{
    const stat=fstatSync(fd);
    if(!stat.isFile()||stat.size>10*1024*1024)throw Error('Expected regular file up to 10 MiB.');
    return readFileSync(fd);
  }finally{closeSync(fd)}
}
for(const [i,path] of paths.entries()){
  let data,file;
  try{
    data=read(path);
    file=archive('input',data);
  }catch{
    issues.push({input:i+1,stage:'container or byte preservation'});
    process.exitCode=1;
    continue;
  }
  counts.exactCopies++;
  const {summary,rows}=compare(file);
  for(const key of ['properties','raw','vectors'])counts[key]+=summary.a.coverage[key];
  for(const [index,record] of file.model.records.entries()){
    const name=record.type.split('.').at(-1);
    add(classes,name);
    for(const [j,p] of record.properties.entries()){
      const field=JSON.stringify([name,p.group,p.key]);
      fields.add(field);
      if(rows[index][j].a.raw)raw.add(field);
      if(!rows[index][j].a.vector)continue;
      const bounds=name==='LECVector' && p.bytes.length>=48 &&
        decodeVectors(p.bytes.subarray(0,48),true)[0].bounds;
      for(let pos=0;pos<p.bytes.length;pos+=12){
        const op=p.bytes.readFloatLE(pos);
        const label=bounds&&pos<48?'Bounds':opcodeName(op);
        add(instructions,label==='Unknown'?'Unknown':op+' '+label);
      }
    }
  }
  for(const nativeFill of [false,true]){
    const stage=nativeFill?'editableWithFills':'editableOutlines';
    try{decodeDAT(data,{nativeFill});counts[stage]++}
    catch{issues.push({input:i+1,stage})}
  }
}
console.log(JSON.stringify({...counts,distinctRecordGroupKeys:fields.size,rawFields:[...raw].sort().map(k=>JSON.parse(k)),
  classes:Object.fromEntries(classes),instructions:Object.fromEntries(instructions),issues},null,2));
