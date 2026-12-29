"""Zero-power Set_Pen controls. Never write a DAT or connect to a device."""
import base64
import hashlib
import json
import struct
import subprocess
from marking import check, run

GENERATOR = r"""
import {managedRecords} from './desktop/managed-dat.mjs';
import {fromRecords,writeContainer} from './desktop/dat-container.mjs';
import {encodeVectors} from './desktop/dat-vectors.mjs';
const values={};
for(let i=0;i<8;i++){
 values['Profiles.MarkDelay.'+i]=100+i;
 values['Profiles.JumpDelay.'+i]=200+i;
}
for(const use of [false,true])for(const pen of [0,1,2,3,4,5,6,7])for(const offset of [48,60]){
 values['Profiles.MarkDelay.0']=100;
 const line=encodeVectors([[[0,0],[1,1],[3,2]]],1000,false,'lec1');
 const select=Buffer.alloc(12);
 select.writeFloatLE(7);select.writeFloatLE(pen,4);
 const vectors=Buffer.concat([line.subarray(0,offset),select,line.subarray(offset)]);
 const records=managedRecords({layers:[]},[{values,name:'Pens',vectors}]);
 records[1][1].find(p=>p[0]==='UsePens')[1][0]=Number(use);
 console.log(JSON.stringify([use,pen,offset,writeContainer(fromRecords(records)).toString('base64')]));
}
"""
rows=subprocess.check_output(['node','--input-type=module'],input=GENERATOR.encode()).splitlines()
check(len(rows)==32 and hashlib.sha256(b'\n'.join(rows)).hexdigest()==
      '1bc189f6b00af43a4ff0151ffe4f453a88e52880d1895ad9fafd8f0af5d633af', 'unexpected pen inputs')
baseline=None
for row in rows:
    use,pen,offset,data=json.loads(row)
    print(use,pen,offset)
    captured=[]
    run(base64.b64decode(data,validate=True),'dat',590,0,observe=lambda *args: captured.append(args))
    stream=captured[0][-1]
    delays=[struct.unpack_from('<H',stream,16+16*i)[0] for i in range(3)]
    print("delays",delays)
    check(delays==[200,100,100], "unexpected pen delay")
    check(captured[0][0][28:32]==bytes(4), "zero power only")
    if baseline is None:
        baseline=captured[0][1:]
    check(captured[0][1:]==baseline, "setup or motion differs")
print("PASS 32 pen replays")
