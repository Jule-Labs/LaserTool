import test from 'node:test';
import assert from 'node:assert/strict';
import {makeProbe,verifyProbe} from '../desktop/lec-validation.mjs';
import {readContainer} from '../desktop/dat-container.mjs';
import {decodeDAT} from '../desktop/miyachi.mjs';

test('validation square is pinned to managed replay bytes with disabled flags and zero power',()=>{
  const bytes=makeProbe();
  const {records}=readContainer(bytes);
  assert.deepEqual(records.map(r=>r.type),['LECJob','LECVector']);
  for(const key of ['Markable','InternalEnable','ExternalEnable','MarkOutline','MarkFill']){
    const props=records.flatMap(r=>r.properties).filter(p=>p.key===key);
    assert.equal(props.length,1);
    assert.deepEqual([...props[0].bytes],[0]);
  }
  const {bounds,objects:[obj]}=decodeDAT(bytes,{scale:1});
  assert.equal(bounds.width,20000);
  assert.equal(bounds.height,20000);
  for(let i=0;i<8;i++){
    assert.equal(obj.values['Profiles.LaserPower.'+i],0);
    assert.equal(obj.values['Profiles.MarkSpeed.'+i],150);
    assert.equal(obj.values['Profiles.JumpSpeed.'+i],500);
  }
  bytes[bytes.length-1]^=1;
  assert.throws(()=>verifyProbe(bytes),/unchanged/);
});
