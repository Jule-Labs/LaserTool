import test from 'node:test';
import assert from 'node:assert/strict';
import {stockFromPoints,validateStock,stockPoints,parseStockPoints,containsSegment,containsRectangle} from '../desktop/ui/stock.mjs';
import {validateProject,newLayer} from '../desktop/ui/project.mjs';
const l=[{x:0,y:0},{x:100,y:0},{x:100,y:30},{x:30,y:30},{x:30,y:100},{x:0,y:100}];
test('irregular stock preserves translated concave perimeter, detaches data and migrates v4 rectangles',()=>{
 const points=l.map(p=>({x:p.x+7.5,y:p.y+8.25})),stock=stockFromPoints(points);
 assert.deepEqual(stockPoints(stock),points);assert.deepEqual(stock.outline,l);assert.equal(stock.width,100);
 const project={version:5,layers:[newLayer('Cut')],groups:[],stock};
 const valid=validateProject(project,{paths:[]});stock.outline[0].x=20;assert.equal(valid.stock.outline[0].x,0);
 project.version=4;assert.throws(()=>validateProject(project,{paths:[]}),/version 5/);
 delete project.stock.outline;const migrated=validateProject(project,{paths:[]});assert.equal(migrated.version,5);assert.deepEqual(migrated.stock,project.stock);
});
test('stock rejects self intersections, spikes, duplicates, bad extents and nonfinite input',()=>{
 const cases=[[],[{x:0,y:0},{x:10,y:10},{x:0,y:10},{x:10,y:0}],[...l,l[0]],[{x:0,y:0},{x:100,y:0},{x:50,y:0},{x:50,y:50},{x:0,y:50}],l.map(p=>({...p,x:p.x*5})),l.map(p=>({...p,y:NaN}))];
 for(const points of cases)assert.throws(()=>stockFromPoints(points));
 const s=stockFromPoints(l);s.width=101;assert.throws(()=>validateStock(s),/envelope/);
 assert.throws(()=>parseStockPoints('0, 0\nnope, 10'));
 assert.deepEqual(parseStockPoints('1.5, 2\n3 4'),[{x:1.5,y:2},{x:3,y:4}]);
});
test('concave stock checks the entire segment and rectangle, including vertex and boundary crossings',()=>{
 for(const polygon of [l,[...l].reverse()]){
  assert.equal(containsSegment({x:10,y:80},{x:80,y:10},polygon),false);
  assert.equal(containsSegment({x:0,y:0},{x:100,y:0},polygon),true);
  assert.equal(containsSegment({x:10,y:50},{x:50,y:10},polygon),true); // touches inner corner
  assert.equal(containsSegment({x:10,y:90},{x:90,y:10},polygon),false);
  assert.equal(containsRectangle(polygon,5,5,20,80),true);
  assert.equal(containsRectangle(polygon,5,5,80,80),false);
 }
});
