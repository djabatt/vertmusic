#!/usr/bin/env node
/*
 * Thumbnails: first *visible* frame of every episode -> series/<slug>/thumbs/epNN.jpg
 *
 *   npm run thumbs              (builds series.json, makes missing thumbs, rebuilds)
 *   node tools/thumbs.js --force   overwrite existing thumbs
 *
 * Needs ffmpeg on PATH. Leading black frames are skipped with ffmpeg's blackdetect filter
 * (Wichita EP03 opens on 0.25 s of black, for example).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FORCE = process.argv.includes('--force');
const WIDTH = 540;          // thumbs are shown at most ~200 px wide; 540 keeps them sharp on 3x screens and usable as a cover fallback
const QUALITY = 6;          // ffmpeg -q:v (2 = best, 31 = worst); ~6 lands around 30-60 KB at 540x960
const SCAN_SECONDS = 15;    // how far into the video to look for the end of a black opening

try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); }
catch (e) {
  console.error('ffmpeg was not found on PATH. Install it (e.g. "winget install Gyan.FFmpeg"), open a new terminal, and run again.');
  process.exit(1);
}

const jsonPath = path.join(ROOT, 'series.json');
if (!fs.existsSync(jsonPath)) { console.error('series.json not found. Run "npm run data" first.'); process.exit(1); }
const { series } = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

/* Returns the time (s) of the first non-black frame. */
function firstVisible(input) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-t', String(SCAN_SECONDS), '-i', input, '-an',
    '-vf', 'blackdetect=d=0.04:pix_th=0.10', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /black_start:([\d.]+)\s+black_end:([\d.]+)/.exec(r.stderr || '');
  if (m && parseFloat(m[1]) < 0.1) return parseFloat(m[2]) + 0.15;
  return 0.3;
}

let made = 0, skipped = 0, failed = 0;
for (const s of series) {
  for (const ep of s.episodes) {
    const out = path.join(ROOT, 'series', s.slug, 'thumbs', `ep${String(ep.n).padStart(2, '0')}.jpg`);
    if (fs.existsSync(out) && !FORCE) { skipped++; continue; }
    const input = /^https?:\/\//i.test(ep.video) ? ep.video : path.join(ROOT, ep.video);
    if (!/^https?:/i.test(input) && !fs.existsSync(input)) { console.warn(`  skip  ${s.slug} ep ${ep.n}: no video at ${ep.video}`); failed++; continue; }
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const t = firstVisible(input);
    const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', t.toFixed(2), '-i', input,
      '-frames:v', '1', '-vf', `scale=${WIDTH}:-2`, '-q:v', String(QUALITY), out], { encoding: 'utf8' });
    if (r.status === 0 && fs.existsSync(out)) {
      made++;
      console.log(`  ok    ${path.relative(ROOT, out).split(path.sep).join('/')}  (at ${t.toFixed(2)} s, ${Math.round(fs.statSync(out).size / 1024)} KB)`);
    } else { failed++; console.warn(`  FAIL  ${s.slug} ep ${ep.n}: ${(r.stderr || '').trim().split('\n').pop()}`); }
  }
}
console.log(`thumbs: ${made} made, ${skipped} already there, ${failed} skipped/failed`);
