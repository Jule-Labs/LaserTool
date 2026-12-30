"""Synthetic LEC-1 preparation only. No controller or execution API."""
import base64
import contextlib
import hashlib
import io
import json
import math
import struct
import subprocess
from marking import check, run

GENERATOR = r"""
import {encodeDAT,decodeDAT} from './desktop/miyachi.mjs';
import assert from 'node:assert/strict';
const path=(kind,pairs)=>({layerId:'A',kind,powered:true,points:pairs.map(([x,y])=>({x:x/1000,y:y/1000}))});
const outline=path('line',[[-5000,-5000],[5000,-5000],[5000,5000],[-5000,5000],[-5000,-5000]]);
const line=(x,y,u,v)=>path('fill',[[x,y],[u,v]]);
const base={'Profiles.MarkSpeed.0':150,'Profiles.JumpSpeed.0':500,'Profiles.JumpDelay.0':500,'Profiles.MarkDelay.0':300,'Profiles.PolyDelay.0':30,'Object.MarkFillSpacing':500,'Object.MarkFillSlope2':90};
const jump={'Profiles.VariJumpLength.0':500,'Profiles.VariJumpDelay.0':37};
const wobble={'Profiles.WobbleFrequency.0':250,'Profiles.WobbleAmplitude.0':40};
const cut={'Object.MarkPassMode':4,'Object.NumPasses':1,'Profiles.MarkSpeed.3':154};
const angled={'Object.MarkFillStyle':1,'Object.MarkFillSlope1':30,'Object.MarkFillSlope2':-60,'Object.FillLineGrowth':25,'Object.FillGapTolerance':10};
const horizontal=[line(-4000,500,4000,500),line(-4000,0,4000,0)];
const hatches={
 parallel:horizontal,
 bidi:[horizontal[0],line(4000,0,-4000,0)],
 cross:[...horizontal,line(0,-4000,0,4000),line(500,-4000,500,4000)],
 angled:[line(-3464,-2000,3464,2000),line(-2000,3464,2000,-3464)]
};
const boundary=[line(-4000,0,-3000,0),line(-2501,0,-2000,0),line(-1500,0,-1000,0),line(-499,0,0,0),line(300,400,800,400),line(1200,800,1800,800)];
const variants={base:{},jump,frequency:{'Profiles.WobbleFrequency.0':250},width:{'Profiles.WobbleAmplitude.0':40},wobble,
 fast:{...wobble,'Profiles.WobbleFrequency.0':500},
 wide:{...wobble,'Profiles.WobbleAmplitude.0':80},
 parallel:{'Object.MarkFillStyle':0},bidi:{'Object.MarkFillStyle':2},
 cross:{'Object.MarkFillStyle':1},angled,
 two:{'Object.MarkPassMode':2},three:{'Object.MarkPassMode':3},cut,repeat:{'Object.MarkPassMode':1,'Object.NumPasses':7},combo:{...jump,...wobble,...cut}};
for(const [name,settings] of Object.entries(variants)){
 const first=name==='angled'||name==='combo';
 const moves=hatches[name]??(name==='combo'?hatches.angled:boundary);
 const miyachi={...base,...(name==='combo'?angled:{}),...settings,'Object.MarkFillFirst':first};
 for(let i=1;i<(settings['Object.MarkPassMode']??0);i++){
   miyachi['Profiles.MarkDelay.'+i]=300+i;
   miyachi['Profiles.JumpDelay.'+i]=500+i;
 }
 const layers=[{name:'Frame',id:'A',include:true,miyachi,color:'#112233'}];
 const paths=first?[...moves,outline]:[outline,...moves];
 const data=encodeDAT(null,{layers},{paths,rehearsalAllowed:true},null,{managed:true,nativeFill:true});
 const read=decodeDAT(data,{nativeFill:true}).objects[0].values;
 for(const [key,v] of Object.entries(miyachi))assert.equal(read[key],v);
 console.log(JSON.stringify([name,moves.flatMap(p=>p.points.map(({x,y},i)=>[i*3,Math.round(x*1000),Math.round(y*1000)])),data.toString('base64')]));
}
"""
rows = subprocess.check_output(["node", "--input-type=module"], input=GENERATOR.encode()).splitlines()
digest = hashlib.sha256(b"\n".join(rows)).hexdigest()
check(digest == "26ace988f8de8c13836b857a9d300a09cd0e8bf325eac40bdf134b2fdeb2dabb", "unexpected strategy fixtures")
check(len(rows) == 16, "missing strategy")
for row in rows:
    name, hatch, payload = json.loads(row)
    passes = {"two": 2, "three": 3, "cut": 4, "combo": 4}.get(name, 1)
    repeats = 7 if name == "repeat" else 1
    first = name in ("angled", "combo")
    table = name in ("wobble", "wide", "fast", "combo")
    prefixes = [0] if passes == 1 else [48 + 516 * table] + [48] * (passes - 1)
    records = []
    with contextlib.redirect_stdout(io.StringIO()):
        run(base64.b64decode(payload, validate=True), "dat", 590, 0,
            fill_moves=list(map(tuple, hatch)), fill_first=first,
            prefixes=prefixes, repeats=repeats, observe=lambda *args: records.append(args))
    check(len(records) == 1, "object count")
    profile, setup, stream = records[0]
    check(profile[28:32] == bytes(4), "zero power")
    check(len(setup) == (8 if passes > 1 else 56 + 516 * table), "setup length")
    if table:
        source, pos = (stream, 36) if passes > 1 else (setup, 44)
        check(struct.unpack_from("<HH", source, pos) == (0x1105, 6 if name == "fast" else 3), "rate")
        radius = 40 if name == "wide" else 20
        samples = struct.unpack_from("<256H", source, pos + 4)
        check(all(v == int(radius * math.sin(i * math.pi / 512)) for i, v in enumerate(samples)), "waveform")
    if name == "base":
        baseline = setup, stream
    if name == "frequency":
        check((setup, stream) == baseline, "frequency alone")
    if name == "repeat":
        check(setup == baseline[0] and stream == baseline[1][:-8] * 7 + baseline[1][-8:], "repeat blocks")
    offset = 0
    count = 5 + len(hatch)
    for rank, prefix in enumerate(prefixes):
        if prefix:
            speed = struct.unpack_from("<HH", stream, offset + 10)
            check(speed == (12 if rank == 3 else 13, 2), "per-pass speed")
        offset += prefix
        check(struct.unpack_from("<HH", stream, offset) == (0x1106, int(rank == 0 and (table or name == "width"))), "wobble flag")
        for i in range(count):
            op, delay = struct.unpack_from("<H10xH", stream, offset + 4 + 16 * i)
            expected = (500 if op == 0xB000 else 300) + rank
            # Initial jump stays standard. Axis distances 499/500/501 and
            # diagonals (300,400)/(400,400) straddle the 500-bit threshold.
            if name == "jump" and i in (5, 11, 15):
                expected = 37
            if name == "combo" and rank == 0 and i in (2, 4):
                expected = 37
            check(delay == expected, f"{name} pass {rank+1} move {i} delay {delay}")
        offset += 4 + 16 * count
    print(name, passes * repeats * count, "packed moves PASS")
