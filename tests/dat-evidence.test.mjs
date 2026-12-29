import test from 'node:test';
import assert from 'node:assert/strict';
import {evidence} from '../desktop/ui/dat-evidence.mjs';
const result={versions:['fpga','os','app'],configuration:{laser:'disk\\A.xml',lens:'B.ctb',kFactor:590}};
test('inventory comparison distinguishes a matching filename from calibration evidence',()=>{
 const {rows,warnings}=evidence(result,{table:'b.CTB',factor:590,scale:590,fieldUnits:true},{name:'a.xml',map:0,timing:50});
 assert.deepEqual(warnings,[]);
 assert.deepEqual(rows.find(r=>r[0]==='LsrPowerMap'),['LsrPowerMap','0','Local file']);
 assert.equal(rows.at(-1)[2],'Unknown');
 assert.equal(evidence(result,{table:'x.ctb',factor:500,scale:1000},{name:'c.xml'}).warnings.length,4);
 assert.deepEqual(evidence({versions:[],configuration:{}},null).warnings,[]);
});
