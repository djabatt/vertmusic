#!/usr/bin/env node
/*
 * Series images:
 *   series/<slug>/thumbs/epNN.jpg     episode thumbnail for the episode list, 360 px wide: the first
 *                                     visible (non-black) frame of the web encode, or "thumbAt:" seconds
 *                                     from series.md (to skip a logo intro or a title card)
 *   series/<slug>/thumbs/trailer.jpg  the trailer card image (home "cards" layout), 720 px wide: the frame at
 *                                     "trailerThumbAt:" seconds, else the trailer's first visible frame
 *   series/<slug>/card.jpg            the series card on the home rail ("cards" layout), 720 px wide: the
 *                                     frame named by series.md "cardFrame: { episode, time }"
 *   series/<slug>/cover.jpg  the frame named by series.md "coverFrame: { episode, time }", 720 px wide
 *   series/<slug>/og.jpg     a 1200x630 crop of the same frame for link previews (Open Graph / Twitter).
 *                            "ogFocus" in series.md (0 = top, 1 = bottom, default 0.5) moves the crop.
 * For Wichita Lineman the 1080p master media/originals/Episode_N.mp4 is used for og.jpg when present
 * (only read, never written), else the web encode.
 *
 *   npm run cover                  (builds series.json, makes missing images, rebuilds)
 *   node tools/thumbs.js --force   remake them
 *
 * Needs ffmpeg on PATH.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FORCE = process.argv.includes('--force');
const COVER_WIDTH = 1080;  // series cover: the full-screen home background, sharp on 3x phones
const OG_W = 1200, OG_H = 630;   // link preview image (Open Graph / Twitter large card)
const THUMB_WIDTH = 360;    // episode list thumb: shown at ~64 css px, sharp on 3x phones
const TRAILER_WIDTH = 720;  // trailer card: about half the phone width
const QUALITY = 5;          // ffmpeg -q:v (2 = best, 31 = worst)

try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); }
catch (e) {
  console.error('ffmpeg was not found on PATH. Install it (e.g. "winget install Gyan.FFmpeg"), open a new terminal, and run again.');
  process.exit(1);
}

const jsonPath = path.join(ROOT, 'series.json');
if (!fs.existsSync(jsonPath)) { console.error('series.json not found. Run "npm run data" first.'); process.exit(1); }
const { series } = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

function grab(input, t, width, out) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', t.toFixed(2), '-i', input,
    '-frames:v', '1', '-vf', `scale=${width}:-2:flags=lanczos`, '-q:v', String(QUALITY), out], { encoding: 'utf8' });
  return r.status === 0 && fs.existsSync(out) ? null : ((r.stderr || '').trim().split('\n').pop() || 'ffmpeg failed');
}
/* A 1200x630 crop of the frame at t: fill the width, then cut a band at "focus" (0 top .. 1 bottom). */
function grabOg(input, t, focus, out) {
  const vf = `scale=${OG_W}:-2:flags=lanczos,crop=${OG_W}:${OG_H}:0:'(ih-${OG_H})*${focus}'`;
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', t.toFixed(2), '-i', input,
    '-frames:v', '1', '-vf', vf, '-q:v', '4', out], { encoding: 'utf8' });
  return r.status === 0 && fs.existsSync(out) ? null : ((r.stderr || '').trim().split('\n').pop() || 'ffmpeg failed');
}
/* First frame that is not black: blackdetect over the first 12 s; if the video opens on black,
   take the frame just after that run ends. */
function firstVisible(input) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-t', '12', '-i', input, '-an', '-vf',
    'blackdetect=d=0.04:pix_th=0.10', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /black_start:\s*0(?:\.0+)?\s+black_end:\s*([\d.]+)/.exec(r.stderr || '');
  return m ? parseFloat(m[1]) + 0.1 : 0.1;
}
const rel = f => path.relative(ROOT, f).split(path.sep).join('/');
const localOrUrl = v => (/^https?:\/\//i.test(v) ? v : path.join(ROOT, v.split('?')[0]));   // series.json URLs carry ?v=<hash>
const exists = v => /^https?:/i.test(v) || fs.existsSync(v);

/* The source for a series image: the 1080p master when there is one (Wichita Lineman:
   media/originals/Episode_N.mp4, see tools/encode.js; only read), else the web encode. */
function source(s, n) {
  const original = s.slug === 'wichita-lineman' ? path.join(ROOT, 'media', 'originals', `Episode_${n}.mp4`) : null;
  if (original && fs.existsSync(original)) return original;
  const ep = s.episodes[n - 1];
  return ep && exists(localOrUrl(ep.video)) ? localOrUrl(ep.video) : null;
}

let made = 0, skipped = 0, failed = 0;
function job(out, what, input, run) {
  if (fs.existsSync(out) && !FORCE) { skipped++; return; }
  if (!input) { failed++; console.warn(`  skip  ${rel(out)}: no video`); return; }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const t = run.time();
  const e = run.grab(out, t);
  if (!e) { made++; console.log(`  ok    ${rel(out)}  (${what} at ${t.toFixed(2)} s, ${Math.round(fs.statSync(out).size / 1024)} KB)`); }
  else { failed++; console.warn(`  FAIL  ${rel(out)}: ${e}`); }
}
for (const s of series) {
  const thumbs = path.join(ROOT, 'series', s.slug, 'thumbs');
  for (const ep of s.episodes) {
    const input = exists(localOrUrl(ep.video)) ? localOrUrl(ep.video) : null;
    job(path.join(thumbs, `ep${String(ep.n).padStart(2, '0')}.jpg`), `${THUMB_WIDTH} px, ep ${ep.n}`, input, {
      time: () => (ep.thumbAt != null ? ep.thumbAt : firstVisible(input)),
      grab: (o, t) => grab(input, t, THUMB_WIDTH, o) });
  }
  if (s.trailer) {
    const input = exists(localOrUrl(s.trailer.video)) ? localOrUrl(s.trailer.video) : null;
    job(path.join(thumbs, 'trailer.jpg'), `${TRAILER_WIDTH} px, trailer`, input, {
      time: () => (s.trailer.thumbAt != null ? s.trailer.thumbAt : firstVisible(input)), grab: (o, t) => grab(input, t, TRAILER_WIDTH, o) });
  }

  if (s.cardFrame) {
    const input = source(s, s.cardFrame.episode);
    job(path.join(ROOT, 'series', s.slug, 'card.jpg'), `${TRAILER_WIDTH} px, ep ${s.cardFrame.episode}`, input, {
      time: () => s.cardFrame.time, grab: (o, t) => grab(input, t, TRAILER_WIDTH, o) });
  }
  if (!s.coverFrame) { console.warn(`  skip  ${s.slug}: no "coverFrame" in series.md`); continue; }
  const { episode, time } = s.coverFrame;
  const input = source(s, episode);
  const jobs = [
    { out: path.join(ROOT, 'series', s.slug, 'cover.jpg'), what: `${COVER_WIDTH} px`, run: o => grab(input, time, COVER_WIDTH, o) },
    { out: path.join(ROOT, 'series', s.slug, 'og.jpg'), what: `${OG_W}x${OG_H}, focus ${s.ogFocus ?? 0.5}`,
      run: o => grabOg(input, time, Math.min(1, Math.max(0, s.ogFocus ?? 0.5)), o) }
  ];
  for (const j of jobs) {
    if (fs.existsSync(j.out) && !FORCE) { skipped++; continue; }
    if (!input) { failed++; console.warn(`  skip  ${rel(j.out)}: no video for episode ${episode}`); continue; }
    const e = j.run(j.out);
    if (!e) { made++; console.log(`  ok    ${rel(j.out)}  (${j.what}, ep ${episode} at ${time} s, ${Math.round(fs.statSync(j.out).size / 1024)} KB)`); }
    else { failed++; console.warn(`  FAIL  ${rel(j.out)}: ${e}`); }
  }
}
console.log(`images: ${made} made, ${skipped} already there, ${failed} skipped/failed`);
