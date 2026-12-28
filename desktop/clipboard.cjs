const {randomUUID}=require('node:crypto');
const FORMAT='LaserTool-artwork-clipboard';
const LIMIT=24*1024*1024;
const model=import('./ui/project.mjs');
const sourceKey=s=>JSON.stringify([s.name,s.format,s.text]);

// Keep original source text so clipboard geometry follows the same bounded
// import/preview pipeline as a portable study. Never trust pasted polylines.
async function captureSelection(active,payload){
  const {validateProject}=await model;
  if(!active)throw new Error('Import artwork before copying.');
  const layout=validateProject(payload?.layout,active.doc),indices=payload?.selected;
  if(!Array.isArray(indices)||!indices.length||indices.length>2000||new Set(indices).size!==indices.length||indices.some(i=>!Number.isInteger(i)||!layout.groups[i]))throw new Error('Select artwork to copy.');
  const groups=indices.map(i=>layout.groups[i]);
  const layers=layout.layers.filter(l=>groups.some(g=>g.layerId===l.id));
  if(layers.some(l=>!l.visible||l.locked))throw new Error('Show and unlock artwork before copying.');
  // Copy artwork only: an observation is evidence for its original sample, not a pasted copy.
  const {experiment,...artworkLayout}=layout;
  const text=JSON.stringify({format:FORMAT,version:1,sources:active.sources,layout:{...artworkLayout,version:5,layers,groups}});
  if(Buffer.byteLength(text)>LIMIT)throw new Error('Copied artwork exceeds the 24 MiB limit.');
  return {text,count:groups.length};
}

async function pasteSelection(text,active,currentLayout,parse,pasteMode){
  const {validateProject,newLayer}=await model;
  if(typeof text!=='string'||Buffer.byteLength(text)>LIMIT)throw new Error('Clipboard exceeds the 24 MiB limit.');
  let saved;try{saved=JSON.parse(text);}catch{throw new Error('Copy artwork in LaserTool before pasting.');}
  if(saved?.format!==FORMAT||saved.version!==1||!Array.isArray(saved.sources)||saved.sources.length>32)throw new Error('Copy artwork in LaserTool before pasting.');
  const copiedDoc=saved.sources.length?await parse(saved.sources):{paths:[]},copied=validateProject(saved.layout,copiedDoc);
  if(!copied.groups.length)throw new Error('Clipboard contains no artwork.');
  if(copied.layers.some(l=>!l.visible||l.locked))throw new Error('Clipboard contains hidden or locked artwork.');
  const before=active?validateProject(currentLayout,active.doc):validateProject({version:4,layers:[newLayer('Artwork')],groups:[],placement:{mode:'relative',anchor:'bottom-left',x:10,y:10},stock:{enabled:true,x:0,y:0,width:400,height:400}},{paths:[]});
  if(before.groups.length+copied.groups.length>2000)throw new Error('Paste exceeds the 2,000 part limit.');
  const sources=active?[...active.sources]:[],remap=new Map();
  let sourceOffset=0,total=active?.doc.paths.length||0;
  // Match complete source texts, not filenames or clipboard-supplied hashes.
  // Repeated pastes reuse geometry and cannot exhaust the source limit.
  const counts=new Map();
  const count=async s=>{const key=sourceKey(s);if(!counts.has(key))counts.set(key,(await parse([s])).paths.length);return counts.get(key);};
  const used=new Set(copied.groups.flatMap(g=>g.items.map(i=>i.index)));
  for(const source of saved.sources){
    const length=await count(source);
    if(Array.from({length},(_,i)=>sourceOffset+i).some(i=>used.has(i))){
      const found=sources.findIndex(s=>sourceKey(s)===sourceKey(source));
      let targetOffset=total;
      if(found<0){sources.push(source);total+=length;}
      else{targetOffset=0;for(const s of sources.slice(0,found))targetOffset+=await count(s);}
      for(let i=0;i<length;i++)remap.set(sourceOffset+i,targetOffset+i);
    }
    sourceOffset+=length;
  }
  const doc=sources.length?await parse(sources):{paths:[],warnings:[]},layers=active?[...before.layers]:[],layerMap=new Map();
  for(const l of copied.layers){
    if(!copied.groups.some(g=>g.layerId===l.id))continue;
    const existing=layers.find(candidate=>candidate.id===l.id&&JSON.stringify(candidate)===JSON.stringify(l));
    if(existing)layerMap.set(l.id,existing.id);
    else{const next={...l,id:randomUUID()};layerMap.set(l.id,next.id);layers.push(next);}
  }
  // Offset from the copied placement; repeated pastes cascade while preserving
  // spacing within the selection. Undo then paste reuses the vacated placement.
  const occupied=new Set();
  for(const g of before.groups)for(const c of copied.groups){const dx=g.dx-c.dx,dy=g.dy-c.dy;if(g.layerId===layerMap.get(c.layerId)&&Math.abs(dx-dy)<1e-7&&Math.abs(dx/10-Math.round(dx/10))<1e-7)occupied.add(Math.round(dx/10));}
  let step=1;while(occupied.has(step))step++;
  const shift=pasteMode?0:step*10;
  const groups=copied.groups.map(g=>({...g,id:randomUUID(),dx:g.dx+shift,dy:g.dy+shift,layerId:layerMap.get(g.layerId),items:g.items.map(i=>({...i,index:i.draw?-1:remap.get(i.index)}))}));
  const layout=validateProject({...before,layers,groups:[...before.groups,...groups]},doc);
  return {sources,doc,layout,addedFrom:before.groups.length,addedLayerId:groups[0].layerId};
}
module.exports={captureSelection,pasteSelection};
