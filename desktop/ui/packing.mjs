import { containsRectangle } from './stock.mjs';
import { groupBounds, placement, translate } from './layout.mjs';
import { rotateGroups } from './project.mjs';
// Deterministic shelf packing of display bounds. This deliberately does not infer
// part/hole relationships, share cut lines, or certify manufacturing clearance.
export function arrangeOnBed(doc, groups, bed, { margin, gap, allowRotation, padding = () => 0, obstacles = [] }) {
  placement({minX:0,minY:0,maxX:0,maxY:0},bed,'corner',margin);
  if (!Number.isFinite(gap) || gap < 0 || gap > Math.max(bed.width,bed.height)) throw new Error('Part gap must be between 0 and the bed size.');
  if (!groups.length) throw new Error('Select parts to arrange.');
  const width=bed.width-2*margin,height=bed.height-2*margin;
  const entries=groups.map((group,index)=>{const b=groupBounds(doc,[group]);const pad=padding(group);if(!Number.isFinite(pad)||pad<0||pad>5)throw new Error('Invalid compensation allowance');return {index,b,pad,w:b.maxX-b.minX+2*pad,h:b.maxY-b.minY+2*pad};});
  const epsilon=1e-7;
  const fixed=obstacles.map(g=>{const b=groupBounds(doc,[g]),p=padding(g);if(!Number.isFinite(p)||p<0||p>5)throw new Error('Invalid compensation allowance');return {minX:b.minX-(bed.x||0)-p,minY:b.minY-(bed.y||0)-p,maxX:b.maxX-(bed.x||0)+p,maxY:b.maxY-(bed.y||0)+p};});
  let best=null;
  const sorts=[(a,b)=>b.h-a.h||b.w-a.w,(a,b)=>b.w-a.w||b.h-a.h,(a,b)=>b.w*b.h-a.w*a.h,(a,b)=>Math.max(b.w,b.h)-Math.max(a.w,a.h)];
  for(const sort of sorts){
    const shelves=[],positions=[];let usedHeight=0,failed=false;
    for(const item of [...entries].sort((a,b)=>sort(a,b)||a.index-b.index)){
      const options=[{w:item.w,h:item.h,angle:0}];
      if(allowRotation&&Math.abs(item.w-item.h)>epsilon)options.push({w:item.h,h:item.w,angle:90});
      let choice=null;
      for(let i=0;i<shelves.length;i++)for(const option of options){const shelf=shelves[i];if(option.h<=shelf.height+epsilon&&shelf.x+option.w<=width+epsilon){const waste=width-shelf.x-option.w;if(!choice||waste<choice.waste)choice={...option,shelf:i,waste};}}
      if(!choice){
        const candidates=options.filter(o=>o.w<=width+epsilon&&usedHeight+(shelves.length?gap:0)+o.h<=height+epsilon).sort((a,b)=>a.h-b.h||a.w-b.w);
        if(!candidates.length){failed=true;break;}
        choice={...candidates[0],shelf:shelves.length};const y=usedHeight+(shelves.length?gap:0);
        shelves.push({x:0,y,height:choice.h});usedHeight=y+choice.h;
      }
      const shelf=shelves[choice.shelf];positions.push({index:item.index,x:shelf.x+margin,y:shelf.y+margin,angle:choice.angle});shelf.x+=choice.w+gap;
    }
    // The rectangle footprint includes kerf allowance and an all-edge margin.
    // A candidate that bridges a concave missing corner is rejected atomically.
    if(!failed&&bed.outline)failed=positions.some(p=>{const entry=entries[p.index],w=p.angle?entry.h:entry.w,h=p.angle?entry.w:entry.h;return !containsRectangle(bed.outline,p.x-margin,p.y-margin,w+2*margin,h+2*margin);});
    if(!failed)failed=positions.some(p=>{const e=entries[p.index],w=p.angle?e.h:e.w,h=p.angle?e.w:e.h;return fixed.some(b=>!(p.x+w+gap<=b.minX+epsilon||b.maxX+gap<=p.x+epsilon||p.y+h+gap<=b.minY+epsilon||b.maxY+gap<=p.y+epsilon));});
    if(!failed&&(!best||usedHeight<best.height))best={positions,height:usedHeight};
  }
  if(!best)throw new Error('No fit found by rectangular shelf arrangement within the stock outline and stationary parts. Nothing moved. Try fewer parts, a smaller gap, or allow 90° rotation; Nest selected may find another fit.');
  // Prepare complete replacements before mutating any input.
  const placed=structuredClone(groups);
  for(const position of best.positions){const g=placed[position.index];if(position.angle){const b=groupBounds(doc,[g]);rotateGroups([g],position.angle,{x:(b.minX+b.maxX)/2,y:(b.minY+b.maxY)/2});}const b=groupBounds(doc,[g]);translate([g],position.x+entries[position.index].pad-b.minX,position.y+entries[position.index].pad-b.minY);}
  return placed;
}
