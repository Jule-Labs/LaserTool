import {settings,planRaster,machineKey} from './raster.mjs'
import {stockPoints,containsRectangle} from './stock.mjs'

// Persist both the original and the reviewed cell grid. Reopening a job
// must not change its output because of a different image decoder.
export function studyImage(image){
 if(image===undefined)return {}
 const {source,cells,cols,rows,height,name,enabled,profile,binding}=image
 const config=settings(image.config)
 if(typeof name!=='string'||name.length>120||typeof enabled!=='boolean'||typeof profile!=='string'||profile.length>64||typeof binding!=='string'||binding.length>512||
    typeof source!=='string'||source.length>5600000||!source.length||typeof cells!=='string'||
    !Number.isInteger(cols)||!Number.isInteger(rows)||cols<=0||rows<=0||cols>16000||rows>16000||cols*rows>4000000||
    cells.length!==4*Math.ceil(cols*rows/3)||!Number.isFinite(height)||height<.01||height>415||
    cols!==Math.ceil(config.width/config.pitch)||rows!==Math.ceil(height/config.pitch))throw Error('Invalid study image.')
 if(!/^[A-Za-z0-9+/]+={0,2}$/.test(source)||!/^[A-Za-z0-9+/]+={0,2}$/.test(cells)||
    source.length%4!==0||Math.floor(cells.length*3/4)-(cells.endsWith('==')?2:cells.endsWith('=')?1:0)!==cols*rows)throw Error('Damaged study image.')
 return {image:{name,source,cells,cols,rows,height,config,enabled,profile,binding}}
}
function unpack(s){
 if(typeof Buffer!=='undefined')return new Uint8Array(Buffer.from(s,'base64'))
 return Uint8Array.fromBase64(s)
}
export function attachImage(file,plan){
 if(file.bytes.length>4194304)throw Error('Use an image up to 4 MiB inside a study. Larger files can use a standalone raster job.')
 return {name:file.name.slice(0,120),source:file.bytes.toBase64(),cells:plan.pixels.toBase64(),
  cols:plan.cols,rows:plan.rows,height:plan.height,config:plan.config,profile:plan.profile,binding:plan.binding,enabled:false}
}
export function imageJob(image){
 return {binding:image.binding,name:image.name,bytes:unpack(image.source),config:image.config}
}
export function prepareImage(layout,profile,emit=false){
 const image=layout.image
 if(!image?.enabled)return null
 if(profile.kind!=='grbl'||profile.id!==image.profile||image.binding!==machineKey(profile))throw Error('Choose the original GRBL profile or edit and update the study image for this machine.')
 if(layout.placement.mode!=='bed')throw Error('Mixed jobs require absolute bed placement. Choose Artwork bed coordinates in Preview.')
 if(layout.repeat?.count>1)throw Error('Set program runs to one for mixed jobs. Layer repeats apply to vectors only.')
 const {config:c,height,cols,rows,cells}=image
 const pixels=unpack(cells)
 const shift=c.bidirectional&&rows>1?c.offset:0
 if(layout.stock?.enabled&&!containsRectangle(stockPoints(layout.stock),c.x+Math.min(0,shift),c.y,c.width+Math.abs(shift),height))
  throw Error('Image or reverse shift extends beyond stock. Reposition the image or check the stock outline.')
 return planRaster({config:c,height,cols,rows,pixels},profile.field,emit)
}
export function combineProgram(raster,vector){
 if(!raster)return vector
 if(!raster.audit||!raster.code.endsWith('M5 S0\nM9\nM2\n')||!vector.includes('\nG21 G90 G94 G17\n')||
    vector.includes('\nG91\n')||!vector.endsWith('M5 S0\n'))throw Error('Incompatible program boundary.')
 return raster.code.slice(0,-3)+'(Vector operations follow)\n'+vector+'M2\n'
}
let cached=null
export function paintImage(ctx,screen,image){
 if(!image)return
 const {cols,rows,cells,config:c,height}=image
 if(!cached||cached.cells!==cells||cached.cols!==cols||cached.power!==c.power){
  const grid=document.createElement('canvas');grid.width=cols;grid.height=rows
  const g=grid.getContext('2d'),data=g.createImageData(cols,rows)
  const pixels=unpack(cells),peak=Math.round(c.power*10)
  if(pixels.length!==cols*rows)throw Error('Invalid image grid.')
  for(let i=0;i<pixels.length;i++){
   const v=255-(peak?Math.round(pixels[i]*peak/255)*255/peak:pixels[i])
   data.data.fill(v,i*4,i*4+3);data.data[i*4+3]=255
  }
  g.putImageData(data,0,0);cached={cells,cols,grid,power:c.power}
 }
 const a=screen({x:c.x,y:c.y+height}),b=screen({x:c.x+c.width,y:c.y})
 ctx.save()
 ctx.globalAlpha=image.enabled ? .9 : .35
 ctx.drawImage(cached.grid,a.x,a.y,b.x-a.x,b.y-a.y)
 ctx.strokeStyle=image.enabled?'#62e3bc':'#ffce87'
 ctx.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y)
 ctx.restore()
}
