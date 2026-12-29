// Local coordinates follow the same bottom-left convention as sliceMap.
export function section({config,depth,fraction,mapper},axis,index){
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
  return {wanted,actual}
 })
 return {samples,max,error,span,offset,missing,unit:mapper?'µm':'passes'}
}

export function installSection($){
 const panel=$('reliefSections'),axis=$('sectionAxis'),slider=$('sectionPosition')
 let current,lastSourceId
 function draw(){
  if(!current||!panel.open)return
  const dir=axis.value, other=dir==='X'?'Y':'X'
  const {samples,max,error,span,offset,missing,unit}=section(current,dir,slider.valueAsNumber)
  const canvas=$('sectionPlot'),ctx=canvas.getContext('2d')
  const step=700/samples.length, y=v=>22+120*v/max
  ctx.fillStyle='#13222f';ctx.fillRect(0,0,760,174)
  ctx.font='14px sans-serif';ctx.fillStyle='#dae5ee'
  ctx.fillText('0',6,26);ctx.fillText(String(+max.toPrecision(4)),5,146,47)
  ctx.fillText(dir+' 0 mm',54,165);ctx.textAlign='right';ctx.fillText(span.toFixed(3)+' mm',754,165)
  ctx.textAlign='left';ctx.fillStyle='#64798a';ctx.fillRect(54,22,700,1);ctx.fillRect(54,142,700,1)
  samples.forEach((s,i)=>{if(!s){ctx.fillStyle='#414956';ctx.fillRect(54+i*step,22,step,120)}})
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
  $('sectionReadout').textContent=other+' = '+offset.toFixed(3)+' mm · '+(missing===samples.length?'No surface here':'Max difference '+error.toFixed(3)+' '+unit)+' · '+missing+' of '+samples.length+' samples absent'
 }
 function range(center){
  if(!current)return
  const n=axis.value==='X'?current.config.rows:current.config.cols
  const pos=center ? .5 : (slider.valueAsNumber+.5)/(Number(slider.max)+1)
  slider.max=n-1;slider.value=Math.floor(pos*n);slider.disabled=n===1
  draw()
 }
 panel.oninput=e=>{e.stopPropagation();if(e.target===axis)range(true);else draw()}
 panel.ontoggle=draw
 return model=>{
  const reset=model&&model.sourceId!==lastSourceId
  if(model)lastSourceId=model.sourceId
  current=model;panel.hidden=!model
  if(model)range(reset)
 }
}
