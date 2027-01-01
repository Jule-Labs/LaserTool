"""Isolated Windows CE MEC_Write replay for the pinned 2.2.30.4 FPGA driver."""
import hashlib
import struct
import sys
import zipfile

import pefile
from unicorn import Uc, UC_ARCH_ARM, UC_MODE_ARM, UC_HOOK_CODE, UC_PROT_READ, UC_PROT_EXEC, UC_PROT_WRITE
from unicorn.arm_const import UC_ARM_REG_R0 as R, UC_ARM_REG_SP as SP, UC_ARM_REG_PC as PC, UC_ARM_REG_LR as LR

BASE = 0x10000000
STATE = 0x200000
DESCRIPTOR = STATE + 0x400
STACK = STATE + 0xF000


def verify(ok, reason):
    if not ok:
        raise ValueError(reason)


class Driver:
    """One guest per job. Stop after queueing, before the hardware consumer."""
    def __init__(self, capacity):
        with zipfile.ZipFile(sys.argv[1]) as z:
            dll = z.read("LECtemp/Drivers/FPGA.dll")
        verify(hashlib.sha256(dll).hexdigest() ==
               "bda1423f8ee6ee379fd178479f7843b27e3a2fbbd49c2888b4020d5b5cce1e02", "unexpected FPGA build")
        m = self.cpu = Uc(UC_ARCH_ARM, UC_MODE_ARM)
        m.mem_map(BASE, 0x10000, UC_PROT_READ | UC_PROT_EXEC)
        m.mem_write(BASE, pefile.PE(data=dll).get_memory_mapped_image())
        m.mem_map(STATE, 0x10000, UC_PROT_READ | UC_PROT_WRITE)
        self.capacity = capacity
        self.signals = 0
        self.queued = []
        self.error = None
        self.put(BASE+0x70A0, STATE)
        self.put(STATE+0x198, 16)
        self.put(STATE+0x19C, capacity)
        self.put(STATE+0x1BC, 1)
        m.hook_add(UC_HOOK_CODE, self.step)

    def put(self, address, value):
        self.cpu.mem_write(address, struct.pack("<I", value))

    def get(self, address):
        return int.from_bytes(self.cpu.mem_read(address, 4), "little")

    def step(self, m, address, size, user):
        a = address - BASE
        if 0x276C <= a <= 0x2834 or 0x51E8 <= a <= 0x524C or 0x4CFC <= a <= 0x4E5C:
            return
        if a == 0x3B70:
            self.signals += 1
        elif a == 0x6004:
            self.error = m.reg_read(R)
        elif a not in (0x5FB4, 0x60D4, 0x60C4):
            raise ValueError(f"unmodeled MEC_Write call {a:x}")
        m.reg_write(PC, m.reg_read(LR))

    def write(self, descriptor, size, reject):
        index = len(self.queued)
        verify(index < 16, "exhausted synthetic pool")
        slot = STATE + 0x14 + 12 * index
        self.put(slot, index * self.capacity)
        # Negative control: make the second segment unavailable to the driver.
        self.put(slot+8, 0 if reject else 1)
        m = self.cpu
        m.mem_write(DESCRIPTOR, descriptor)
        for i, value in enumerate((STATE, DESCRIPTOR, size)):
            m.reg_write(R+i, value)
        m.reg_write(SP, STACK)
        m.reg_write(LR, BASE+0x1000)
        m.emu_start(BASE+0x276C, BASE+0x1000, count=2000)
        verify(m.reg_read(PC) == BASE+0x1000 and m.reg_read(SP) == STACK, "driver timeout")
        if reject:
            verify(m.reg_read(R) == 0xFFFFFFFF and self.error == 0x46C, "segment rejection")
            return False
        verify(m.reg_read(R) == size and self.get(slot+4) == size, "queued byte count")
        verify(self.get(slot+8) & 255 == 2 and self.get(STATE+0x1B0) == index, "queue state")
        if index:
            verify(self.get(slot-4) >> 8 & 255 == index, "segment chain")
        self.queued.append(self.get(slot+4))
        return True
