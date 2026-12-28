import {emptyOperation,newLayer,validateProject} from './project.mjs';
import {validateOperation} from './materials.mjs';
export function numberList(text,name,{min=0,max=100000,integer=false}={}){
 if(typeof text!=='string'||!text.trim()||text.length>500)throw new Error(`Enter ${name} as comma-separated values.`);
 const values=text.split(',').map(v=>v.trim());if(values.some(v=>!v))throw new Error(`Enter every ${name} value.`);
 const numbers=values.map(Number);if(numbers.length>7||new Set(numbers).size!==numbers.length||numbers.some(n=>!Number.isFinite(n)||n<min||n>max||integer&&!Number.isInteger(n)))throw new Error(`${name}: use 1–7 distinct ${integer?'integer ':''}values from ${min} to ${max}.`);return numbers;
}
const round=n=>Number(n.toFixed(6));
// Produces ordinary SVG source plus ordinary layer/group settings. No transport path.
export function generateMaterialTest(spec,bed={width:400,height:400}){
 const width=bed.width,height=Math.min(400,bed.height);
 if(!spec||!['grid','slots'].includes(spec.kind)||typeof spec.title!=='string'||!spec.title.trim()||spec.title.length>80||typeof spec.material!=='string'||spec.material.length>80)throw new Error('Enter a title and a valid test type.');
 for(const key of ['thickness','measuredThickness'])if(!(spec[key]===null||Number.isFinite(spec[key])&&spec[key]>0&&spec[key]<=100))throw new Error('Material thickness must be between 0 and 100 mm.');
 const gap=spec.gap,size=spec.size;if(!Number.isFinite(gap)||gap<2||gap>50||!Number.isFinite(size)||size<5||size>50)throw new Error('Use sample size 5–50 mm and gap 2–50 mm.');
 const base=validateOperation(spec.operation);if(!['cut','score','fill'].includes(base.kind)||base.speed===null||base.power===null)throw new Error('Enter operation, speed and power explicitly.');
 const samples=[],layers=[],groups=[],shapes=[];
 function sample(label,description,operation,points){
  const index=samples.length,id=`test-${index+1}`,layer=newLayer(label,index,`test-layer-${index+1}`);layer.operation=validateOperation(operation);layers.push(layer);
  groups.push({id,layerId:layer.id,name:label,repairTolerance:0,dx:0,dy:0,items:[{index,dx:0,dy:0,matrix:[1,0,0,1]}]});
  samples.push({id,groupId:id,layerId:layer.id,label,description,result:null});shapes.push(points.map(p=>({x:round(p.x),y:round(p.y)})));
 }
 if(spec.kind==='grid'){
  const axes=[['speed',numberList(spec.speeds,'Speeds',{min:.01})],['power',numberList(spec.powers,'Powers',{max:100})],['passes',numberList(spec.passes,'Pass counts',{min:1,max:100,integer:true})]];
  const varying=axes.filter(([,v])=>v.length>1);if(varying.length>2)throw new Error('Vary at most two parameters per grid; keep the third to one value.');
  const x=varying[0]||axes[0],y=varying[1]||axes.find(a=>a!==x);const fixed=Object.fromEntries(axes.map(([key,v])=>[key,v[0]]));
  for(let row=0;row<y[1].length;row++)for(let col=0;col<x[1].length;col++){
   const op={...base,...fixed,[x[0]]:x[1][col],[y[0]]:y[1][row]},left=10+col*(size+gap),bottom=10+row*(size+gap),label=`${String.fromCharCode(65+row)}${col+1}`;
   sample(`${label} · ${op.speed} / ${op.power}% / ${op.passes}x`,`${label}: ${op.speed} mm/min, ${op.power}% power, ${op.passes} passes. Rows start at the bottom; columns start at the left.`,op,[{x:left,y:bottom},{x:left+size,y:bottom},{x:left+size,y:bottom+size},{x:left,y:bottom+size}]);
  }
 }else{
  if(base.kind!=='cut'||spec.measuredThickness===null)throw new Error('Slot coupons require Cutting and measured sheet thickness.');
  const clearances=numberList(spec.clearances,'Slot clearances',{min:-2,max:2}),kerfs=numberList(spec.kerfs,'Full kerf widths',{min:-5,max:5});
  const widths=clearances.map(n=>round(spec.measuredThickness+n));if(widths.some(w=>w<.2||w>20))throw new Error('Every slot must be 0.2–20 mm wide after adding clearance to measured thickness.');
  const pitch=Math.max(...widths)+5,width=5+pitch*widths.length,height=20;
  kerfs.forEach((kerf,row)=>{
   const x=10,y=10+row*(height+gap),points=[{x,y},{x:x+width,y},{x:x+width,y:y+height}];
   for(let i=widths.length-1;i>=0;i--){const left=x+5+i*pitch;points.push({x:left+widths[i],y:y+height},{x:left+widths[i],y:y+height-10},{x:left,y:y+height-10},{x:left,y:y+height});}points.push({x,y:y+height});
   sample(`Coupon ${row+1} · kerf ${kerf} mm`,`Slots left→right: ${widths.join(', ')} mm. Clearances: ${clearances.join(', ')} mm relative to measured ${spec.measuredThickness} mm sheet. Full kerf width ${kerf} mm. Try the actual sheet edge in each slot.`,{...base,kerf},points);
  });
 }
 const flat=shapes.flat(),maxX=Math.max(...flat.map(p=>p.x)),maxY=Math.max(...flat.map(p=>p.y));if(maxX>width-10||maxY>height-10)throw new Error('Test exceeds the '+width+' × '+height+' mm sheet with 10 mm margin; reduce size, values or gap.');
 // SVG Y runs downward; preserve the documented bottom-left sample map in the editor.
 const source={name:'material-test.svg',format:'svg',text:`<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}">${shapes.map(points=>`<path d="M${points.map(p=>`${p.x} ${round(height-p.y)}`).join(' L')} Z"/>`).join('')}</svg>`};
 const doc={paths:shapes.map(points=>({points:[...points,points[0]]}))};
 const layout=validateProject({version:6,layers,groups,placement:{mode:'relative',anchor:'bottom-left',x:10,y:10},stock:{enabled:true,x:0,y:0,width,height},experiment:{version:1,kind:spec.kind,title:spec.title.trim(),material:spec.material,thickness:spec.thickness,measuredThickness:spec.measuredThickness,createdOn:spec.createdOn,samples}},doc);
 return {sources:[source],layout,sampleCount:samples.length};
}
