#!/usr/bin/env node
/*
 * Upload the full-HD videos to the R2 bucket that serves /media/* (functions/media/[[path]].js).
 *
 *   npm run upload:media                 upload new or changed files in media-hd/ to R2 (Cloudflare)
 *   node tools/upload-media.js --force   upload everything again
 *   node tools/upload-media.js --local   into the local R2 copy used by `wrangler pages dev`
 *   node tools/upload-media.js ep03      only matching files
 *   npm run media:hd                     encode:hd + upload:media in one go
 *
 * media-hd/wichita-lineman/ep01.mp4  ->  vertical-music-media/wichita-lineman/ep01.mp4  (video/mp4)
 * media-hd/trailer/trailer.mp4       ->  vertical-music-media/trailer/trailer.mp4
 * What was uploaded (sha1 + size per key) is remembered in media-hd/.uploaded-<remote|local>.json,
 * so unchanged files are skipped. Needs "npx wrangler login" (the Vertical Music account).
 * After an upload, build and deploy (npm run deploy): the ?v= hashes in series.json come from these files.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const BUCKET = 'vertical-music-media';
const ROOT = path.resolve(__dirname, '..');
const HD = path.join(ROOT, 'media-hd');
const WRANGLER = path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const args = process.argv.slice(2);
const LOCAL = args.includes('--local'), FORCE = args.includes('--force');
const ONLY = args.filter(a => !a.startsWith('--'));
const STATE = path.join(HD, `.uploaded-${LOCAL ? 'local' : 'remote'}.json`);

if (!fs.existsSync(HD)) { console.error('media-hd/ not found: run npm run encode:hd first'); process.exit(1); }
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const sha1 = f => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex');
const files = walk(HD).filter(f => /\.mp4$/i.test(f) && !/\.part\.mp4$/i.test(f))
  .map(f => ({ abs: f, key: path.relative(HD, f).split(path.sep).join('/') }))
  .filter(f => !ONLY.length || ONLY.some(o => f.key.includes(o)))
  .sort((a, b) => a.key.localeCompare(b.key));
if (!files.length) { console.error('no .mp4 files to upload in media-hd/'); process.exit(1); }

const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {};
let up = 0, skip = 0, bytes = 0;
console.log(`R2 bucket ${BUCKET} (${LOCAL ? 'local copy for wrangler pages dev' : 'Cloudflare'}):`);
for (const f of files) {
  const size = fs.statSync(f.abs).size, hash = sha1(f.abs);
  bytes += size;
  if (!FORCE && state[f.key] && state[f.key].sha1 === hash && state[f.key].size === size) { skip++; console.log(`  same  ${f.key}  ${(size / 1e6).toFixed(1)} MB`); continue; }
  const t0 = Date.now();
  let r;
  for (let attempt = 1; attempt <= 3; attempt++) {     // the R2 API sometimes answers 502: try again
    r = spawnSync(process.execPath, [WRANGLER, 'r2', 'object', 'put', `${BUCKET}/${f.key}`, '--file', f.abs,
      '--content-type', 'video/mp4', LOCAL ? '--local' : '--remote'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } });
    if (r.status === 0) break;
    const why = ((r.stderr || r.stdout || '').match(/ERROR[^\n]*/) || ['error'])[0].replace(/\x1b\[[0-9;]*m/g, '').slice(0, 160);
    console.warn(`  retry ${f.key} (attempt ${attempt} failed: ${why})`);
  }
  if (r.status !== 0) { console.error(`  FAIL  ${f.key}\n${(r.stderr || r.stdout || '').trim().slice(0, 600)}`); process.exit(1); }
  state[f.key] = { sha1: hash, size, at: new Date().toISOString() };
  fs.writeFileSync(STATE, JSON.stringify(state, null, 2) + '\n');
  up++;
  console.log(`  put   ${f.key}  ${(size / 1e6).toFixed(1)} MB in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
console.log(`${up} uploaded, ${skip} unchanged; ${files.length} files, ${(bytes / 1e6).toFixed(1)} MB in the bucket from media-hd/`);
