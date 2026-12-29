"""Compare a synthetic outline with distinct native hatch strokes in guest memory."""
import base64
import hashlib
import json
import subprocess
from marking import check, run

GENERATOR = r"""
import {encodeDAT} from './desktop/miyachi.mjs';
const path=(kind,pairs)=>({layerId:'A',kind,powered:true,points:pairs.map(([x,y])=>({x,y}))});
const outline=path('line',[[-4,-4],[4,-4],[4,4],[-4,4],[-4,-4]]);
const fill=[path('fill',[[-3,-2],[3,-2]]),path('fill',[[3,2],[-3,2]])];
for(const first of [false,true])for(const passes of [1,2])for(const nativeFill of [false,true]){
 const miyachi={'Object.MarkFillNumPasses':passes,'Object.NumPasses':passes};
 const layers=[{name:'Frame',id:'A',include:true,miyachi,color:'#112233'}];
 const paths=first?[...fill,outline]:[outline,...fill];
 const data=encodeDAT(null,{layers},{paths,rehearsalAllowed:true},null,{managed:true,nativeFill});
 console.log(JSON.stringify([first,passes,nativeFill,data.toString('base64')]));
}
"""
rows=subprocess.check_output(['node','--input-type=module'],input=GENERATOR.encode()).splitlines()
check(hashlib.sha256(b'\n'.join(rows)).hexdigest() ==
      '8688a1001b9b00b4edf1d312103d1ac0c5841cb76a0eb1bc85dffca91bcb91c9',
      'unexpected fill fixtures')
hatch = [(0,-3000,-2000),(3,3000,-2000),(0,3000,2000),(3,-3000,2000)]
check(len(rows)==8, "missing fill fixtures")
streams = {}
for row in rows:
    first,passes,native,data=json.loads(row)
    print("fill first", first, "passes", passes, "native", native)
    captured=[]
    run(base64.b64decode(data,validate=True),'dat',590,0,
        fill_moves=hatch if native else None,fill_first=first,
        observe=lambda profile,setup,stream: captured.append((profile,stream)))
    check(len(captured)==1 and captured[0][0][28:32]==bytes(4), "expected zero power")
    stream=captured[0][1]
    check(len(stream)==156, "expected nine commands")
    check(streams.setdefault(first,stream)==stream, "unexpected change to packed moves")
print("PASS")
