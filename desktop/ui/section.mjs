// Local coordinates follow the same bottom-left convention as sliceMap.
export function section({config,depth,fraction,mapper,stacked},axis,index){
 const {width,height,rows,cols,levels}=config
 const horizontal=axis==='X', n=horizontal?cols:rows, count=horizontal?rows:cols
 const span=horizontal?width:height, offset=(index+.5)*(horizontal?height:width)/count
 const target=mapper?.target??levels
 let max=target,error=0,missing=0
 const samples=Array.from({length:n},(_,j)=>{
  const i=horizontal?(rows-1-index)*cols+j:(rows-1-j)*cols+index
  const value=fraction(i)
  if(value===null){missing++;return null}
  const wanted=value*target, actual=mapper?mapper.rows[depth[i]].mean:depth[i]
  max=Math.max(max,actual)
  error=Math.max(error,Math.abs(wanted-actual))
  return stacked?.[i]?{wanted,actual,stacked:true}:{wanted,actual}
 })
 return {samples,max,error,span,offset,missing,unit:mapper?'µm':'passes'}
}

export function sectionCSV(profile,axis,datum,sign){
 const {samples,unit,span,offset}=profile,u=unit==='µm'?'um':'passes'
 const lines=['x_mm,y_mm,target_'+u+',planned_'+u+',error_'+u+',stacked,datum_below_top_'+u+',down_sign']
 samples.forEach((s,i)=>{
  const p=(i+.5)*span/samples.length
  const xy=axis==='X'?[p,offset]:[offset,p]
  const values=s?[sign*(s.wanted-datum),sign*(s.actual-datum),sign*(s.actual-s.wanted)]:[null,null,null]
  lines.push([...xy,...values,Number(!!s?.stacked),datum,sign].map(n=>n===null?'':+n.toPrecision(12)).join(','))
 })
 return lines.join('\n')+'\n'
}

export function installSection($){
 const panel=$('reliefSections'),axis=$('sectionAxis'),slider=$('sectionPosition')
 const datum=$('sectionDatum'),cursor=$('sectionCursor'),plot=$('sectionPlot')
 let current,lastSourceId,lastUnit,view
 const fmt=n=>String(+n.toFixed(4))
 function draw(){
  if(!current||!panel.open)return
  const dir=axis.value, other=dir==='X'?'Y':'X'
  const profile=section(current,dir,slider.valueAsNumber)
  const {samples,max,error,span,offset,missing,unit}=profile
  $('sectionSaved').textContent=''
  if(unit!==lastUnit){datum.value=0;lastUnit=unit}
  $('sectionUnit').textContent=unit
  datum.max=current.mapper?.target??current.config.levels
  const zero=datum.valueAsNumber,sign=Number($('sectionSign').value)
  const value=n=>fmt(sign*(n-zero))
  const valid=Number.isFinite(zero)&&datum.checkValidity()
  $('sectionSave').disabled=$('sectionCSV').disabled=!valid
  view=null
  if(!valid){
   $('sectionReadout').textContent='Enter a reference from 0 to '+datum.max+' '+unit+'.'
   plot.getContext('2d').clearRect(0,0,760,174)
   $('sectionPoint').textContent=''
   return
  }
  const canvas=$('sectionPlot'),ctx=canvas.getContext('2d')
  const step=700/samples.length, y=v=>22+120*v/max
  ctx.fillStyle='#13222f';ctx.fillRect(0,0,760,174)
  ctx.font='14px sans-serif';ctx.fillStyle='#dae5ee'
  ctx.fillText(value(0),5,26,47);ctx.fillText(value(max),5,146,47)
  ctx.fillText(dir+' 0 mm',54,165);ctx.textAlign='right';ctx.fillText(span.toFixed(3)+' mm',754,165)
  ctx.textAlign='left';ctx.fillStyle='#64798a';ctx.fillRect(54,22,700,1);ctx.fillRect(54,142,700,1)
  samples.forEach((s,i)=>{if(!s){ctx.fillStyle='#414956';ctx.fillRect(54+i*step,22,step,120)}})
  ctx.fillStyle='#ff84b5'
  samples.forEach((s,i)=>{if(s?.stacked)ctx.fillRect(54+i*step,9,Math.max(1,step),7)})
  ctx.fillStyle='#e3edf8';ctx.fillRect(54,y(zero),700,1)
  for(const key of ['actual','wanted']){
   ctx.strokeStyle=key==='actual'?'#53e4ce':'#ffc676'
   ctx.lineWidth=key==='actual'?3:1.6
   ctx.beginPath()
   samples.forEach((s,i)=>{
    if(!s)return
    const x=54+i*step,h=y(s[key])
    if(!samples[i-1])ctx.moveTo(x,h)
    if(key==='actual'){ctx.lineTo(x,h);ctx.lineTo(x+step,h)}
    else {ctx.lineTo(x+step/2,h);if(!samples[i+1])ctx.lineTo(x+step,h)}
   })
   ctx.stroke()
  }
  const i=cursor.valueAsNumber,s=samples[i]
  ctx.fillStyle='#fff';ctx.fillRect(54+(i+.5)*step,18,1,128)
  const point=dir+' = '+fmt((i+.5)*span/samples.length)+' mm · '+(s?'Target '+value(s.wanted)+' · planned '+value(s.actual)+' · Δ '+fmt(sign*(s.actual-s.wanted))+' '+unit+(s.stacked?' · multiple surfaces':''):'No surface')
  $('sectionPoint').textContent=point
  view={profile,dir,zero,sign,point}
  $('sectionReadout').textContent=other+' = '+offset.toFixed(3)+' mm · '+(missing===samples.length?'No surface here':'Max difference '+error.toFixed(3)+' '+unit)+' · '+missing+' of '+samples.length+' samples absent'
 }
 plot.onclick=e=>{
  const r=plot.getBoundingClientRect()
  cursor.value=Math.floor(((e.clientX-r.left)*760/r.width-54)/700*(Number(cursor.max)+1))
  draw()
 }
 async function save(png){
  if(!current||!view)return
  const snapshot=view
  const {profile,dir,zero,sign,point}=snapshot
  try{
   let data
   if(png){
    const sheet=document.createElement('canvas')
    sheet.width=1520;sheet.height=800
    const g=sheet.getContext('2d'),c=current.config
    g.fillStyle='white';g.fillRect(0,0,1520,800)
    g.fillStyle='#142332';g.font='bold 34px sans-serif'
    const line=(s,y)=>g.fillText(s,36,y,1448)
    line('LaserTool    /    Relief section    ·    '+current.name,52)
    g.font='25px sans-serif'
    line(fmt(c.width)+' × '+fmt(c.height)+' mm    ·    '+c.cols+' × '+c.rows+' cells    ·    '+c.levels+' levels    ·    '+(c.coupon||'Uncalibrated')+(current.invert?'    ·    Inverted':''),98)
    line(dir+' section    ·    '+$('sectionReadout').textContent,143)
    line('Reference '+fmt(zero)+' '+profile.unit+' below top    ·    '+(sign===1?'Positive down':'Positive up')+'    ·    Lower left origin',185)
    g.drawImage(plot,36,212,1448,332)
    line('Gold target    /    Teal plan    /    Gray void    /    Pink multiple surfaces    /    White reference and probe',585)
    line(point,631)
    line('Planned section only. Axes scaled independently. Verify against a separate coupon.',691)
    line('Measured at probe ___________________     Date _______________     Operator ___________________',759)
    const blob=await new Promise(resolve=>sheet.toBlob(resolve))
    data=new Uint8Array(await blob.arrayBuffer())
   }else data=sectionCSV(profile,dir,zero,sign)
   if(view!==snapshot)return
   const name=await window.laserTool.study(png?'section-sheet':'section-csv',data)
   if(name&&view===snapshot)$('sectionSaved').textContent='Saved '+name
  }catch(e){$('sectionSaved').textContent=e.message}
 }
 $('sectionSave').onclick=()=>save(true)
 $('sectionCSV').onclick=()=>save(false)
 function range(center){
  if(!current)return
  const n=axis.value==='X'?current.config.rows:current.config.cols
  const pos=center ? .5 : (slider.valueAsNumber+.5)/(Number(slider.max)+1)
  const count=axis.value==='X'?current.config.cols:current.config.rows
  const ratio=center ? .5 : (cursor.valueAsNumber+.5)/(Number(cursor.max)+1)
  cursor.max=count-1;cursor.value=Math.floor(ratio*count);cursor.disabled=count===1
  slider.max=n-1;slider.value=Math.floor(pos*n);slider.disabled=n===1
  draw()
 }
 panel.oninput=e=>{e.stopPropagation();if(e.target===axis)range(true);else draw()}
 panel.ontoggle=draw
 return model=>{
  const reset=model&&model.sourceId!==lastSourceId
  if(model)lastSourceId=model.sourceId
  if(reset)datum.value=0
  view=null;current=model;panel.hidden=!model
  if(model)range(reset)
 }
}
