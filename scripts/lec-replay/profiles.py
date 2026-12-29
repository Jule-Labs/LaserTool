"""Run from the checkout root. Synthetic profiles go through an anonymous pipe."""

import base64
import contextlib
import hashlib
import io
import json
import struct
import subprocess
from marking import check, run

# Exercise real validation and serialization, including the user-facing field names.
GENERATOR = r"""
import {readContainer,writeContainer} from './desktop/dat-container.mjs';
import {encodeDAT,decodeDAT} from './desktop/miyachi.mjs';
import {newProject} from './desktop/ui/project.mjs';
import assert from 'node:assert/strict';
const doc={paths:[{layer:'Square',closed:true,points:[{x:0,y:0},{x:20,y:0},{x:20,y:20},{x:0,y:20}]}]};
const layout=newProject(doc,{groups:[{dx:2,dy:3,items:[{index:0,dx:0,dy:0}]}]});
const base={EightBitWord:0,MarkSpeed:150,JumpSpeed:500,LaserPower:0,T1Frequency:5,T2PulseWidth:10,JumpDelay:100,MarkDelay:200,PolyDelay:30,LaserOn:80,LaserOff:120};
const variants={MarkSpeed:275,JumpSpeed:725,LaserPower:12.5,T1Frequency:20,T2PulseWidth:14,JumpDelay:134,MarkDelay:241,PolyDelay:53,LaserOn:96,LaserOff:137,EightBitWord:7,'LaserPower.1':12.5};
for(const managed of [false,true]){
 for(const [name,v] of Object.entries({baseline:0,...variants,combined:1,polygon:1})){
  const edits=name==='baseline'?{}:['combined','polygon'].includes(name)?variants:{[name]:v};
  const profile=Object.fromEntries(Object.entries({...base,...edits}).map(([key,v])=>['Profiles.'+key+(key.includes('.')?'':'.0'),v]));
  layout.layers[0].miyachi=profile;
  let data=encodeDAT(doc,layout,null,null,{managed});
  const read=decodeDAT(data).objects[0].values;
  for(const [key,val] of Object.entries(profile)) assert.equal(read[key],val,key);
  if(name==="polygon"){
    // Independent positive control. The application normally emits only 0 and 3.
    const model=readContainer(data);
    const path=model.records[1].properties.find(p=>p.key==="NativeOutlineList").bytes;
    assert.equal(path.readFloatLE(72),3);
    path.writeFloatLE(4,72);
    data=writeContainer(model);
  }
  console.log(JSON.stringify([managed,name,profile,data.toString('base64')]));
 }
}
"""
rows = subprocess.check_output(
    ["node", "--input-type=module"], input=GENERATOR.encode()
).splitlines()
digest = hashlib.sha256(b"\n".join(rows)).hexdigest()
check(
    digest == "9424d8f02dcdf75c5e75b19ba8bc0d1bfac20ad6c128aa1b3a7b646e7bc42d5d",
    "unexpected profile inputs",
)

# Offsets in the first two 144-byte firmware profiles, relative to vector +0x848.
fields = {
    "MarkSpeed": (0, "d"),
    "JumpSpeed": (8, "d"),
    "JumpDelay": (16, "i"),
    "MarkDelay": (20, "i"),
    "PolyDelay": (24, "i"),
    "LaserPower": (28, "f"),
    "LaserOff": (32, "i"),
    "LaserOn": (36, "i"),
    "T1Frequency": (48, "d"),
    "T2PulseWidth": (56, "d"),
    "EightBitWord": (64, "i"),
}


def verify(data, values, name, mapping=0, timing=50):
    records = []
    with contextlib.redirect_stdout(io.StringIO()):
        run(
            data,
            "dat",
            590,
            0,
            observe=lambda *args: records.append(args),
            power_map=mapping,
            timing=timing,
        )
    check(len(records) == 1, "object count")
    profile, setup, motion = records[0]
    for key, value in values.items():
        _, field, rank = key.split(".")
        pos, kind = fields[field]
        check(
            struct.unpack_from("<" + kind, profile, pos + 144 * int(rank))[0] == value,
            key,
        )

    def val(field):
        return values["Profiles." + field + ".0"]

    # Compare final packed fields, independently of the profile read-back.
    check(len(setup) == 56 and len(motion) == 92, "square packet sizes")

    def word(offset):
        return struct.unpack_from("<H", setup, offset)[0]

    for field, off, pairs in [
        ("JumpSpeed", 10, {500: (10, 5), 725: (11, 8)}),
        ("MarkSpeed", 18, {150: (13, 2), 275: (10, 3)}),
    ]:
        check((word(off), word(off + 2)) == pairs[val(field)], field)
    check(word(26) == val("LaserOn") and word(30) == val("LaserOff"), "laser delays")
    check(word(36) == val("T2PulseWidth") * 50 // timing, "pulse width")
    check(word(40) == 1000 // val("T1Frequency") * 50 // timing, "frequency")
    power = val("LaserPower")
    auxiliary = val("EightBitWord")
    check(word(46) == (auxiliary if mapping == 2 else int(power)), "first power field")
    check(
        word(52) == int(16 * (auxiliary if mapping == 1 else power)),
        "second power field",
    )
    delays = [struct.unpack_from("<H", motion, 16 + 16 * i)[0] for i in range(5)]
    expected = [val("JumpDelay")] + [val("MarkDelay")] * 4
    if name == "polygon":
        expected[2] = val("PolyDelay")
    check(delays == expected, "per-move delays")
    return setup, motion


outputs = {}
total = 0
for row in rows:
    managed, name, values, encoded = json.loads(row)
    data = base64.b64decode(encoded, validate=True)
    for mapping, timing in (
        [(0, 50), (1, 50), (2, 50), (0, 25)] if name == "combined" else [(0, 50)]
    ):
        result = verify(data, values, name, mapping, timing)
        key = (name, mapping, timing)
        if managed:
            check(outputs[key] == result, "writers disagree")
        else:
            outputs[key] = result
        if name in ("LaserPower.1", "PolyDelay", "EightBitWord"):
            check(
                result == outputs["baseline", 0, 50],
                "unexpected effect on ordinary Pen 0 path",
            )
        total += 1
        print("managed" if managed else "compact", name, mapping, timing, "PASS")
check(total == 36, "missing case")
print("PASS", total, "profile replays")
