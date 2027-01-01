import {makeProbe} from '../../desktop/lec-validation.mjs';
import {encodeDAT} from '../../desktop/miyachi.mjs';
import {newProject} from '../../desktop/ui/project.mjs';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';

const square = {paths:[{layer:'Square',closed:true,points:[
  {x:0,y:0},{x:20,y:0},{x:20,y:20},{x:0,y:20}
]}]};
const layout = newProject(square,{groups:[{dx:2,dy:3,items:[{index:0,dx:0,dy:0}]}]});
for(const managed of [false,true]){
  const data=managed?makeProbe():encodeDAT(square,layout,null,null,{managed});
  writeFileSync(join(process.argv[2],'final-'+managed+'.dat'),data,{flag:'wx'});
}
layout.layers[0].miyachi={'Profiles.PowerReset.5':true,'Profiles.UseVariablePolydelay.4':true};
for(const managed of [false,true]){
  const data=encodeDAT(square,layout,null,null,{managed,fieldUnits:true,scale:590});
  writeFileSync(join(process.argv[2],'field-'+managed+'.dat'),data,{flag:'wx'});
}

const paths = [
  {layer:'Horizontal',closed:false,points:[{x:0,y:0},{x:30,y:0}]},
  {layer:'Vertical',closed:false,points:[{x:10,y:15},{x:10,y:5}]},
  {layer:'Ring',closed:true,points:Array.from({length:96},(_,i)=>({
    x:20+4*Math.cos(i*Math.PI/48), y:10+4*Math.sin(i*Math.PI/48)
  }))},
  {layer:'Ring',closed:false,points:[{x:18,y:8},{x:21,y:11}]},
];
const doc={paths};
const study=newProject(doc,{groups:[{dx:0,dy:0,items:paths.map((_,index)=>({index,dx:0,dy:0}))}]});
for(const managed of [false,true]){
  const data=encodeDAT(doc,study,null,null,{managed});
  writeFileSync(join(process.argv[2],'mixed-'+managed+'.dat'),data,{flag:'wx'});
}
