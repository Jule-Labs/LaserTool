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

# Independent expectations for generated native fill in a 2,000-bit square.
ARTWORK = r"""
import {encodeDAT} from './desktop/miyachi.mjs';
import {newProject} from './desktop/ui/project.mjs';
const doc={paths:[{layer:'Square',closed:true,points:[{x:0,y:0},{x:2,y:0},{x:2,y:2},{x:0,y:2}]}]};
const layout=newProject(doc,{groups:[{dx:0,dy:0,items:[{index:0,dx:0,dy:0}]}]});
for(const style of [0,1,2])for(const first of [false,true]){
 layout.layers[0].miyachi={'Object.MarkFillStyle':style,'Object.MarkFillSpacing':500,
   'Object.FillLineGrowth':25,'Object.MarkFillFirst':first};
 const data=encodeDAT(doc,layout,null,null,{managed:true,nativeFill:true,generateHatch:true});
 console.log(JSON.stringify([style,first,data.toString('base64')]));
}
"""
generated = subprocess.check_output(['node','--input-type=module'],input=ARTWORK.encode())
check(hashlib.sha256(generated).hexdigest() ==
      '3f4d8bd4b17a772f70ff78f57be969310e4c9b765ad83755a031dd0d2f519a32',
      'unexpected generated hatch inputs')
for row in generated.splitlines():
    style, first, payload = json.loads(row)
    expected = []
    for i, y in enumerate((999, 499, -1, -501)):
        start = 975 if style == 2 and i % 2 else -975
        expected.extend([(0, start, y), (3, -start, y)])
    if style == 1:
        for x in (-999, -499, 1, 501):
            expected.extend([(0, x, -975), (3, x, 975)])
    run(base64.b64decode(payload, validate=True), 'dat', 590, 0,
        fill_moves=expected, fill_first=first)
    print('generated hatch', style, 'first', first, 'PASS')
