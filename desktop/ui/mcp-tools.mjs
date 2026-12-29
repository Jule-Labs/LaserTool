// Shared by the offline CLI and the opt-in editor bridge. No transport authority.
import {snapshotRecipe,compareRecipe,applyRecipe} from './variants.mjs'
import {prepareImage} from './study-image.mjs'
import {newLayer,emptyOperation,validateProject,freshId,rotateGroups,worldPoint} from './project.mjs'
import {groupBounds,translate} from './layout.mjs'
import {geometry} from './draw-geometry.mjs'
import {shapeDefaults} from './draw-panel.mjs'
import {setCut} from './kerf.mjs'
import {arrangeOnBed} from './packing.mjs'

const str={type:'string',minLength:1,maxLength:80},num={type:'number'},bool={type:'boolean'}
const choice=(...values)=>({type:'string',enum:values})
const obj=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false})
const list=(items,maxItems)=>({type:'array',items,minItems:1,maxItems})
const xy=obj({x:num,y:num},['x','y'])
const node=obj({x:num,y:num,in:xy,out:xy},['x','y'])
const shape=obj({
 kind:choice('Rectangle','Ellipse','Line','Path','Text','Arc'),x:num,y:num,width:num,height:num,
 length:num,angle:num,radius:num,start:num,sweep:num,text:{...str,maxLength:500},
 font:choice('inter','roboto-slab','ibm-plex-mono'),bold:bool,italic:bool,tracking:num,
 nodes:list(node,512),closed:bool
},['kind'])
const repeat=obj({count:num,seconds:num,air:bool},['count','seconds','air'])
const catalog=[]
function tool(name,description,props={},required=[],access='read'){
 const guarded=access!=='read'
 catalog.push({access,name,description,inputSchema:obj(guarded?{revision:{...str,description:'Current revision from inspect_study'},...props}:props,guarded?['revision',...required]:required),
  annotations:{readOnlyHint:!guarded,destructiveHint:access==='edit',openWorldHint:false}})
}
tool('inspect_study','Read current revision, machine field, placement, stock, layer operations and up to 100 groups. Distances in mm.',{offset:num})
tool('inspect_outline','Read up to 500 world-space points from one outline. Indices start at zero.',{group:str,outline:num,offset:num},['group'])
tool('preview_job','Plan offline. Return plan ID, bounds, nominal timings, diagnostics and up to 50 paths in execution order. Supply variant to simulate a saved vector recipe without applying it.',{offset:num,variant:str})
tool('audit_job','Compare the linear vector export to the offline simulator. No device access.')
tool('add_layer','Add an excluded layer. Returns its ID.',{name:str},['name'],'edit')
tool('draw','Add editable shapes to a layer by ID. Rectangle XY is lower left, ellipse XY is center. Specify width/height, Line length/angle, Arc radius/start/sweep or Text text/height. Path nodes use absolute in/out control points.',{layer:str,shapes:list(shape,50)},['layer','shapes'],'edit')
tool('transform','Rotate selected groups together about their bounds center, then translate by dx,dy in mm.',{groups:list(str,100),degrees:num,dx:num,dy:num},['groups'],'edit')
tool('arrange','Shelf-pack selected groups on rectangular stock with kerf padding. Other groups stay fixed. Check part/hole relationships.',{groups:list(str,100),gap:num,margin:num,rotate:bool},['groups','gap','margin'],'edit')
tool('set_operation','Replace the layer operation. Speed in mm/min, power in percent, full kerf and tab width in mm. Omitted options reset to defaults. Include controls offline planning.',{
 layer:str,kind:choice('cut','score','fill'),speed:num,power:num,include:bool,passes:num,airAssist:bool,interval:num,scanAngle:num,overscan:num,
 kerf:num,side:choice('auto','reverse','inside','outside'),reverseCut:bool,
 tabs:obj({count:num,width:num,positions:list(num,64)},['count','width'])
},['layer','kind','speed','power','include'],'edit')
tool('set_repeat','Set whole-program runs or supply layer ID for layer runs. Delay in seconds between runs. Optional layer-only air sweep in mm/min.',{layer:str,...repeat.properties,sweep:num},repeat.required,'edit')
tool('save_variant','Capture current vector operation settings and repeats under a new name. Output flags and raster settings are independent.',{name:str},['name'],'edit')
tool('apply_variant','Restore a named vector recipe after checking layer identities. Preview it first with preview_job.',{name:str},['name'],'edit')
tool('place_raster','Move the existing embedded raster in mm and explicitly set its output. Retains the processed pixels, speed and scan calibration.',{x:num,y:num,enabled:bool},['x','y','enabled'],'edit')
tool('create_handoff','Publish one editable workshop job in the configured workspace after preview. No overwrite or execution. Only use a shared workspace when the user requests delivery.',{title:str,note:{type:'string',maxLength:500},planId:str},['title','planId'],'file')
tool('open_study','Replace headless session from a workspace .ltstudy, .svg or .dxf file. Imported artwork starts with output excluded.',{file:str},['file'],'open')
tool('save_study','Write a new .ltstudy in the workspace. Never overwrites.',{file:str},['file'],'file')
tool('export_job','Write a new offline .nc, .svg or .json plan in the workspace. For .nc supply the reviewed plan ID from preview_job.',{file:str,planId:str,arcs:bool},['file'],'file')

export function tools(mode){
 return catalog.filter(t=>mode==='headless'||t.access==='read'||(mode==='edit'&&t.access==='edit')).map(({access,...spec})=>spec)
}
function validate(s,v,path){
 const fail=()=>{throw Error('Invalid '+path)}
 if(s.type==='object'){
  if(!v||typeof v!=='object'||Array.isArray(v))fail()
  for(const key of s.required)if(!Object.hasOwn(v,key))throw Error('Missing '+path+'.'+key)
  for(const [k,value] of Object.entries(v)){
   if(!Object.hasOwn(s.properties,k))throw Error('Unknown field '+path+'.'+k)
   validate(s.properties[k],value,path+'.'+k)
  }
 }else if(s.type==='array'){
  if(!Array.isArray(v)||v.length<s.minItems||v.length>s.maxItems)fail()
  v.forEach((value,i)=>validate(s.items,value,path+'['+i+']'))
 }else if(typeof v!==s.type||(s.enum&&!s.enum.includes(v))||
  (s.type==='number'&&!Number.isFinite(v))||(s.type==='string'&&(!v.trim()||v.length>s.maxLength)))fail()
}
export function checkTool(mode,name,args,revision){
 const spec=tools(mode).find(t=>t.name===name)
 if(!spec)throw Error('Tool unavailable in this session.')
 validate(spec.inputSchema,args,name)
 if(!spec.annotations.readOnlyHint&&args.revision!==revision)throw Error('Study changed. Call inspect_study again.')
 return !spec.annotations.readOnlyHint
}
function page(n=0){
 if(!Number.isSafeInteger(n)||n<0)throw Error('Expected a non-negative integer index.')
 return n
}
export function inspect({layout,doc,profile,revision},a){
 const offset=page(a.offset)
 if(a.group){
  const g=layout.groups.find(g=>g.id===a.group),item=g?.items[page(a.outline)]
  if(!item)throw Error('Unknown group or outline.')
  const p=item.draw||doc.paths[item.index]
  return {revision,closed:p.closed,count:p.points.length,offset,points:p.points.slice(offset,offset+500).map(q=>worldPoint(q,g,item))}
 }
 const {id,name,kind,field}=profile
 return {revision,variants:(layout.variants||[]).map(v=>v.name),units:'mm',machine:{id,name,kind,field},stock:layout.stock,placement:layout.placement,repeat:layout.repeat,
  image:layout.image&&{enabled:layout.image.enabled,rows:layout.image.rows,cols:layout.image.cols,config:layout.image.config},
  layers:layout.layers.map(({id,name,color,locked,visible,include,operation,repeat})=>({id,name,color,locked,visible,include,operation,repeat})),
  count:layout.groups.length,offset,groups:layout.groups.slice(offset,offset+100).map(g=>({id:g.id,name:g.name,layer:g.layerId,kind:g.shape?.kind,
   locked:!!g.locked,hidden:!!g.hidden,construction:!!g.construction,outlines:g.items.length,bounds:groupBounds(doc,[g])}))}
}
export function recipe(layout,name){
 const variant=layout.variants?.find(v=>v.name===name)
 if(!variant)throw Error('Unknown recipe. Check inspect_study for available variants.')
 const differences=compareRecipe(layout,variant)
 const draft=structuredClone(layout)
 applyRecipe(draft,variant)
 return {draft,differences}
}
export function summarize(result,revision,a){
 const {id,stats,diagnostics,reviewBounds,rehearsalAllowed,imageSummary}=result
 const offset=page(a.offset)
 return {revision,planId:id,stats,reviewBounds,rehearsalAllowed,diagnosticCount:diagnostics.length,diagnostics:diagnostics.slice(0,100),
  image:imageSummary&&{scans:imageSummary.scans,seconds:imageSummary.seconds},pathCount:result.paths.length,offset,
  paths:result.paths.slice(offset,offset+50).map(({kind,layerId,pass,points,programRun,layerRun,cooling,tab,powered})=>
   ({kind,layerId,pass,programRun,layerRun,cooling,tab,powered,points:points.length,start:points[0],end:points.at(-1)}))}
}
function drawing(spec,layerId){
 const rules={Line:['x','y','length','angle'],Rectangle:['x','y','width','height'],Ellipse:['x','y','width','height'],
  Text:['x','y','height','text','font','bold','italic','tracking'],Path:['nodes','closed'],Arc:['x','y','radius','start','sweep']}
 const keys=rules[spec.kind]
 for(const key of Object.keys(spec))if(key!=='kind'&&!keys.includes(key))throw Error('Unexpected '+key+' for '+spec.kind)
 for(const key of keys)if(!['angle','font','bold','italic','tracking','closed'].includes(key)&&spec[key]===undefined)throw Error('Missing '+key)
 for(const key of ['width','height','length','radius'])if(spec[key]!==undefined&&spec[key]<=0)throw Error('Use positive dimensions.')
 if(spec.kind==='Text'&&spec.height>415)throw Error('Text height exceeds the field.')
 const shape={...shapeDefaults(spec.kind,{x:0,y:0}),closed:false,...spec}
 const items=geometry(shape).map(draw=>({draw,index:-1,dx:0,dy:0,matrix:[1,0,0,1]}))
 return {id:freshId(),name:spec.kind,layerId,shape,items,dx:0,dy:0,repairTolerance:0}
}
export function change(state,name,a){
 const {doc,profile}=state,layout=structuredClone(state.layout)
 const unlocked=id=>{
  const l=layout.layers.find(l=>l.id===id)
  if(!l||l.locked||!l.visible)throw Error('Choose a visible unlocked layer.')
  return l
 }
 const ids=[]
 if(name==='save_variant'){
  const v=snapshotRecipe(layout,a.name)
  layout.variants=[...(layout.variants||[]),v]
 }else if(name==='apply_variant'){
  for(const l of layout.layers)if(l.locked)throw Error('Unlock layers before applying a recipe.')
  return {layout:validateProject(recipe(layout,a.name).draft,doc),ids}
 }else if(name==='place_raster'){
  const image=layout.image
  if(!image)throw Error('Embed an image in the study first.')
  Object.assign(image.config,{x:a.x,y:a.y})
  image.enabled=a.enabled
  prepareImage(layout,profile)
 }else if(name==='add_layer'){
  const l=newLayer(a.name,layout.layers.length)
  l.include=false;layout.layers.push(l);ids.push(l.id)
 }else if(name==='draw'){
  unlocked(a.layer)
  let total=0
  for(const spec of a.shapes){
   const g=drawing(spec,a.layer)
   for(const item of g.items)total+=item.draw.points.length
   if(total>250000)throw Error('Draw fewer points.')
   layout.groups.push(g);ids.push(g.id)
  }
 }else if(name==='set_operation'){
  const l=unlocked(a.layer),op=emptyOperation()
  for(const k of ['kind','speed','power','passes','airAssist','interval','scanAngle','overscan','tabs'])if(a[k]!==undefined)op[k]=a[k]
  if(op.kind!=='cut'&&['tabs','side','kerf','reverseCut'].some(k=>k in a))throw Error('Cut options require cut operation.')
  if(op.kind!=='fill'&&['interval','scanAngle','overscan'].some(k=>k in a))throw Error('Scan options require fill operation.')
  setCut(op,a.side||'auto',a.kerf??0,a.reverseCut??false)
  l.operation=op;l.include=a.include
 }else if(name==='set_repeat'){
  if(!a.layer&&a.sweep!==undefined)throw Error('Sweeps require a layer.')
  const {count,seconds,air,sweep}=a
  const target=a.layer?unlocked(a.layer):layout
  target.repeat={count,seconds,air,sweep}
 }else if(name==='transform'||name==='arrange'){
  const groups=layout.groups.filter(g=>a.groups.includes(g.id))
  if(groups.length!==a.groups.length)throw Error('Unknown or duplicate group.')
  for(const g of groups){
   unlocked(g.layerId)
   if(g.hidden||g.locked)throw Error('Group is locked or hidden.')
  }
  if(name==='transform'){
   const b=groupBounds(doc,groups)
   rotateGroups(groups,a.degrees??0,{x:(b.minX+b.maxX)/2,y:(b.minY+b.maxY)/2})
   translate(groups,a.dx??0,a.dy??0)
  }else{
   if(layout.image||layout.stock.outline)throw Error('Use the desktop nesting editor for this job.')
   const bed=layout.stock.enabled?layout.stock:profile.field
   const placed=arrangeOnBed(doc,groups,bed,{margin:a.margin,gap:a.gap,allowRotation:a.rotate,
    obstacles:layout.groups.filter(g=>!groups.includes(g)),padding:g=>Math.abs(layout.layers.find(l=>l.id===g.layerId).operation.kerf)/2})
   translate(placed,bed.x||0,bed.y||0)
   placed.forEach((p,i)=>Object.assign(groups[i],p))
  }
  ids.push(...a.groups)
 }else throw Error('Unsupported edit.')
 return {layout:validateProject(layout,doc),ids}
}
