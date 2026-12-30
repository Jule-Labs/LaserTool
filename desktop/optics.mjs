import { tolerance } from './stroke-fit.mjs';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { parseCTB } from './ctb.mjs';
const digest = (b) => createHash('sha256').update(b).digest('hex');
const limit = 8 * 1024 * 1024;
function parse({ ctb, txt, stem }) {
  const bytes = Buffer.from(ctb, 'base64'),
    description = Buffer.from(txt, 'base64');
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(description);
  } catch {
    text = new TextDecoder('windows-1252').decode(description);
  }
  return { ...parseCTB(bytes, text, stem), sha: digest(bytes) };
}
export async function readPairs(paths, read) {
  if (!paths.length || paths.length > 128) throw Error('Choose up to 64 CTB and TXT pairs.');
  const pairs = new Map(),
    directories = new Map();
  for (const file of paths) {
    const dir = path.dirname(file),
      extension = path.extname(file),
      stem = path.basename(file, extension),
      ext = extension.toLowerCase();
    if (!['.ctb', '.txt'].includes(ext) || stem.startsWith('._'))
      throw Error('Select CTB or TXT lens files.');
    const id = path.join(dir, stem.toLowerCase());
    if (!pairs.has(id)) pairs.set(id, { stem, dir });
    const pair = pairs.get(id);
    if (pair[ext]) throw Error('Duplicate file for ' + stem);
    pair[ext] = file;
  }
  if (pairs.size > 64) throw Error('Import at most 64 pairs.');
  const results = [];
  for (const pair of pairs.values()) {
    const { dir, stem } = pair;
    for (const ext of ['.ctb', '.txt']) {
      if (!pair[ext]) {
        if (!directories.has(dir)) directories.set(dir, await fs.readdir(dir));
        const matches = directories.get(dir).filter((n) => n.toLowerCase() === stem.toLowerCase() + ext);
        if (matches.length !== 1)
          throw Error('Need exactly one matching ' + stem + ext + ' in the same folder.');
        pair[ext] = path.join(dir, matches[0]);
      }
      if (!(await fs.lstat(pair[ext])).isFile()) throw Error('Choose regular files, not links.');
    }
    const bytes = await read(pair['.ctb'], 33946, true),
      text = await read(pair['.txt'], 65536, true);
    const entry = {
      stem,
      ctb: bytes.toString('base64'),
      txt: text.toString('base64'),
      id: digest(Buffer.concat([bytes, text])),
    };
    parse(entry);
    results.push(entry);
  }
  return results;
}
export function optics(store, readProfiles, dialog, window, read) {
  const key = 'miyachi-optics.json';
  async function load() {
    try {
      return await store.read(key, limit);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      return { lenses: [], posts: [] };
    }
  }
  async function state() {
    const config = await readProfiles();
    const profile = config.profiles.find((p) => p.id === config.active && p.kind === 'dat');
    const db = await load();
    const choice = db.posts.find((p) => p.id === profile?.id) || {
      id: profile?.id,
      managed: true,
      fieldUnits: false,
      lens: '',
    };
    const entry = db.lenses.find((l) => l.id === choice.lens);
    if (choice.lens && !entry) throw Error('Missing selected lens');
    const lens = entry && parse(entry);
    if (choice.fieldUnits && (!lens || lens.is3D)) throw Error('Field units require a 2D lens.');
    return { db, profile, choice, lens };
  }
  async function options() {
    const { choice, lens } = await state();
    const { fieldUnits, managed } = choice,
      scale = fieldUnits ? lens.calfactor : 1000;
    return {
      scale,
      table: lens ? lens.stem+'.ctb' : null,
      factor: lens?.calfactor ?? null,
      nativeFill: choice.nativeFill === true,
      toleranceMM: tolerance(choice.toleranceMM),
      connected: choice.connected === true,
      managed,
      fieldUnits,
      label:
        (managed ? 'Managed schema' : 'Compact') +
        ' · ' +
        (fieldUnits ? scale + ' bits/mm (experimental)' : '1,000 bits/mm assumed for editing') +
        (choice.connected === true ? ' · connected strokes' : '') +
        (choice.nativeFill ? ' · native combined fills' : '') +
        (choice.toleranceMM ? ' · fit ' + choice.toleranceMM + ' mm' : '') +
        (lens ? ' · ' + lens.stem : ''),
    };
  }
  async function run(action, input = {}) {
    const { db, profile, choice } = await state();
    if (action === 'optics-info') return options();
    if (action === 'optics-notes') {
      const { lens } = await state();
      if (!lens) throw Error('Choose and apply a lens in Setup → Lens tables first.');
      return {
        'Lens.CorrTablePath': lens.stem + '.ctb',
        'Lens.FocalLength': lens.focallength,
        'Lens.Aperture': lens.aperture,
        'Lens.KFactor': lens.calfactor,
      };
    }
    if (action === 'optics-grid') {
      const entry = db.lenses.find((l) => l.id === input.id);
      if (!entry) throw Error('Choose an imported lens');
      return parse(entry);
    }
    if (action === 'optics-import') {
      const pick = await dialog.showOpenDialog(window(), {
        title: 'Select lens tables or matching descriptions',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Lens profiles', extensions: ['ctb', 'txt'] }],
      });
      if (pick.canceled || !pick.filePaths.length) return null;
      const entries = await readPairs(pick.filePaths, read);
      for (const e of entries) if (!db.lenses.some((l) => l.id === e.id)) db.lenses.push(e);
      if (db.lenses.length > 64) throw Error('The local library holds up to 64 lenses.');
      await store.write(key, db, limit);
      return entries.map((e) => e.id);
    }
    if (action === 'optics-apply') {
      if (!profile || profile.id !== input.id) throw Error('Select a DAT machine and reopen this panel.');
      const entry = db.lenses.find((l) => l.id === input.lens);
      if (input.lens && !entry) throw Error('Unknown lens.');
      if (entry && parse(entry).is3D) throw Error('Extended tables are inspection only.');
      if (input.fieldUnits && !entry) throw Error('Choose a 2D lens for field units.');
      if(input.nativeFill && !input.managed) throw Error('Native fill requires the managed DAT schema.');
      db.posts = db.posts.filter((p) => p.id !== profile.id);
      db.posts.push({
        id: profile.id,
        lens: entry?.id || '',
        fieldUnits: !!input.fieldUnits,
        managed: !!input.managed,
        nativeFill: input.nativeFill === true,
        toleranceMM: tolerance(input.toleranceMM),
        connected: input.connected === true,
      });
      await store.write(key, db, limit);
      return options();
    }
    if (action === 'optics-remove') {
      const ids = new Set((await readProfiles()).profiles.filter((p) => p.kind === 'dat').map((p) => p.id));
      db.posts = db.posts.filter((p) => ids.has(p.id));
      if (db.posts.some((p) => p.lens === input.id))
        throw Error('Detach this lens from its DAT profiles before removing it.');
      db.lenses = db.lenses.filter((l) => l.id !== input.id);
      await store.write(key, db, limit);
    }
    if (!['optics-list', 'optics-remove'].includes(action)) throw Error('Unknown optics action');
    return {
      profile,
      choice,
      lenses: db.lenses.map((e) => {
        const { name, stem, is3D, calfactor } = parse(e);
        return { id: e.id, name, stem, is3D, calfactor };
      }),
    };
  }
  return { options, run };
}
