import {createHash} from 'node:crypto';
import {encodeDAT} from './miyachi.mjs';
import {newProject} from './ui/project.mjs';

// Pin the exact managed, disabled final-true.dat fixture in lec-replay/marking.py.
// Any serializer change requires a fresh firmware replay and review.
export const probeName='LT2D16B2.dat';
export const probeHash='2d16b246b15b9edc9863453e4ee7ab8455a48a4d6441ca7ca8104a63403a1828';
export function verifyProbe(bytes){
  if(!Buffer.isBuffer(bytes)||createHash('sha256').update(bytes).digest('hex')!==probeHash)
    throw Error('Validation requires the unchanged LaserTool reference square. Recreate it before continuing.');
}
export function makeProbe(){
  const doc={paths:[{layer:'Square',closed:true,points:[
    {x:0,y:0},{x:20,y:0},{x:20,y:20},{x:0,y:20}
  ]}]};
  const layout=newProject(doc,{groups:[{dx:2,dy:3,items:[{index:0,dx:0,dy:0}]}]});
  const bytes=encodeDAT(doc,layout,null,null,{managed:true});
  verifyProbe(bytes);
  return bytes;
}

// Compare only what 4.2 reports. Matching a bounding box cannot prove path identity.
export function evaluateProbe(report,simulated){
  const differences=[];
  function check(field,expected,actual){
    if(expected!==actual)differences.push({field,expected,actual:actual??null});
  }
  check('Object count',1,report.objectCount);
  const obj=report.objects[0];
  if(obj){
    check('Vector graphic type',4,obj.type);
    check('Mark once',0,obj.strategy?.mode);
    for(const [i,label] of ['Left','Top','Right','Bottom'].entries())
      check(label,[-10000,10000,10000,-10000][i],obj.rect?.[i]);
    check('Centre X',0,obj.center?.[0]);
    check('Centre Y',0,obj.center?.[1]);
    check('Outline profiles',8,obj.profiles.length);
    for(let i=0;i<8;i++){
      const values=obj.profiles.find(p=>p.list===0&&p.slot===i)?.values;
      if(!values){check('Slot '+i,'readable',null);continue}
      for(const [key,value] of Object.entries(values))
        check('Slot '+i+' '+key,key==='markSpeed'?150:key==='jumpSpeed'?500:0,value);
    }
  }
  const conclusive=report.complete&&report.control==='released'&&report.load==='loaded into RAM';
  return {simulated,localSHA256:probeHash,remoteBytesVerified:false,
    outcome:!conclusive?'inconclusive':differences.length?'mismatch':'readback matched',
    differences,scope:'Raw object type, bounds, centre, mode and eight outline profiles only. Remote bytes, path identity, physical scale and emission safety remain unverified.'};
}
