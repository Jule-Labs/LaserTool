import {centre,codes} from './bed-markers.mjs'
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
// Normal equations for the eight parameters of a plane-to-plane map.
// All coordinates are normalized before fitting.
function fit(pairs){
 const m=Array.from({length:8},()=>Array(9).fill(0))
 for(const [[x,y],[u,v]] of pairs){
  for(const row of [[x,y,1,0,0,0,-u*x,-u*y,u],[0,0,0,x,y,1,-v*x,-v*y,v]])
   for(let i=0;i<8;i++)for(let j=0;j<9;j++)m[i][j]+=row[i]*row[j]
 }
 for(let i=0;i<8;i++){
  for(let j=i+1;j<8;j++)if(Math.abs(m[j][i])>Math.abs(m[i][i]))[m[i],m[j]]=[m[j],m[i]]
  const pivot=m[i][i]
  if(Math.abs(pivot)<1e-10)throw Error('Degenerate marker geometry.')
  for(let k=i;k<9;k++)m[i][k]/=pivot
  for(let j=0;j<8;j++)if(j!==i){
   const f=m[j][i]
   for(let k=i;k<9;k++)m[j][k]-=f*m[i][k]
  }
 }
 return m.map(row=>row[8])
}
function map(h,x,y){
 const z=h[6]*x+h[7]*y+1
 return [(h[0]*x+h[1]*y+h[2])/z,(h[3]*x+h[4]*y+h[5])/z]
}
const corners=[[-1,-1],[1,-1],[1,1],[-1,1]]
function quad(edge){
 const far=fn=>edge.reduce((a,b)=>fn(a)>fn(b)?a:b)
 const a=far(p=>dist(p,edge[0])),c=far(p=>dist(p,a))
 const b=far(p=>cross(a,p,c)),d=far(p=>cross(a,c,p))
 const q=[a,b,c,d]
 const lengths=q.map((p,i)=>dist(p,q[(i+1)%4]))
 if(Math.min(...lengths)<19||Math.max(...lengths)>2.6*Math.min(...lengths))return
 if(q.some((p,i)=>cross(p,q[(i+1)%4],q[(i+2)%4])<200))return
 return q
}
function decode(q,dark,w){
 const h=fit(corners.map((p,i)=>[p,q[i]]))
 const cells=[]
 let gaps=0
 for(let y=0;y<7;y++)for(let x=0;x<7;x++){
  let votes=0
  for(const [a,b] of [[0,0],...corners]){
   const [u,v]=map(h,(x-3+.17*a)/3.5,(y-3+.17*b)/3.5)
   votes+=dark[Math.round(v)*w+Math.round(u)]
  }
  if(x*y===0||x===6||y===6){if(votes<3)gaps++}
  else cells.push(Number(votes>=3))
 }
 if(gaps>1)return
 for(let r=0;r<4;r++){
  let n=0
  for(let y=0;y<5;y++)for(let x=0;x<5;x++){
   let u=x,v=y
   for(let i=0;i<r;i++)[u,v]=[4-v,u]
   n=(n<<1)|cells[v*5+u]
  }
  for(let id=0;id<codes.length;id++){
   let diff=n^codes[id],errors=0
   while(diff){errors++;diff&=diff-1}
   if(errors<=1)return {id,pixel:map(h,0,0),q:q.map((_,i)=>q[(r+i)%4]),errors}
  }
 }
}
export function detect({width:w,height:h,data}){
 if(w*h>5000000||data.length!==4*w*h)throw Error('Unsupported frame dimensions.')
 const count=w*h,gray=new Uint8Array(count),hist=new Uint32Array(256)
 let total=0
 for(let i=0;i<count;i++){
  const v=(data[4*i]+2*data[4*i+1]+data[4*i+2])>>2
  gray[i]=v;hist[v]++;total+=v
 }
 let mass=0,sum=0,best=0,t=0
 for(let i=0;i<255;i++){
  mass+=hist[i];sum+=i*hist[i]
  if(!mass||mass===count)continue
  const score=(sum*count-total*mass)**2/(mass*(count-mass))
  if(score>best){best=score;t=i}
 }
 const found=new Map(),queue=new Int32Array(count)
 for(const cutoff of new Set([t,Math.max(20,t-40),Math.min(220,t+40)])){
  const dark=gray.map(v=>Number(v<=cutoff)),seen=new Uint8Array(count)
  for(let start=0;start<count;start++){
   if(!dark[start]||seen[start])continue
   let end=1,minX=w,maxX=0,minY=h,maxY=0
   queue[0]=start;seen[start]=1
   for(let j=0;j<end;j++){
    const k=queue[j],x=k%w,y=(k/w)|0
    minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y)
    for(const n of [k-1,k+1,k-w,k+w])if(dark[n]&&!seen[n]){seen[n]=1;queue[end++]=n}
   }
   if(end<180||!minX||!minY||maxX>=w-1||maxY>=h-1||maxX-minX<19||maxY-minY<19||end>count*.05)continue
   const edge=[]
   for(let j=0;j<end;j++){
    const k=queue[j]
    if(!dark[k-1]||!dark[k+1]||!dark[k-w]||!dark[k+w])edge.push([k%w,(k/w)|0])
   }
   const q=quad(edge)
   if(!q)continue
   const tag=decode(q,dark,w)
   if(!tag)continue
   const old=found.get(tag.id)
   if(old&&dist(old.pixel,tag.pixel)>6)throw Error('Duplicate marker. Remove extra copies of the target.')
   if(!old||tag.errors<old.errors)found.set(tag.id,tag)
  }
  if(found.size===16)break
 }
 return [...found.values()]
}
const bed=([x,y])=>[(x-200)/200,(207.5-y)/200]
const norm=([u,v],w,h)=>[(u-w/2)/w,(v-h/2)/w]
function undistort([u,v],k){
 const d=1+k*(u*u+v*v)
 return [u/d,v/d]
}
// Division lens model with optical centre at the image centre.
export function project({matrix,k,width,height},x,y){
 const [u,v]=map(matrix,(x-200)/200,(207.5-y)/200)
 const factor=2/(1+Math.sqrt(1-4*k*(u*u+v*v)))
 return [width/2+width*u*factor,height/2+width*v*factor]
}
export function calibrate(tags,width,height){
 const ids=new Set(tags.map(t=>t.id))
 if(ids.size!==tags.length||ids.size<12||![0,3,12,15].every(i=>ids.has(i)))
  throw Error('Found '+ids.size+'/16. Show all four corner markers and at least 12 total. Check focus, shadows and the gantry.')
 const pairs=tags.map(t=>[bed(centre(t.id)),norm(t.pixel,width,height)])
 function solve(k){
  const corrected=pairs.map(([a,b])=>[a,undistort(b,k)])
  const matrix=fit(corrected)
  const model={matrix,k,width,height}
  const error=tags.reduce((s,t)=>s+dist(project(model,...centre(t.id)),t.pixel)**2,0)
  return {...model,error}
 }
 let best=solve(0)
 for(const step of [.05,.005,.0005]){
  const mid=best.k
  for(let i=-20;i<=20;i++){
   const k=mid+i*step
   if(Math.abs(k)>1)continue
   const trial=solve(k)
   if(trial.error<best.error)best=trial
  }
 }
 const {matrix,k}=best
 const corrected=pairs.map(([a,b])=>[undistort(b,k),a])
 const errors=corrected.map(([pixel,xy],i)=>dist(map(fit(corrected.filter((_,j)=>i!==j)),...pixel),xy)*200)
 const rms=Math.sqrt(errors.reduce((s,v)=>s+v*v,0)/errors.length),max=Math.max(...errors)
 const inverse=fit(corrected)
 for(const {id,q} of tags){
  const [x,y]=centre(id)
  for(let i=0;i<4;i++){
   const [dx,dy]=corners[i]
   const measured=map(inverse,...undistort(norm(q[i],width,height),k))
   if(!(dist(measured,bed([x+21*dx,y-21*dy]))*200<5))throw Error('Marker scale or rotation mismatch. Print at 100% and check tile orientation.')
  }
 }
 if(!(rms<=1.5&&max<=3))throw Error('Fit rejected. Worst check '+max.toFixed(1)+' mm. Flatten and realign the target.')
 if(Math.abs(matrix[6])+1.04*Math.abs(matrix[7])>.75)throw Error('Camera angle too steep.')
 for(const [x,y] of [[0,0],[400,0],[0,415],[400,415]]){
  const [u,v]=project(best,x,y)
  if(!(u>=0&&u<width&&v>=0&&v<height))throw Error('Move the camera back until the entire bed is visible.')
 }
 return {matrix,k,width,height,rms,max,count:tags.length}
}
export function rectify(frame,model,out){
 if(frame.width!==model.width||frame.height!==model.height)throw Error('Camera resolution changed. Recalibrate.')
 for(let y=0;y<out.height;y++)for(let x=0;x<out.width;x++){
  const [u,v]=project(model,400*(x+.5)/out.width,415*(1-(y+.5)/out.height))
  const from=4*(Math.round(v)*frame.width+Math.round(u)),to=4*(y*out.width+x)
  if(u<0||v<0||u>=frame.width-.5||v>=frame.height-.5)continue
  for(let c=0;c<4;c++)out.data[to+c]=frame.data[from+c]
 }
}
