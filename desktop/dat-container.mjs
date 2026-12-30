// Packed managed LEC property database. Preserve metadata bytes and ordering,
// including duplicate keys, unknown types and non-zero property table words.
const limit = 10 * 1024 * 1024;
function check(value, message = 'Malformed DAT directory') {
  if (!value) throw Error(message);
}
export function readContainer(data) {
  check(Buffer.isBuffer(data) && data.length >= 8 && data.length <= limit, 'DAT must be 8 bytes to 10 MiB');
  const u = (p) => data.readUInt16LE(p),
    i = (p) => data.readInt32LE(p);
  const magic = u(0),
    count = u(2);
  check([0xf00d, 0xc0de, 0xfeed].includes(magic), 'Unrecognized DAT signature. Expected F00D, C0DE or FEED.');
  check(count >= 1 && count <= 512 && i(4) === 8);
  let cursor = 8 + 8 * count,
    budget = 65536;
  check(cursor <= data.length);
  const text = (raw) => raw.toString('latin1').split('\0')[0];
  const records = [];
  for (let a = 0; a < count; a++) {
    const start = i(8 + a * 8),
      size = i(12 + a * 8),
      end = start + size;
    check(start === cursor && size >= 206 && end <= data.length);
    const raw = data.subarray(start, start + 200),
      n = u(start + 200),
      table = i(start + 202);
    check(table === start + 206 && (budget -= n) >= 0 && n <= 4096);
    cursor = table + n * 8;
    check(cursor <= end);
    // WinLase 6 FEED samples reserve zero padding around the first record's properties.
    const job = magic === 0xfeed && a === 0;
    if (job) {
      check(text(raw) === 'LECJob' && n > 0 && cursor < end);
      if (i(table) === cursor + 8 && data.subarray(cursor, cursor + 8).every(v => !v)) cursor += 8;
    }
    // Some managed F00D job tables reserve a single unused entry.
    const reservedEntry = magic === 0xf00d && a === 0 && text(raw) === 'LanmarkControls.LECJob' &&
      n > 0 && cursor + 8 <= end && i(table) === cursor + 8 &&
      data.subarray(cursor,cursor+8).every(v=>v===0);
    if (reservedEntry) cursor += 8;
    const first = cursor;
    const properties = [];
    for (let j = 0; j < n; j++) {
      const header = i(table + j * 8),
        word = i(table + j * 8 + 4);
      check(header === cursor && header + 110 <= end);
      const length = i(header),
        offset = i(header + 104),
        slot = u(header + 108);
      check(length >= 0 && offset === header + 110 && offset + length <= end);
      const names = data.subarray(header + 4, header + 104);
      cursor = offset + length;
      properties.push({
        header,
        offset,
        slot,
        word,
        names,
        group: text(names.subarray(0, 50)),
        key: text(names.subarray(50)),
        bytes: data.subarray(offset, cursor),
      });
    }
    if (job && end - cursor === first && data.subarray(cursor, end).every(v => !v)) cursor = end;
    check(cursor === end);
    records.push({ type: text(raw), raw, start, size, properties, ...(reservedEntry ? {reservedEntry:true} : {}) });
  }
  check(cursor === data.length, 'Trailing DAT data');
  return { magic, records };
}
export function fromRecords(tuples) {
  return {
    magic: 0xf00d,
    records: tuples.map(([type, ps]) => ({
      type,
      properties: ps.map(([key, bytes, group = '', slot = 0]) => ({ group, key, slot, bytes })),
    })),
  };
}
export function writeContainer({ magic, records }) {
  check([0xf00d, 0xc0de].includes(magic) && records.length && records.length <= 512);
  let size = 8,
    budget = 65536;
  for (const rec of records) {
    check(rec.properties.length <= 4096 && (budget -= rec.properties.length) >= 0);
    if (rec.reservedEntry) {
      check(magic === 0xf00d && rec === records[0] && rec.type === 'LanmarkControls.LECJob' && rec.properties.length > 0);
      size += 8;
    }
    size += 214;
    for (const p of rec.properties) {
      check(Buffer.isBuffer(p.bytes));
      size += 118 + p.bytes.length;
    }
  }
  check(size <= limit, 'DAT exceeds 10 MiB');
  const data = Buffer.alloc(size);
  const u = (p, v) => data.writeUInt16LE(v, p),
    i = (p, v) => data.writeInt32LE(v, p);
  const label = (p, s, n) => {
    check(typeof s === 'string' && s.length <= n && /^[ -~]*$/.test(s), 'Invalid DAT metadata name');
    data.write(s, p, n, 'ascii');
  };
  const name = (p, s, n, raw) => {
    if (raw && raw.length === n && raw.toString('latin1').split('\0')[0] === s) raw.copy(data, p);
    else label(p, s, n);
  };
  u(0, magic);
  u(2, records.length);
  i(4, 8);
  let cursor = 8 + records.length * 8;
  records.forEach(({ type, raw, properties }, a) => {
    const start = cursor,
      table = start + 206;
    i(8 + a * 8, start);
    name(start, type, 200, raw);
    u(start + 200, properties.length);
    i(start + 202, table);
    cursor = table + properties.length * 8 + (records[a].reservedEntry ? 8 : 0);
    properties.forEach(({ key, group, slot, word, names, bytes }, j) => {
      i(table + j * 8, cursor);
      i(table + j * 8 + 4, word ?? 0);
      i(cursor, bytes.length);
      name(cursor + 4, group, 50, names?.subarray(0, 50));
      name(cursor + 54, key, 50, names?.subarray(50));
      i(cursor + 104, cursor + 110);
      u(cursor + 108, slot);
      cursor += 110;
      bytes.copy(data, cursor);
      cursor += bytes.length;
    });
    i(12 + a * 8, cursor - start);
  });
  return data;
}
