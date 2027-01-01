"""Execute the fixed square in guest RAM, terminating all I/O in a fake CE driver."""
import contextlib
import hashlib
import io
import json
import sys
import subprocess
import struct
from pathlib import Path
from driver import Driver
from marking import B, O, S, SP, LR, PC, R, UC_HOOK_CODE, check, run


# ProcessJob, its vector methods, packet constructors and the FPGA interface.
# The guest cannot access a host OS handle, peripheral or socket.
CODE = (
    (0x4C630, 0x4C9BC), (0x4CA10, 0x4CA2C), (0x4CBC4, 0x4CCA4), (0x4CF34, 0x4D15C),
    (0x49230, 0x492AC), (0x496FC, 0x498A0), (0x4A25C, 0x4A290),
    (0x4A5A0, 0x4A5DC), (0x3984, 0x3AE0), (0x2B1C, 0x2FA0),
    (0xB9A8, 0xBE20), (0x3C508, 0x3C61C), (0x6D924, 0x6DA50),
    (0x6A3E0, 0x6A6FC), (0x6A784, 0x6ABEC),
)


def execute(m, manager, capacity, fail_begin=False):
    def word(addr):
        return int.from_bytes(m.mem_read(addr, 4), "little")

    def out(addr, value):
        m.mem_write(addr, struct.pack("<I", value))

    driver = Driver(capacity)
    handle = 0x1234
    pool = O + 0x6000
    out(manager + 0xC8, O)  # loaded job
    out(manager + 0xDC, 1)  # single asynchronous dispatch, no event thread
    out(manager + 0x108, O + 0x5000)
    out(O + 0x5004, O + 0x5100)
    out(O + 0x510C, handle)
    out(O + 0x5120, pool)
    packets = []
    writes = []
    failed = []
    trace = []

    def step(cpu, addr, size, user):
        a = addr - B
        if a in (0x4CA10, 0x4C9A0):
            trace.append("begin failed" if a == 0x4CA10 else "complete")
        if any(lo <= a <= hi for lo, hi in CODE):
            return
        x, y, z, t = [cpu.reg_read(R + i) for i in range(4)]
        sp = cpu.reg_read(SP)
        result = 0
        if a == 0x79AC0:  # DeviceIoControl
            dst, n = word(sp), word(sp+4)
            check(x == handle and not z and not t, "unexpected driver request")
            if (y, n) == (0x152008, 0x214):
                m.mem_write(dst, bytes(n))
                out(dst+4, capacity)
                out(word(sp+8), n)
                check(len(packets) < 5, "unexpected packet")
                packets.append(bytearray())
            elif (y, n) == (0x15200C, 4):
                out(dst, len(writes) * capacity)
            else:
                raise ValueError("unmodeled driver control")
            result = 1
        elif a == 0x79780:  # WriteFile receives a shared-pool descriptor
            check(x == handle and word(y) == len(writes) * capacity and word(y+4) == z, "write descriptor")
            check(0 < z <= capacity and len(writes) < 64, "segment bounds")
            writes.append(z)
            if not driver.write(bytes(m.mem_read(y, 8)), z, fail_begin and len(writes) == 2):
                failed.append(len(writes))
                out(t, 0)
            else:
                packets[-1].extend(m.mem_read(pool+word(y), z))
                out(t, z)
                result = 1
        elif a == 0x79450 and x == pool+len(writes)*capacity and 0 < z <= capacity:
            m.mem_write(x, bytes(m.mem_read(y, z)))
            result = x
        elif a not in (0x3D9C8, 0x3E600, 0x3EA94, 0x79490, 0x79420, 0x79430):
            # Only logging, index formatting and single-thread locks are stubbed.
            raise ValueError(f"unmodeled dispatch call {a:x}")
        cpu.reg_write(R, result)
        cpu.reg_write(PC, cpu.reg_read(LR))

    m.hook_add(UC_HOOK_CODE, step)
    m.reg_write(SP, S)
    m.reg_write(LR, B+0x1000)
    m.reg_write(R, manager)
    m.emu_start(B+0x4C630, B+0x1000, count=50000)
    check(m.reg_read(PC) == B+0x1000 and m.reg_read(SP) == S, "incomplete dispatch")
    check(m.reg_read(R) == 0, "unexpected ProcessJob result")
    check(trace == (["begin failed"] if fail_begin else ["complete"]), "unexpected exit branch")
    check(failed == ([2] if fail_begin else []), "fault injection")
    check(driver.signals == 1, "expected one queue notification")
    return list(map(bytes, packets)), {
        "queuedBytesPerSegment": driver.queued, "driverError": driver.error,
        "segmentCapacity": capacity, "attemptedWriteSizes": writes, "failedWrites": failed,
        "processReturn": m.reg_read(R), "exitBranch": trace[0],
    }


if __name__ == "__main__":
    data = subprocess.check_output(
        ["node", "--input-type=module", "-e",
         "import {makeProbe} from './desktop/lec-validation.mjs';process.stdout.write(makeProbe())"],
        cwd=Path(__file__).resolve().parents[2],
    )
    cases = {}
    packets = {}
    for name, mode, capacity, fault in (
        ("disabled", "disabled", 256, False),
        ("zero", None, 256, False),
        ("powered", "powered", 256, False),
        ("split", "powered", 32, False),
        ("failedBegin", "powered", 256, True),
    ):
        prepared = []
        with contextlib.redirect_stdout(io.StringIO()):
            blocks, result = run(
                data, "dat", 590, 0, probe=mode,
                observe=lambda profile, setup, motion: prepared.extend([setup, motion]),
                dispatch=lambda m, manager: execute(m, manager, capacity, fault),
            )
        packets[name] = blocks
        if fault:
            check(blocks == [packets["powered"][0], b""], "continued after failed begin")
        else:
            check([len(b) for b in blocks] == ([44, 4, 4] if mode == "disabled" else [44, 4, 56, 92, 4]), "packet sizes")
            check(blocks[1] == struct.pack("<I", 0x41) and blocks[-1] == struct.pack("<I", 0x42), "job framing")
            check(blocks[2:-1] == prepared, "driver bytes differ from preparation")
            check(blocks[:2]+blocks[-1:] == packets["disabled"], "framing changed")
            check(result["attemptedWriteSizes"] == [
                min(capacity, len(b)-pos) for b in blocks for pos in range(0, len(b), capacity)
            ], "segment sizes")
        result["acceptedBytes"] = sum(map(len, blocks))
        result["packetSHA256"] = [hashlib.sha256(b).hexdigest() for b in blocks if b]
        cases[name] = result

    check(packets["split"] == packets["powered"], "segmentation changed driver data")
    setup, motion = packets["powered"][2:4]
    check(motion == packets["zero"][3], "power affected motion")
    delta = {i: [struct.unpack_from("<H", b, i)[0] for b in [packets["zero"][2], setup]]
             for i in range(0, len(setup), 2) if setup[i:i+2] != packets["zero"][2][i:i+2]}
    check(delta == {46: [0, 12], 52: [0, 200]}, "driver power fields")
    moves = [struct.unpack_from("<Hhh", motion, i) for i in range(4, 84, 16)]
    check(moves == [(0xB000, -10000, -10000), (0xB003, 10000, -10000),
                    (0xB003, 10000, 10000), (0xB003, -10000, 10000),
                    (0xB003, -10000, -10000)], "driver square")
    report = {
        "boundary": "Windows CE WriteFile through emulated FPGA.dll MEC_Write queue, synthetic shared pool",
        "firmware": "LEC-1 2.2.30.4", "localDAT": hashlib.sha256(data).hexdigest(),
        "synthetic": {"powerMap": 0, "timing": 50, "power": 12.5, "KFactor": 590},
        "cases": cases, "changedSetupWordsByByteOffset": delta,
        "motion": [{"opcode": hex(op), "xRaw": x, "yRaw": y} for op,x,y in moves],
    }
    if sys.argv[2:] == ["--json"]:
        print(json.dumps(report, indent=2))
    else:
        for name, result in cases.items():
            print(name, result["attemptedWriteSizes"], result["exitBranch"], result["acceptedBytes"], "bytes")
        print("PASS emulated FPGA driver dispatch")
