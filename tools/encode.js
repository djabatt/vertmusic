#!/usr/bin/env node
/*
 * Web encodes for the portal: media/originals/*  ->  media/<folder>/*.mp4   (originals are only read)
 *
 *   npm run encode                    encode everything that is missing or older than its original
 *   node tools/encode.js --force      re-encode everything
 *   node tools/encode.js ep03 trailer only these outputs
 *   node tools/encode.js --hd         full-HD encodes for R2 into media-hd/ (npm run encode:hd)
 *
 * Map:  media/originals/Episode_N.mp4  ->  media/wichita-lineman/epNN.mp4
 *       media/originals/trailer.mp4    ->  media/trailer/trailer.mp4      (skipped while missing)
 *
 * Settings: 720x1280 (crop-to-fill if the source isn't 9:16), H.264 High, 24 fps (trailer: 30), yuv420p,
 * 2-pass 1600k (maxrate 2000k, bufsize 3200k), AAC 128k stereo, +faststart.
 * Every output must be under LIMIT (Cloudflare Pages caps files at 25 MiB); a file that comes out
 * too big is re-encoded at a bitrate computed from its duration.
 * --hd: 1080x1920, H.264 High, 2-pass 5000k (maxrate 6500k, bufsize 10000k), AAC 160k, +faststart,
 * into media-hd/<same paths> (served from R2, so no 25 MiB cap; ~60 MB per episode).
 * Needs ffmpeg + ffprobe on PATH.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ORIG = path.join(ROOT, 'media', 'originals');
const HD = process.argv.includes('--hd');
const OUT = path.join(ROOT, HD ? 'media-hd' : 'media');
const LIMIT = HD ? Infinity : 24 * 1000 * 1000;   // bytes; Pages caps files at 25 MiB (R2 has no such cap)
const AUDIO_K = HD ? 160 : 128;
const V = HD ? { w: 1080, h: 1920, fps: 24, k: 5000, maxK: 6500, bufK: 10000 }
             : { w: 720, h: 1280, fps: 24, k: 1600, maxK: 2000, bufK: 3200 };
const NULL = process.platform === 'win32' ? 'NUL' : '/dev/null';

const args = process.argv.slice(2);
const FORCE = args.includes('--force');
const ONLY = args.filter(a => !a.startsWith('--'));

function need(bin) {
  const r = spawnSync(bin, ['-version'], { stdio: 'ignore' });
  if (r.error || r.status !== 0) {
    console.error(`${bin} was not found on PATH. Install ffmpeg (e.g. "winget install Gyan.FFmpeg"), open a new terminal and run again.`);
    process.exit(1);
  }
}

function probe(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size,bit_rate:stream=codec_type,width,height',
    '-of', 'json', file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${r.stderr.trim()}`);
  const j = JSON.parse(r.stdout);
  const v = (j.streams || []).find(s => s.codec_type === 'video') || {};
  return { duration: +j.format.duration, size: +j.format.size, kbps: Math.round(+j.format.bit_rate / 1000),
    width: v.width, height: v.height, audio: (j.streams || []).some(s => s.codec_type === 'audio') };
}

function jobs() {
  const list = [];
  if (fs.existsSync(ORIG)) {
    for (const f of fs.readdirSync(ORIG)) {
      const m = /^Episode_(\d+)\.mp4$/i.exec(f);
      if (m) list.push({ name: `ep${m[1].padStart(2, '0')}`, src: path.join(ORIG, f), out: path.join(OUT, 'wichita-lineman', `ep${m[1].padStart(2, '0')}.mp4`) });
    }
  }
  list.sort((a, b) => a.name.localeCompare(b.name));
  const trailer = path.join(ORIG, 'trailer.mp4');
  // the trailer keeps its own frame rate (30 fps): converting it to 24 makes its motion judder
  if (fs.existsSync(trailer)) list.push({ name: 'trailer', src: trailer, out: path.join(OUT, 'trailer', 'trailer.mp4'), fps: 30 });
  else console.log('  note  media/originals/trailer.mp4 not found, trailer skipped');
  return ONLY.length ? list.filter(j => ONLY.includes(j.name)) : list;
}

function ffmpeg(argv) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...argv], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error((r.stderr || '').trim().split('\n').slice(-3).join(' | '));
}

function encode(job, src, videoK) {
  if (path.resolve(job.out).startsWith(path.resolve(ORIG) + path.sep)) throw new Error('refusing to write inside media/originals');
  fs.mkdirSync(path.dirname(job.out), { recursive: true });
  const tmp = job.out.replace(/\.mp4$/i, '.part.mp4');
  const log = path.join(os.tmpdir(), `vm-encode-${job.name}-${process.pid}`);
  const vf = `scale=${V.w}:${V.h}:force_original_aspect_ratio=increase:flags=lanczos,crop=${V.w}:${V.h},fps=${job.fps || V.fps},setsar=1`;
  const video = ['-map', '0:v:0', '-vf', vf, '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-pix_fmt', 'yuv420p',
    '-b:v', `${videoK}k`, '-maxrate', `${Math.round(videoK * V.maxK / V.k)}k`, '-bufsize', `${Math.round(videoK * V.bufK / V.k)}k`,
    '-passlogfile', log];
  ffmpeg(['-i', job.src, ...video, '-pass', '1', '-an', '-f', 'mp4', NULL]);
  const audio = src.audio ? ['-map', '0:a:0', '-c:a', 'aac', '-b:a', `${AUDIO_K}k`, '-ac', '2'] : [];
  ffmpeg(['-i', job.src, ...video, '-pass', '2', ...audio, '-movflags', '+faststart', '-map_metadata', '-1', tmp]);
  for (const f of fs.readdirSync(os.tmpdir())) if (f.startsWith(path.basename(log))) fs.rmSync(path.join(os.tmpdir(), f), { force: true });
  fs.renameSync(tmp, job.out);
  return probe(job.out);
}

need('ffmpeg'); need('ffprobe');
const rows = [];
let failed = 0;
for (const job of jobs()) {
  const rel = path.relative(ROOT, job.out).split(path.sep).join('/');
  if (!FORCE && fs.existsSync(job.out) && fs.statSync(job.out).mtimeMs > fs.statSync(job.src).mtimeMs && fs.statSync(job.out).size < LIMIT) {
    const o = probe(job.out);
    rows.push({ rel, ...o, note: 'up to date' });
    continue;
  }
  try {
    const src = probe(job.src);
    if (Math.abs(src.width / src.height - 9 / 16) > 0.01) console.warn(`  warn  ${job.name}: source is ${src.width}x${src.height}, not 9:16; it will be cropped to fill`);
    const t0 = Date.now();
    process.stdout.write(`  encode ${job.name} (${src.width}x${src.height}, ${src.duration.toFixed(1)} s) ... `);
    let k = V.k, o = encode(job, src, k), note = '';
    while (o.size >= LIMIT && k > 600) {               // too big: re-encode at a bitrate that fits, with 5% headroom
      k = Math.floor(LIMIT * 0.95 * 8 / src.duration / 1000 - (src.audio ? AUDIO_K : 0));
      k = Math.min(k, Math.round(k * 0.92));
      process.stdout.write(`${(o.size / 1e6).toFixed(1)} MB, retry at ${k}k ... `);
      o = encode(job, src, k);
      note = `re-encoded at ${k}k`;
    }
    console.log(`${(o.size / 1e6).toFixed(1)} MB in ${Math.round((Date.now() - t0) / 1000)} s`);
    rows.push({ rel, ...o, note });
  } catch (e) {
    failed++;
    console.error(`FAILED: ${e.message}`);
  }
}

console.log('\n  file                              size MB  duration  total kb/s  resolution');
for (const r of rows) {
  const over = r.size >= LIMIT ? '  OVER LIMIT' : '';
  console.log(`  ${r.rel.padEnd(34)}${(r.size / 1e6).toFixed(1).padStart(7)}  ${r.duration.toFixed(2).padStart(8)}  ${String(r.kbps).padStart(10)}  ${r.width}x${r.height}  ${r.note}${over}`);
}
if (failed || rows.some(r => r.size >= LIMIT)) process.exit(1);
