import {containsPoint,intersects} from './stock.mjs'

function extent(points){
 const box={left:Infinity,right:-Infinity,top:-Infinity,bottom:Infinity}
 for(const p of points){
  box.left=Math.min(box.left,p.x);box.right=Math.max(box.right,p.x)
  box.bottom=Math.min(box.bottom,p.y);box.top=Math.max(box.top,p.y)
 }
 return box
}

// Every powered closure is considered, even if a later pass is intended.
// The comparison budget must never turn a partial review into a clean result.
export function releaseOrder(paths,budget=2000000){
 const rows=[],boxes=new Map()
 let gaps=0,closures=0,alerts=0,unchecked=0
 for(const [i,path] of paths.entries()){
  if(path.tab)gaps++
  if(!path.powered||!path.closed||path.kind!=='line'||path.operation.kind!=='cut')continue
  closures++
  if(rows.length>=500||budget<=0){unchecked++;continue}
  const outline=path.points,a=extent(outline)
  let later=null
  search:for(let j=i+1;j<paths.length;j++){
   if(--budget<0)break
   const other=paths[j]
   if(!other.powered||other.kind==='travel')continue
   const line=other.points
   if(!boxes.has(j))boxes.set(j,extent(line))
   const b=boxes.get(j)
   if(b.left>a.right||b.right<a.left||b.top<a.bottom||b.bottom>a.top)continue
   budget-=outline.length
   if(budget<0)break
   if(containsPoint(line[0],outline)){later=j;break}
   for(let k=1;k<line.length;k++){
    budget-=outline.length
    if(budget<0)break search
    for(let n=0;n<outline.length;n++){
     if(intersects(line[k-1],line[k],outline[n],outline[(n+1)%outline.length])){
      later=j;break search
     }
    }
   }
  }
  if(budget<0){unchecked++;continue}
  if(later!==null)alerts++
  rows.push({index:i,later})
 }
 return {rows,closures,gaps,alerts,unchecked}
}

export function renderOrder(root,paths,show){
 root.replaceChildren()
 const {rows,closures,alerts,gaps,unchecked}=releaseOrder(paths)
 root.hidden=!closures&&!gaps
 if(root.hidden)return
 const summary=document.createElement('summary')
 summary.textContent='Cut order · '+closures+(closures===1?' closure · ':' closures · ')+gaps+' tab gaps'+(alerts?' · '+alerts+' with later work':'')+(unchecked?' · incomplete':'')
 root.append(summary)
 const note=document.createElement('p')
 note.textContent='Each powered closed cut could release material. Later work includes repeats or contact with the boundary. Tabbed outlines are split into open moves. Review actual retention separately.'
 root.append(note)
 if(unchecked)note.textContent+=' Review limit reached. '+unchecked+' closures unchecked.'
 const label=p=>p.name+' · program '+(p.programRun||1)+' · run '+(p.layerRun||1)+' · pass '+p.pass
 for(const [n,{index,later}] of rows.entries()){
  const b=document.createElement('button')
  b.className='review-layer'
  b.textContent=(n+1)+'. '+label(paths[index])
  if(later!==null){
   b.classList.add('releaseRisk')
   b.textContent+=' → later work on or inside this cut · '+label(paths[later])
  }
  b.onclick=()=>show(index,later,b.textContent)
  root.append(b)
 }
}
