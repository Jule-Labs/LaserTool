import test from 'node:test';
import assert from 'node:assert/strict';
import {capabilityReport} from '../desktop/ui/job-review.mjs';
function review(patch={},layer={},profile='grbl',mode='bed'){
 const operation={kind:'score',passes:1,power:10,speed:2400,airAssist:false};
 const path={layerId:'a',kind:'line',powered:true,operation,points:[{x:10,y:15},{x:20,y:25}],...patch};
 return capabilityReport({paths:[path],rehearsalAllowed:true,placement:{mode}},
   {layers:[{operation,id:'a',name:'A',include:true,visible:true,...layer}]},{kind:profile});
}
test('offline capability checks respect sender restrictions',()=>{
 assert.equal(review().usb,'');
 assert.match(review({layerRun:2}).usb,/Repeated/);
 assert.match(review({},{visible:false}).usb,/hidden/);
 assert.match(review({},{},'dat').usb,/GRBL profile/);
 assert.match(review({},{},'grbl','relative').usb,/absolute/);
 assert.match(review({kind:'fill'}).layers[0].reason,/score/);
});

import {timeline,revisit} from '../desktop/ui/timing.mjs';
test('exact crossings count beam-off time and do not count successive chords in one cell',()=>{
 const work={kind:'line',powered:true,operation:{speed:60},points:[{x:0,y:0},{x:.5,y:0},{x:2,y:0}]};
 const schedule=timeline([{...work,cooling:{seconds:4}}, {...work,points:[...work.points].reverse()}]);
 assert.equal(schedule.total,8);
 assert.equal(schedule.waits,1);
 assert.equal(schedule.waitSeconds,4);
 assert.equal(new Set(schedule.segments.map(s=>s.id)).size,5);
 const map=revisit(schedule.segments);
 assert.equal(map.visits,2);
 assert.equal(map.shortest,4);
 assert.equal(map.gaps.get('1.1'),4);
 assert.throws(()=>revisit(schedule.segments,1),/crossings/);
});
test('diagonal reversal and off sweeps preserve durations and ignore off exposures',()=>{
 const p={kind:'line',powered:true,operation:{speed:60},points:[{x:-1,y:-1},{x:1,y:1}]};
 const s=timeline([p,{kind:'travel',points:[...p.points].reverse(),sweep:true,travelFeed:120},p]);
 assert.ok(Math.abs(s.sweepSeconds-Math.SQRT2)<1e-10);
 assert.equal(revisit(s.segments).visits,2);
 assert.equal(revisit(s.segments.slice(0,2)).visits,0);
});

import {recorder,sanitizeRun} from '../desktop/ui/run-report.mjs';
test('only explicit verified return marks a run complete and no raw data survives',()=>{
 let time=100;
 const r=recorder(()=>time);
 r.start('a'.repeat(64),'contour','CV50 20231129-1110 private');
 r.observe('RX <Idle|MPos:private>');
 r.observe('PAUSED 4');r.observe('FLOW 3 2 4 120 90 5 4000');
 time+=5050;
 r.observe('NOTE Engraving complete. Idle, M5, S0 and return position verified.');
 r.interrupt();
 const summary=sanitizeRun({...r.last(),raw:'private',flow:{...r.last().flow,extra:'private'}});
 assert.equal(summary.outcome,'verified-return');
 assert.equal(summary.elapsedMs,5050);
 assert.equal(summary.flow.peakBytes,90);
 assert.equal(summary.pauses,1);
 assert.equal(summary.idleSamples,1);
 assert.doesNotMatch(JSON.stringify(summary),/private/);
 assert.throws(()=>sanitizeRun({...summary,planId:'name'}));
 r.start('b'.repeat(64),'','');
 r.observe('CLOSED private');
 assert.equal(r.last().outcome,'interrupted');
});

import {releaseOrder} from '../desktop/ui/release-order.mjs'
test('Cut order checks crossings, repeats, concave pockets and review limits',()=>{
 const path=(...pairs)=>({powered:true,kind:'line',operation:{kind:'cut'},points:pairs.map(([x,y])=>({x,y}))})
 const ring={...path([0,0],[10,0],[10,5],[5,5],[5,10],[0,10],[0,0]),closed:true}
 const pocket=path([7,7],[8,8]),cross=path([-1,1],[11,1]),inside=path([1,1],[3,3])
 assert.equal(releaseOrder([ring,pocket]).alerts,0)
 for(const later of [cross,inside,ring,path([5,6],[9,9])]){
  assert.equal(releaseOrder([ring,{...inside,powered:false},later]).rows[0].later,2)
 }
 assert.equal(releaseOrder([inside,ring]).alerts,0)
 assert.equal(releaseOrder([ring,cross],1).unchecked,1)
 assert.equal(releaseOrder([{...ring,closed:false},{tab:true}]).closures,0)
})
