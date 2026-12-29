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
