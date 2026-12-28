import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnosticView} from '../desktop/ui/diagnostics.mjs';
const a=[{x:10,y:20},{x:20,y:20}],b=[{x:100,y:100},{x:110,y:110}];
const result={paths:[{kind:'travel',layerId:'a',groupId:'one',sourceIndex:0,points:b},{kind:'line',layerId:'a',groupId:'one',sourceIndex:0,points:a},{kind:'line',layerId:'a',groupId:'two',sourceIndex:0,points:b},{kind:'fill',layerId:'b',sourceIndex:-1,points:b}]};
test('diagnostic location uses group plus source identity and excludes transfer paths',()=>{
 const v=diagnosticView(result,{target:{layerId:'a',groupId:'one',sourceIndices:[0]}});assert.deepEqual(v.paths,[a]);assert.deepEqual(v.bounds,{minX:5,minY:15,maxX:25,maxY:25});
 assert.deepEqual(diagnosticView(result,{target:{layerId:'b'}}).paths,[b]);
 assert.deepEqual(diagnosticView(result,{target:{layerId:'a',groupId:'missing'}}).paths,[]);
});
test('explicit locations focus tiny gaps and remain available when fill planning failed',()=>{
 const points=[{x:30,y:30},{x:30.00005,y:30}];const v=diagnosticView({paths:[]},{target:{points}});assert.deepEqual(v.points,points);assert.equal(v.bounds.minX,25);assert.equal(v.bounds.maxY,35);
 assert.equal(diagnosticView(result,{target:{setting:'placement'}}).bounds,null);
});

test('a joined contour can be located by any contributing source outline',()=>{
 const joined={paths:[{kind:'line',layerId:'a',groupId:'one',sourceIndex:0,sourceIndices:[0,2,3],points:a}]};assert.deepEqual(diagnosticView(joined,{target:{groupId:'one',sourceIndices:[2]}}).paths,[a]);
});
