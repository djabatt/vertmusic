#!/usr/bin/env node
/*
 * Thumbnails: first *visible* frame of every episode -> series/<slug>/thumbs/epNN.jpg
 *             plus series/<slug>/cover.jpg from the frame named by series.md "coverFrame"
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
const COVER_WIDTH = 720;   // series cover (full width on phones)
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

function grab(input, t, width, out) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', t.toFixed(2), '-i', input,
    '-frames:v', '1', '-vf', `scale=${width}:-2:flags=lanczos`, '-q:v', String(QUALITY), out], { encoding: 'utf8' });
  return r.status === 0 && fs.existsSync(out) ? null : ((r.stderr || '').trim().split('\n').pop() || 'ffmpeg failed');
}
const rel = f => path.relative(ROOT, f).split(path.sep).join('/');
const localOrUrl = v => (/^https?:\/\//i.test(v) ? v : path.join(ROOT, v));
const exists = v => /^https?:/i.test(v) || fs.existsSync(v);

let made = 0, skipped = 0, failed = 0;
for (const s of series) {
  for (const ep of s.episodes) {
    const out = path.join(ROOT, 'series', s.slug, 'thumbs', `ep${String(ep.n).padStart(2, '0')}.jpg`);
    if (fs.existsSync(out) && !FORCE) { skipped++; continue; }
    const input = localOrUrl(ep.video);
    if (!exists(input)) { console.warn(`  skip  ${s.slug} ep ${ep.n}: no video at ${ep.video}`); failed++; continue; }
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const t = ep.thumbAt != null ? ep.thumbAt : firstVisible(input);   // series.md "thumbAt" overrides (e.g. skip a logo intro)
    const e = grab(input, t, WIDTH, out);
    if (!e) { made++; console.log(`  ok    ${rel(out)}  (at ${t.toFixed(2)} s, ${Math.round(fs.statSync(out).size / 1024)} KB)`); }
    else { failed++; console.warn(`  FAIL  ${s.slug} ep ${ep.n}: ${e}`); }
  }

  /* trailer poster: thumbs/trailer.jpg */
  if (s.trailer) {
    const out = path.join(ROOT, 'series', s.slug, 'thumbs', 'trailer.jpg');
    const input = localOrUrl(s.trailer.video);
    if (fs.existsSync(out) && !FORCE) skipped++;
    else if (!exists(input)) { failed++; console.warn(`  skip  ${s.slug} trailer: no video at ${s.trailer.video}`); }
    else {
      const t = Math.max(firstVisible(input), s.trailer.start || 0);
      const e = grab(input, t, WIDTH, out);
      if (!e) { made++; console.log(`  ok    ${rel(out)}  (at ${t.toFixed(2)} s)`); } else { failed++; console.warn(`  FAIL  trailer: ${e}`); }
    }
  }

  /* series cover: a chosen frame (series.md "coverFrame: { episode: 9, time: 12 }") at full encode width */
  if (s.coverFrame) {
    const out = path.join(ROOT, 'series', s.slug, 'cover.jpg');
    const ep = s.episodes[s.coverFrame.episode - 1];
    if (fs.existsSync(out) && !FORCE) skipped++;
    else if (!ep || !exists(localOrUrl(ep.video))) { failed++; console.warn(`  skip  ${s.slug} cover: no video for episode ${s.coverFrame.episode}`); }
    else {
      const e = grab(localOrUrl(ep.video), s.coverFrame.time, COVER_WIDTH, out);
      if (!e) { made++; console.log(`  ok    ${rel(out)}  (ep ${s.coverFrame.episode} at ${s.coverFrame.time} s, ${Math.round(fs.statSync(out).size / 1024)} KB)`); }
      else { failed++; console.warn(`  FAIL  ${s.slug} cover: ${e}`); }
    }
  }
}
console.log(`thumbs: ${made} made, ${skipped} already there, ${failed} skipped/failed`);
