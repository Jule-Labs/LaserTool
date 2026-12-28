const fs = require('node:fs'),
  w = require('wawoff2');
(async () => {
  const fonts = {};
  let notices = '';
  for (const name of ['inter', 'ibm-plex-mono', 'roboto-slab']) {
    const root = 'node_modules/@fontsource/' + name;
    notices += name + '\n' + fs.readFileSync(root + '/LICENSE', 'utf8') + '\n';
    for (const wt of [400, 700])
      for (const st of ['normal', 'italic']) {
        const file = root + '/files/' + name + '-latin-' + wt + '-' + st + '.woff2';
        if (fs.existsSync(file))
          fonts[[name, wt, st].join('-')] = Buffer.from(await w.decompress(fs.readFileSync(file))).toString(
            'base64',
          );
      }
  }
  for (const name of ['opentype.js', 'bwip-js', 'tiny-inflate', 'string.prototype.codepointat']) {
    for (const f of fs.readdirSync('node_modules/' + name).filter((f) => f.startsWith('LICENSE')))
      notices += name + '\n' + fs.readFileSync('node_modules/' + name + '/' + f, 'utf8') + '\n';
  }
  notices += fs
    .readFileSync('node_modules/clipper-lib/clipper.js', 'utf8')
    .split('\n')
    .slice(0, 65)
    .join('\n');
  fs.writeFileSync('../desktop/ui/draw-notices.txt', notices);
  require('esbuild').buildSync({
    stdin: {
      contents:
        "import clip from 'clipper-lib';import {parse} from 'opentype.js';import bwip from 'bwip-js/browser';const raw=bwip.raw;export {clip,parse,raw}; export const fonts=" +
        JSON.stringify(fonts),
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: 'esm',
    minify: true,
    outfile: '../desktop/ui/draw-lib.mjs',
  });
})();
