// STL has no units. Only ratios enter the top projection. The user supplies width.
const maxFaces=200000
export function parseSTL(buffer){
 if(!(buffer instanceof ArrayBuffer)||buffer.byteLength>16000000)throw Error('Choose an STL up to 16 MB.')
 const view=new DataView(buffer)
 const n=view.byteLength>=84?view.getUint32(80,true):0
 let vertices
 if(n&&84+50*n===view.byteLength){
  if(n>maxFaces)throw Error('Reduce the mesh to 200,000 triangles.')
  vertices=new Float64Array(9*n)
  for(let i=0;i<n;i++)for(let j=0;j<9;j++)vertices[i*9+j]=view.getFloat32(96+50*i+4*j,true)
 }else{
  const nums=[],text=new TextDecoder('utf-8',{fatal:true}).decode(buffer)
  let state='solid'
  const invalid=()=>{throw Error('Incomplete or unsupported STL. Export an ASCII or binary triangle mesh.')}
  for(const raw of text.split(/[\r\n]+/)){
   const line=raw.trim()
   if(!line)continue
   const words=line.split(/\s+/)
   if(state==='solid'&&words[0]==='solid'){state='facet';continue}
   if(state==='facet'&&words[0]==='endsolid'){state='done';continue}
   if(state==='facet'&&words[0]==='facet'&&words[1]==='normal'&&words.length===5){state='loop';continue}
   if(state==='loop'&&/^outer\s+loop$/.test(line)){state=0;continue}
   if(typeof state==='number'&&words[0]==='vertex'&&words.length===4){
    for(const word of words.slice(1)){
     if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(word))invalid()
     nums.push(Number(word))
    }
    if(nums.length>9*maxFaces)throw Error('Reduce the mesh to 200,000 triangles.')
    if(++state===3)state='endloop'
    continue
   }
   if(state==='endloop'&&line==='endloop'){state='endfacet';continue}
   if(state==='endfacet'&&line==='endfacet'){state='facet';continue}
   invalid()
  }
  if(state!=='done'||!nums.length)invalid()
  vertices=Float64Array.from(nums)
 }
 let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity
 for(let i=0;i<vertices.length;i+=3){
  const x=vertices[i],y=vertices[i+1],z=vertices[i+2]
  if(![x,y,z].every(v=>Number.isFinite(v)&&Math.abs(v)<=1e12))throw Error('Invalid STL coordinate.')
  left=Math.min(left,x);right=Math.max(right,x);bottom=Math.min(bottom,y);top=Math.max(top,y)
 }
 const width=right-left,height=top-bottom
 if(!(width>0&&height>0))throw Error('Orient the relief toward +Z before exporting STL.')
 for(let i=0;i<vertices.length;i+=3){
  vertices[i]=(vertices[i]-left)/width
  vertices[i+1]=(top-vertices[i+1])/height
 }
 return {vertices,width,height}
}

// Barycentric z-buffer at sample centres. No winding or normal assumptions.
export function projectMesh({vertices},{rows,cols}){
 const z=new Float64Array(rows*cols).fill(-Infinity)
 // A closed solid usually intersects twice. A third distinct height
 // is evidence that the upper envelope discards additional surfaces.
 const bottom=new Float64Array(z.length).fill(Infinity),stacked=new Uint8Array(z.length)
 let hidden=0
 let budget=30000000
 for(let i=0;i<vertices.length;i+=9){
  const ax=vertices[i]*cols,ay=vertices[i+1]*rows,bx=vertices[i+3]*cols,by=vertices[i+4]*rows
  const cx=vertices[i+6]*cols,cy=vertices[i+7]*rows
  const dx=bx-ax,dy=by-ay,ex=cx-ax,ey=cy-ay,det=dx*ey-dy*ex
  if(Math.abs(det)<1e-12)continue
  const l=Math.ceil(Math.min(ax,bx,cx)-.5),r=Math.floor(Math.max(ax,bx,cx)-.5)
  const t=Math.ceil(Math.min(ay,by,cy)-.5),b=Math.floor(Math.max(ay,by,cy)-.5)
  budget-=(r-l+1)*(b-t+1)
  if(budget<0)throw Error('Projection too complex. Increase spacing or simplify the STL.')
  for(let y=t;y<=b;y++)for(let x=l;x<=r;x++){
   const u=((x+.5-ax)*ey-(y+.5-ay)*ex)/det,v=(dx*(y+.5-ay)-dy*(x+.5-ax))/det
   if(u< -1e-9||v< -1e-9||u+v>1+1e-9)continue
   const k=y*cols+x
   const h=vertices[i+2]*(1-u-v)+vertices[i+5]*u+vertices[i+8]*v
   const eps=1e-8*Math.max(1,Math.abs(h))
   if(!stacked[k]&&z[k]-bottom[k]>eps&&Math.abs(z[k]-h)>eps&&Math.abs(bottom[k]-h)>eps){
    stacked[k]=1;hidden++
   }
   bottom[k]=Math.min(bottom[k],h)
   z[k]=Math.max(z[k],h)
  }
 }
 let low=Infinity,high=-Infinity
 for(const value of z)if(Number.isFinite(value)){low=Math.min(low,value);high=Math.max(high,value)}
 if(!(high-low>1e-10*Math.max(1,Math.abs(high),Math.abs(low))))throw Error('No visible height variation. Check orientation and sample spacing.')
 return {z,low,high,stacked,hidden}
}
export function meshDepth({z,low,high},levels,invert,mapper){
 return Uint8Array.from(z,value=>{
  if(!Number.isFinite(value))return 0
  const fraction=(invert?value-low:high-value)/(high-low)
  return mapper?mapper.map(fraction):Math.round(levels*fraction)
 })
}

export function staircase({cols,rows,levels}){
 if(cols<levels)throw Error('Use a smaller spacing to fit all steps.')
 return Uint8Array.from({length:cols*rows},(_,i)=>1+Math.floor((i%cols)*levels/cols))
}

// Orthographic columns, drawn from the far corner toward the observer.
// Decimation affects display only. Vertical scale is deliberately exaggerated.
export function surface(canvas,{depth,config},yaw,tilt){
 const {cols,rows,levels,width,height}=config
 const nx=Math.min(cols,100),ny=Math.min(rows,100),size=Math.max(width,height)
 canvas.width=880;canvas.height=540
 const ctx=canvas.getContext('2d'),c=Math.cos(yaw),s=Math.sin(yaw)
 const a=Math.sin(tilt),b=Math.cos(tilt)
 const w=width/size,h=height/size
 const scale=Math.min(790/(Math.abs(c)*w+Math.abs(s)*h),465/(a*(Math.abs(s)*w+Math.abs(c)*h)+.28*b))
 const point=(x,y,z)=>{
  const X=(x/nx-.5)*w,Y=(y/ny-.5)*h
  return [440+scale*(X*c-Y*s),270+scale*((X*s+Y*c)*a+(.14-z)*b)]
 }
 function face(points,color){
  ctx.fillStyle=ctx.strokeStyle=color
  ctx.beginPath();ctx.moveTo(...points[0])
  for(let i=1;i<points.length;i++)ctx.lineTo(...points[i])
  ctx.closePath();ctx.fill();ctx.stroke()
 }
 ctx.lineWidth=.85
 const stepX=s>=0?1:-1,stepY=c>=0?1:-1
 function heightAt(x,y){
  if(x<0||y<0||x>=nx||y>=ny)return 0
  const k=Math.floor((y+.5)*rows/ny)*cols+Math.floor((x+.5)*cols/nx)
  return .04+.24*(1-depth[k]/levels)
 }
 for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
  const x=stepX>0?i:nx-1-i,y=stepY>0?j:ny-1-j
  const z=heightAt(x,y),u=x+(stepX>0?1:0),v=y+(stepY>0?1:0)
  const hx=heightAt(x+stepX,y),hy=heightAt(x,y+stepY)
  if(hx<z)face([point(u,y,z),point(u,y+1,z),point(u,y+1,hx),point(u,y,hx)],'#37665d')
  if(hy<z)face([point(x,v,z),point(x+1,v,z),point(x+1,v,hy),point(x,v,hy)],'#23493f')
  face([point(x,y,z),point(x+1,y,z),point(x+1,y+1,z),point(x,y+1,z)],'hsl(160 38% '+(26+z*193)+'%)')
 }
}
