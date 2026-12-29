"""Compare ordinary and connected disabled outlines through the pinned ARM loader."""
import base64
import contextlib
import hashlib
import io
import json
import struct
import subprocess
from marking import check, run

GENERATOR = r"""
import {encodeDAT} from './desktop/miyachi.mjs';
import {newProject} from './desktop/ui/project.mjs';
const paths=[
 {layer:'Curves',closed:true,points:Array.from({length:96},(_,i)=>({
   x:10+8*Math.cos(i*Math.PI/48), y:10+8*Math.sin(i*Math.PI/48)
 }))},
 {layer:'Curves',closed:false,points:Array.from({length:17},(_,i)=>({x:i,y:20+i*i/64}))},
 {layer:'Curves',closed:false,points:[{x:1,y:26},{x:2,y:27},{x:3,y:26}]},
 {layer:'Curves',closed:false,points:[{x:5,y:27},{x:7,y:26}]}
];
const doc={paths};
const layout=newProject(doc,{groups:[{dx:0,dy:0,items:paths.map((_,index)=>({index,dx:0,dy:0}))}]});
layout.layers[0].miyachi={'Profiles.VariJumpLength.0':0,'Profiles.JumpDelay.0':134,'Profiles.MarkDelay.0':241,'Profiles.PolyDelay.0':53};
for(const threshold of [undefined,0,500]){
 layout.layers[0].miyachi['Profiles.VariJumpLength.0']=threshold;
 if(threshold===undefined)delete layout.layers[0].miyachi['Profiles.VariJumpLength.0'];
 for(const managed of [false,true])for(const connected of [false,true]){
 const data=encodeDAT(doc,layout,null,null,{managed,connected});
 console.log(JSON.stringify([threshold,managed,connected,data.toString('base64')]));
}}
"""
rows=subprocess.check_output(['node','--input-type=module'],input=GENERATOR.encode()).splitlines()
digest=hashlib.sha256(b'\n'.join(rows)).hexdigest()
check(digest=='37fbd23fb612255616b56169124bd078657640569f512efe6f1aba695a6ae9ea','unexpected curve fixtures')
check(len(rows)==12,'missing fixtures')
outputs={}
compact={}
defaults={}
for row in rows:
    threshold,managed,connected,payload=json.loads(row)
    data=base64.b64decode(payload,validate=True)
    records=[]
    with contextlib.redirect_stdout(io.StringIO()):
        run(data,'dat',590,0,observe=lambda *args:records.append(args))
    check(len(records)==1,'object count')
    profile,setup,stream=records[0]
    check(struct.unpack_from('<f',profile,28)[0]==0,'zero power only')
    check(len(stream)==12+119*16,'motion length')
    # First endpoint after each jump begins a stroke. Check every join,
    # including the final segment that closes the ring.
    expected=[]
    for segments in (96,16,2,1):
        expected.append(134)
        expected.extend([53 if connected else 241]*(segments-1))
        expected.append(241)
    actual=[struct.unpack_from('<H',stream,16+16*i)[0] for i in range(119)]
    if threshold == 500:
        for index in (97,114,117):
            expected[index] = 0
    check(actual==expected,'unexpected join or final delay')
    if managed:
        check(actual == compact[connected], 'jump or mark differs between writers')
    else:
        compact[connected] = actual
    key = (managed, connected)
    if threshold is None:
        defaults[key] = stream
    elif threshold == 0:
        check(defaults[key] == stream, 'omitted threshold differs from zero')

    normalized=bytearray(stream)
    for i in range(119):
        struct.pack_into('<H',normalized,16+16*i,0)
    if connected:
        check(outputs[managed]==(setup,normalized),'unexpected change outside delays')
    else:
        outputs[managed]=(setup,normalized)
    print('threshold', threshold, 'managed' if managed else 'compact','connected' if connected else 'ordinary',len(actual),'moves',actual.count(53),'polygon delays')
print('PASS')
