"""LEC-1 2.2.30.4 outline preparation regression. Pinned synthetic fixtures only.

Enable outline processing in guest memory only. Standalone runs stop at
preparation. dispatch.py may continue the pinned square inside Unicorn with
a simulated driver. No firmware is distributed.
"""

import math, sys, hashlib, zipfile, pefile, struct
from pathlib import Path
from unicorn import (
    Uc,
    UC_ARCH_ARM,
    UC_MODE_ARM,
    UC_HOOK_CODE,
    UC_PROT_READ,
    UC_PROT_EXEC,
    UC_PROT_WRITE,
)
from unicorn.arm_const import (
    UC_ARM_REG_R0 as R,
    UC_ARM_REG_SP as SP,
    UC_ARM_REG_LR as LR,
    UC_ARM_REG_PC as PC,
)

with zipfile.ZipFile(sys.argv[1]) as z:
    dll = z.read("LECtemp/mrklibCE.dll")
if (
    hashlib.sha256(dll).hexdigest()
    != "d06d103f675b24e78d48bc1eb3bf2d0caf772d8931241a253dcbd60ac425536a"
):
    raise ValueError("Unexpected build")
image = pefile.PE(data=dll).get_memory_mapped_image()
B = 0x100000
O = 0x301000
S = 0x31F000
H = 0x800000


def check(cond, msg):
    if not cond:
        raise ValueError(msg)


def run(
    data, ext, cal, expected, control=False, *, observe=None, power_map=0, timing=50, fill_moves=None, fill_first=False,
    prefixes=(0,), repeats=1, probe=None, dispatch=None
):
    if probe is not None or dispatch is not None:
        check(probe in (None, "disabled", "powered") and hashlib.sha256(data).hexdigest() == FIXTURES["final-true.dat"], "probe identity")
    m = Uc(UC_ARCH_ARM, UC_MODE_ARM)
    m.mem_map(B, 0x100000, UC_PROT_READ | UC_PROT_EXEC)
    m.mem_write(B, image)
    m.mem_map(0x300000, 0x20000, UC_PROT_READ | UC_PROT_WRITE)
    m.mem_map(H, 0x400000, UC_PROT_READ | UC_PROT_WRITE)
    w = m.reg_write
    r = m.reg_read

    def word(addr):
        return int.from_bytes(m.mem_read(addr, 4), "little")

    def string(addr):
        return bytes(m.mem_read(addr, 128)).split(b"\0")[0]

    def out(addr, v):
        m.mem_write(addr, v.to_bytes(4, "little"))

    m.mem_protect(B + 0x82000, 0x69000, UC_PROT_READ | UC_PROT_WRITE)
    manager = O + 0x1000
    for ptr in [manager, manager + 0x100, manager + 0x200]:
        out(ptr + (16 if ptr == manager + 0x200 else 4), ptr + 0x100)
    out(manager + 0x300 + 0x360, cal)
    # Synthetic LaserConfig. The default timing matches the constructor.
    out(manager + 0x200 + 12, O + 0x3000)
    out(O + 0x3000 + 0x3C8, timing)
    out(O + 0x3000 + 0x398, power_map)
    filename = O + 0x2000
    m.mem_write(filename, ("offline." + ext + "\0").encode("utf-16le"))

    def wide(addr):
        return bytes(m.mem_read(addr, 64)).decode("utf-16le", "replace").split("\0")[0]

    def dbl(x, y):
        return struct.unpack("<d", struct.pack("<II", x, y))[0]

    def give(v):
        lo, hi = struct.unpack("<II", struct.pack("<d", v))
        w(R, lo)
        w(R + 1, hi)

    scales = []
    heap = H
    objects = []
    done = []
    ranges = [
        (0xBE24, 0xC214),
        (0x402B0, 0x40438),
        (0x405B8, 0x40848),
        (0x487A0, 0x48868),
        (0x490E0, 0x491A8),
        (0x4D594, 0x4D6EC),
        (0x4957C, 0x496AC),
        (0x3C4B4, 0x3C4F4),
        (0x3D3C8, 0x3D418),
        (0x3D2A4, 0x3D2F4),
        (0x40B40, 0x40D14),
        (0x40038, 0x400B0),
        (0x3ECF8, 0x3EDC8),
        (0x4043C, 0x40468),
        (0x433E4, 0x4348C),
        (0xC7F4, 0xC8E0),
        (0x397C, 0x3980),
        (0x2CB0, 0x2D34),
        (0xBD38, 0xBDAC),
        (0x4A5E0, 0x4AAE8),
        (0x4D75C, 0x4DC6C),
        (0x4A294, 0x4A5DC),
        (0x17C84, 0x17CB8),
        (0x17E64, 0x17E80),
        (0x5AC8, 0x5B24),
        (0x68E8, 0x6BB0),
        (0x27FC, 0x2990),
        (0x30C8, 0x31B8),
        (0xC8E8, 0xCAAC),
        (0x6014, 0x6020),
        (0xB14C, 0xB1C8),
        (0x2AC0, 0x2C00),
        (0xB2FC, 0xB9A4),
        (0x2C00, 0x2DA8),
        (0x41348, 0x42BB0),
        (0x3C500, 0x3D430),
        (0x432E0, 0x43438),
        (0x43498, 0x436AC),
        (0x436D8, 0x43880),
        (0xB9E0, 0xBC00),
        (0x43A18, 0x43C58),
        (0x43B30, 0x43C58),
        (0x488A4, 0x48EB0),
        (0x31B8, 0x32C8),
        (0x17D34, 0x17DD8),
        (0x5B90, 0x5E64),
        (0x6BB0, 0x9A6C),
        (0x2990, 0x2A34),
        (0x33CC, 0x3758),
        (0x44080, 0x4410C),
        (0x40568, 0x405B4),
    ]
    for i, v in enumerate(
        [
            0x822E8,
            0x822F8,
            0x822A0,
            0x822A8,
            0x822E4,
            0x822DC,
            0x822F0,
            0x82264,
            0x82294,
            0x82290,
            0x820F4,
            0x82274,
            0x822D8,
            0x8227C,
            0x8228C,
            0x822EC,
            0x822D4,
            0x82280,
            0x822D0,
            0x822A4,  # crunchlib sin for wobble tables
        ]
    ):
        out(B + v, B + 0x79000 + i * 4)

    emitted = []
    allocations = {}

    def step(m, addr, size, _):
        nonlocal heap
        a = addr - B
        if a not in (
            0x3C620,
            0x3C7D0,
            0x17C84,
            0x4A9CC,
            0x4A5E0,
            0x4AA6C,
            0xC91C,
        ) and any(lo <= a <= hi for lo, hi in ranges):
            return
        x, y, z, t = [r(R + i) for i in range(4)]
        if a == 0x17C84:
            objects.append(x)
            emitted.append([])
        if a in (0x3C620, 0x3C7D0):
            emitted[-1].append(
                (
                    0 if a == 0x3C620 else 3,
                    *struct.unpack("<hh", struct.pack("<HH", y & 65535, z & 65535)),
                )
            )
        if a == 0x4A9CC:
            done.append(x)
        if a == 0x4A5E0:
            scales.append(dbl(z, t))
        if a == 0x4AA6C:
            print("scale transform", hex(r(R + 4) - B))
        if a == 0xC91C:
            print("rebuilding bounds")
        if a in (0x79440, 0x40D34):
            allocations[heap] = x
            w(R, heap)
            heap += (x + 7) & ~7
            check(heap <= H + 0x400000, "heap")
        elif a == 0x79450 and z <= 2000000:
            m.mem_write(x, bytes(m.mem_read(y, z)))
        elif a == 0x793D0 and z <= 2000000:
            m.mem_write(x, bytes([y & 255]) * z)
        elif a == 0x793E0:
            w(R, int(string(x) != string(y)))
        elif a == 0x79460:
            m.mem_write(x, string(y) + b"\0")
        elif a == 0x79480:
            w(R, len(string(x)))
        elif a == 0x799B0 and y == 46:
            idx = string(x).rfind(b".")
            w(R, x + idx if idx >= 0 else 0)
        elif a in (0x793F0, 0x40D58, 0x79400, 0x79410, 0x79420, 0x79430):
            pass
        elif a == 0x79740 and x == filename and y == 0x80000000:
            w(R, 77)
        elif a == 0x79750 and x == 77:
            out(y + 36, len(data))
            w(R, 1)
        elif a == 0x41000:
            w(R, 0x400000)
        elif a == 0x79760 and x == 77 and z == len(data) and y == H:
            m.mem_write(y, data)
            # Only the ephemeral guest copy has the requested flags changed.
            for record in range(1, struct.unpack_from("<H", data, 2)[0]):
                off = word(y + 8 + 8 * record)
                n, table = struct.unpack_from("<HI", data, off + 200)
                flags = set()
                for j in range(n):
                    h = word(y + table + j * 8)
                    key = string(y + h + 54)
                    if probe == "powered" and key == b"LaserPower" and data[h+108:h+110] == bytes(2):
                        pos = word(y + h + 104)
                        check(word(y+h) == 4 and data[pos:pos+4] == bytes(4), "zero probe input")
                        m.mem_write(y+pos, struct.pack("<f", 12.5))
                    if key in (
                        b"MarkOutline",
                        b"InternalEnable",
                        b"ExternalEnable",
                        b"MarkFill",
                    ):
                        pos = word(y + h + 104)
                        check(
                            word(y + h) == 1 and data[pos] == 0, "disabled inputs only"
                        )
                        flags.add(key)
                        if probe != "disabled" and (key in (b"MarkOutline", b"InternalEnable") or (fill_moves is not None and key == b"MarkFill")):
                            m.mem_write(y + pos, bytes([1]))
                check(len(flags) == 4, "missing flags")
            out(t, z)
            w(R, 1)
        elif a == 0x79700 and x == 77:
            w(R, 1)
        elif a == 0x794C0 and z == 3:
            m.mem_write(x, bytes(m.mem_read(y, 6)))
        elif a == 0x799D0:
            w(R, int(wide(x) != wide(y)))
        elif a == 0x799A0 and y == 92 and x == filename:
            w(R, 0)
        elif a == 0x7900C:
            w(
                R,
                int(
                    struct.unpack("<f", struct.pack("<I", x))[0]
                    < struct.unpack("<f", struct.pack("<I", y))[0]
                ),
            )
        elif a in (0x79010, 0x79014) and x < 0x80000000:
            give(x)
        elif a == 0x79018:
            give(dbl(x, y) * dbl(z, t))
        elif a == 0x7901C:
            w(R, int(dbl(x, y) > dbl(z, t)))
        elif a in (0x79020, 0x79024):
            f, g = struct.unpack("<ff", struct.pack("<II", x, y))
            w(
                R,
                struct.unpack(
                    "<I", struct.pack("<f", f * g if a == 0x79020 else f + g)
                )[0],
            )
        elif a == 0x79028:
            check(x != 0, "invalid timing")
            w(R, y // x)
            w(R + 1, y % x)
        elif a == 0x7902C:
            check(dbl(z, t) != 0, "zero speed or timing divisor")
            give(dbl(x, y) / dbl(z, t))
        elif a == 0x79030:
            give(math.ceil(dbl(x, y)))
        elif a == 0x79034:
            w(R, int(dbl(x, y)) & 0xFFFFFFFF)
        elif a == 0x79038:
            f, g = struct.unpack("<ff", struct.pack("<II", x, y))
            w(R, struct.unpack("<I", struct.pack("<f", f - g))[0])
        elif a == 0x7903C:
            give(struct.unpack("<f", struct.pack("<I", x))[0])
        elif a == 0x79040:
            w(R, int(dbl(x, y) == dbl(z, t)))
        elif a == 0x79044:
            give(dbl(x, y) + dbl(z, t))
        elif a == 0x7904C:
            give(math.sin(dbl(x, y)))
        elif a == 0x79048:
            give(math.sqrt(dbl(x, y)))
        elif a == 0x79008:
            w(R, int(dbl(x, y) != dbl(z, t)))
        elif a == 0x79004:
            w(R, int(struct.unpack("<f", struct.pack("<I", x))[0]) & 0xFFFFFFFF)
        elif a == 0x79000:
            w(
                R,
                struct.unpack(
                    "<I",
                    struct.pack("<f", struct.unpack("<d", struct.pack("<II", x, y))[0]),
                )[0],
            )
        elif any(lo <= a <= hi for lo, hi in ranges):
            return
        else:
            raise RuntimeError(
                "unexpected "
                + hex(a)
                + " from "
                + hex(r(LR) - B)
                + " "
                + str(list(map(hex, [x, y, z, t])))
            )
        w(PC, r(LR))

    preparation_hook = m.hook_add(UC_HOOK_CODE, step)

    def call(addr, args):
        w(SP, S)
        w(LR, B + 0x1000)
        for i, v in enumerate(args):
            w(R + i, v)
        try:
            m.emu_start(B + addr, B + 0x1000, count=6000000)
        except Exception:
            print(
                "pc",
                hex(r(PC) - B),
                "lr",
                hex(r(LR) - B),
                "constructed",
                objects,
                "postprocess",
                done,
            )
            raise
        check(r(PC) == B + 0x1000 and r(SP) == S, "incomplete")
        return r(R)

    check(call(0x487A0, [O, manager]) == O, "job construction")
    result = call(0x490E0, [O, 0, filename])
    count = (word(O + 16) - word(O + 12)) // 4
    print(
        ext,
        "setting",
        cal,
        "result",
        result,
        "scale",
        scales,
        "objects",
        count,
        "postprocess",
        done,
    )
    check(result == expected, "unexpected loader status")
    check(count == len(objects) and done == [0] * count, "postprocess failure")
    if expected:
        check(count == 0, "unexpected objects")
        return
    factor = cal * 0.001 if ext == "job" else 1.0
    check(scales == [factor], "scale mismatch")
    check(
        count == struct.unpack_from("<H", data, 2)[0] - 1 and count > 0,
        "missing object",
    )
    for index, obj in enumerate(objects, 1):
        check(word(word(O + 12) + 4 * (index - 1)) == obj, "object order")
        check(word(obj) == B + 0x7BEF0, "wrong vector vtable")
        check(bytes(m.mem_read(obj + 0x778, 2)) == bytes([int(probe != "disabled"), int(fill_moves is not None)]), "mark flags")
        print(
            "profile",
            struct.unpack("<dd", m.mem_read(obj + 0x848, 16)),
            struct.unpack("<f", m.mem_read(obj + 0x864, 4)),
        )
        if probe == "disabled":
            check(emitted == [[]], "disabled probe emitted moves")
            check(all(word(obj+i) == 0 for i in (0xD60, 0xD64)), "unexpected disabled buffer")
            print("disabled probe: no setup or motion buffer")
        else:
            print("buffer sizes", [word(word(obj+i)+4) for i in (0xD60, 0xD64)])
        offset, size = struct.unpack_from("<II", data, 8 + index * 8)
        n, table = struct.unpack_from("<HI", data, offset + 200)
        payload = None
        for i in range(n):
            (h,) = struct.unpack_from("<I", data, table + i * 8)
            length, group, key, pos = struct.unpack_from("<I50s50sI", data, h)
            if key.split(b"\0")[0] == b"NativeOutlineList":
                payload = data[pos : pos + length]
        check(payload and len(payload) % 12 == 0, "outline")
        raw = bytes(m.mem_read(word(obj + 0x72C), word(obj + 0x734) * 4))
        if control:
            check(
                [op for op, x, y in struct.iter_unpack("<fff", raw[:48])]
                == [32, 33, 34, 35],
                "recomputed bounds",
            )
            raw = raw[48:]
        check(len(raw) == len(payload), "length changed")
        if factor == 1.0:
            check(raw == payload, "data changed")
        points = list(struct.iter_unpack("<fff", raw))
        for (op, x, y), (code, u, v) in zip(
            points, struct.iter_unpack("<fff", payload)
        ):
            check(
                op == code
                and abs(x - u * factor) < 0.002
                and abs(y - v * factor) < 0.002,
                "coordinate changed",
            )
        moves = [
            (0 if op == 0 else 3, int(x), int(y))
            for op, x, y in points
            if op in (0, 3, 4, 5, 6)
        ]
        if probe == "disabled":
            check(len(moves) == 5, "disabled geometry missing")
            continue
        if fill_moves is not None:
            moves = fill_moves + moves if fill_first else moves + fill_moves
        check(moves * len(prefixes) == emitted[index - 1], "emitted path mismatch")
        if observe is None:
            check(
                struct.unpack("<f", m.mem_read(obj + 0x864, 4))[0] == 0, "nonzero power"
            )
        for slot in (0xD60, 0xD64):
            buf = word(obj + slot)
            check(0 < word(buf + 4) <= allocations[word(buf)], "buffer capacity")
        # Inspect actual signed coordinates and command kinds after packing.
        stream = m.mem_read(word(buf), word(buf + 4))
        # Cut & Clean embeds profile setup before each pass. Identical
        # repeats copy the prepared blocks without revisiting geometry.
        offset = 0
        for prefix in list(prefixes) * repeats:
            offset += prefix
            check(offset + 4 + 16 * len(moves) <= len(stream), "short pass")
            packed = [
                struct.unpack_from("<Hhh", stream, offset + 4 + 16 * i)
                for i in range(len(moves))
            ]
            check(packed == [(0xB000 + op, x, y) for op, x, y in moves], "packed path mismatch")
            offset += 4 + 16 * len(moves)
        check(len(stream) == offset + 8, "command length")
        if observe is not None:
            setup = word(obj + 0xD60)
            observe(
                bytes(m.mem_read(obj + 0x848, 288)),
                bytes(m.mem_read(word(setup), word(setup + 4))),
                bytes(stream),
            )
        print("verified moves", len(moves))
        print("vector", index, "triples", len(points), "first XY", points[0][1:])
    if dispatch is not None:
        m.hook_del(preparation_hook)
        return dispatch(m, manager)
    return points


# Only generated offline fixtures. All controller settings here are synthetic.


FIXTURES = {
    "field-false.dat": "34f65be761574c96fa1666421f5e64167b044881e06ff00e2dd783bb1c409819",
    "field-true.dat": "8d68327a3cb6f6c0d21aee5a10c4f3f13af20f66d8e76f5adc4b38995d7501fb",
    "final-false.dat": "7a4688266d42136c5c3ee76afe8993def8056ec3d2e5eeaca37c5ed70ab8c7ec",
    "final-true.dat": "2d16b246b15b9edc9863453e4ee7ab8455a48a4d6441ca7ca8104a63403a1828",
    "mixed-false.dat": "7ae4c4cb9d5495e10f26b4d179032c4fc7020d29a9145437a32715d9c46b645d",
    "mixed-true.dat": "8c3ec6ed7d5e35f71e7eab24a1bc13a705d00f182f92649cc4d71e158ffb9a24",
}


def fixture(name):
    data = (Path(sys.argv[2]) / name).read_bytes()
    check(8 <= len(data) <= 2000000 and data[:2] == b"\x0d\xf0", "fixture")
    check(hashlib.sha256(data).hexdigest() == FIXTURES[name], "unexpected input")
    print(name, hashlib.sha256(data).hexdigest()[:16])
    return data


if __name__ == "__main__":
    for name in [
        stem + "-" + mode + ".dat"
        for mode in ("false", "true")
        for stem in ("final", "field", "mixed")
    ]:
        run(fixture(name), "dat", 590, 0)

    # Same immutable input, three independent guest instances. The powered
    # positive control is confined to guest RAM and stops at command packing.
    square = fixture("final-true.dat")
    run(square, "dat", 590, 0, probe="disabled")
    results = []
    for mode in (None, "powered"):
        run(square, "dat", 590, 0, probe=mode, observe=lambda *row: results.append(row))
    (p0, setup0, motion0), (p1, setup1, motion1) = results
    check(motion0 == motion1 and len(motion1) == 92, "power altered geometry or delays")
    check(len(setup0) == len(setup1) == 56, "setup size")
    check(struct.unpack_from("<f", p0, 28)[0] == 0 and struct.unpack_from("<f", p1, 28)[0] == 12.5, "guest profile power")
    expected = bytearray(setup0)
    for offset, value in [(46, 12), (52, 200)]:
        check(struct.unpack_from("<H", setup0, offset)[0] == 0, "baseline power")
        struct.pack_into("<H", expected, offset, value)
    check(setup1 == expected, "power map 0 setup delta")
    print("PASS disabled / enabled zero / enabled 12.5 guest comparison")
