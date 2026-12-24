#!/usr/bin/env node
/*
 * Build: series/<slug>/series.md  ->  series.json  (and, with --dist, a deployable dist/ folder)
 *
 *   node tools/build.js            write series.json at the repo root (local dev)
 *   node tools/build.js --dist     also assemble dist/ (what Cloudflare Pages serves)
 *
 * Env:
 *   MEDIA_BASE   where episode videos live. Default "media" (local, gitignored folder).
 *                Production: e.g. https://media.verticalmusic.ai
 *                A video "ep01.mp4" in series/sunny resolves to  <MEDIA_BASE>/sunny/ep01.mp4
 *
 * Every problem in every series.md is collected and printed; any error fails the build (exit 1).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const matter = require('gray-matter');

const ROOT = path.resolve(__dirname, '..');
const SERIES_DIR = path.join(ROOT, 'series');
const OUT_JSON = path.join(ROOT, 'series.json');
const DIST = path.join(ROOT, 'dist');
const MEDIA_BASE = (process.env.MEDIA_BASE || 'media').replace(/\/+$/, '');
const MEDIA_IS_URL = /^https?:\/\//i.test(MEDIA_BASE);
const WANT_DIST = process.argv.includes('--dist');

const SERIES_KEYS = ['title', 'slug', 'artist', 'genre', 'accent', 'order', 'status', 'featured',
  'featuredVideo', 'featuredStart', 'trailer', 'trailerStart', 'logo', 'cover', 'coverFrame', 'credit', 'label', 'episodes'];
const EPISODE_KEYS = ['title', 'video', 'thumb', 'thumbAt', 'duration', 'description'];
const STATUSES = ['live', 'coming-soon'];

const errors = [];
const warnings = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const note = (where, msg) => console.log(`  note  ${where}: ${msg}`);
const warn = (where, msg) => warnings.push(`${where}: ${msg}`);

const isStr = v => typeof v === 'string' && v.trim() !== '';
const isUrl = v => /^https?:\/\//i.test(v);
const pad = n => String(n).padStart(2, '0');
const posix = p => p.split(path.sep).join('/');

let ffprobeOk = null;
function probeDuration(file) {
  if (ffprobeOk === false) return null;
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration',
      '-of', 'default=nw=1:nk=1', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    ffprobeOk = true;
    const d = parseFloat(out);
    return Number.isFinite(d) ? Math.round(d) : null;
  } catch (e) {
    if (e.code === 'ENOENT') ffprobeOk = false;
    return null;
  }
}

/* A file inside the series folder (logo, cover, thumbs). Returns the site-relative URL or null. */
function seriesAsset(slug, rel, where, field, required) {
  if (rel == null) return null;
  if (!isStr(rel)) { err(where, `"${field}" must be a file name`); return null; }
  if (isUrl(rel)) return rel;
  const abs = path.join(SERIES_DIR, slug, rel);
  if (!abs.startsWith(path.join(SERIES_DIR, slug))) { err(where, `"${field}" points outside the series folder`); return null; }
  if (!fs.existsSync(abs)) {
    (required ? err : warn)(where, `"${field}" file not found: series/${slug}/${posix(rel)}`);
    return null;
  }
  return `series/${slug}/${posix(rel)}`;
}

/* An episode video: absolute URL as-is, otherwise <MEDIA_BASE>/<slug>/<file>. */
function mediaUrl(slug, rel, where, field) {
  if (!isStr(rel)) { err(where, `"${field}" is required (e.g. ep01.mp4)`); return { url: null, local: null }; }
  if (isUrl(rel)) return { url: rel, local: null };
  const clean = posix(rel).replace(/^\/+/, '');
  if (!/\.mp4$/i.test(clean)) warn(where, `"${field}" is not an .mp4 file: ${clean}`);
  const url = `${MEDIA_BASE}/${slug}/${clean}`;
  let local = null;
  if (!MEDIA_IS_URL) {
    local = path.join(ROOT, MEDIA_BASE, slug, clean);
    if (!fs.existsSync(local)) { warn(where, `video not found locally: ${posix(path.relative(ROOT, local))}`); local = null; }
  }
  return { url, local };
}

function paragraphs(body) {
  return body.split(/\n\s*\n/).map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

function readSeries(folder) {
  const where = `series/${folder}/series.md`;
  const file = path.join(SERIES_DIR, folder, 'series.md');
  if (!fs.existsSync(file)) { err(`series/${folder}`, 'missing series.md'); return null; }

  let parsed;
  try { parsed = matter(fs.readFileSync(file, 'utf8')); }
  catch (e) { err(where, `front matter is not valid YAML: ${e.message.split('\n')[0]}`); return null; }
  const fm = parsed.data || {};

  for (const k of Object.keys(fm)) if (!SERIES_KEYS.includes(k)) warn(where, `unknown field "${k}" (typo?)`);

  const slug = fm.slug == null ? folder : fm.slug;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(folder)) err(where, `folder name "${folder}" must be lowercase letters, numbers and dashes`);
  if (slug !== folder) err(where, `slug "${slug}" must match the folder name "${folder}"`);

  if (!isStr(fm.title)) err(where, '"title" is required');
  const status = fm.status == null ? 'live' : fm.status;
  if (!STATUSES.includes(status)) err(where, `"status" must be one of: ${STATUSES.join(', ')}`);
  if (fm.order != null && !Number.isFinite(fm.order)) err(where, '"order" must be a number');
  if (fm.accent != null && !/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(fm.accent))) err(where, '"accent" must be a hex colour like "#F3D9A4" (in quotes)');
  if (fm.featured != null && typeof fm.featured !== 'boolean') err(where, '"featured" must be true or false');
  if (fm.featuredStart != null && !(Number.isFinite(fm.featuredStart) && fm.featuredStart >= 0)) err(where, '"featuredStart" must be a number of seconds');
  if (fm.coverFrame != null && !(fm.coverFrame && Number.isInteger(fm.coverFrame.episode) && Number.isFinite(fm.coverFrame.time)))
    err(where, '"coverFrame" must look like { episode: 9, time: 12.5 }');
  for (const k of ['credit', 'label']) if (fm[k] != null && !isStr(fm[k])) err(where, `"${k}" must be text`);
  if (fm.trailerStart != null && !(Number.isFinite(fm.trailerStart) && fm.trailerStart >= 0)) err(where, '"trailerStart" must be a number of seconds');
  if (fm.trailer != null && fm.featuredVideo != null) err(where, 'use either "trailer" or "featuredVideo", not both');
  for (const k of ['artist', 'genre']) if (fm[k] != null && !isStr(fm[k])) err(where, `"${k}" must be text`);

  const description = paragraphs(parsed.content);
  if (!description.length) warn(where, 'no description (write it below the closing ---)');

  /* episodes */
  const raw = fm.episodes == null ? [] : fm.episodes;
  if (!Array.isArray(raw)) err(where, '"episodes" must be a list (each item starting with "- title:")');
  const list = Array.isArray(raw) ? raw : [];
  if (status === 'live' && !list.length) err(where, 'a live series needs at least one episode');

  const episodes = list.map((e, i) => {
    const n = i + 1;
    const ew = `${where} episode ${n}`;
    if (!e || typeof e !== 'object' || Array.isArray(e)) { err(ew, 'must have "title" and "video" fields'); return null; }
    for (const k of Object.keys(e)) if (!EPISODE_KEYS.includes(k)) warn(ew, `unknown field "${k}" (typo?)`);
    if (!isStr(e.title)) err(ew, '"title" is required');
    if (e.description != null && !isStr(e.description)) err(ew, '"description" must be text');
    if (e.thumbAt != null && !(Number.isFinite(e.thumbAt) && e.thumbAt >= 0)) err(ew, '"thumbAt" must be a number of seconds');
    const video = mediaUrl(slug, e.video, ew, 'video');

    const thumb = e.thumb != null
      ? seriesAsset(slug, e.thumb, ew, 'thumb', false)
      : (fs.existsSync(path.join(SERIES_DIR, slug, 'thumbs', `ep${pad(n)}.jpg`)) ? `series/${slug}/thumbs/ep${pad(n)}.jpg` : null);

    let duration = null;
    if (e.duration != null) {
      if (Number.isFinite(e.duration) && e.duration > 0) duration = Math.round(e.duration);
      else err(ew, '"duration" must be a number of seconds');
    } else if (video.local) {
      duration = probeDuration(video.local);
    }
    if (duration == null && e.duration == null) warn(ew, 'no duration (add "duration:" or install ffprobe)');

    return { n, title: isStr(e.title) ? e.title.trim() : '', description: isStr(e.description) ? e.description.trim() : '',
      video: video.url, thumb, duration, thumbAt: e.thumbAt ?? null };
  }).filter(Boolean);

  const noThumb = episodes.filter(e => !e.thumb).length;
  if (noThumb) warn(where, `${noThumb} episode(s) without a thumbnail (run: npm run thumbs)`);

  const logo = seriesAsset(slug, fm.logo, where, 'logo', true);
  let cover = fm.cover != null ? seriesAsset(slug, fm.cover, where, 'cover', true)
    : (fs.existsSync(path.join(SERIES_DIR, slug, 'cover.jpg')) ? `series/${slug}/cover.jpg` : null);
  if (!cover && episodes[0] && episodes[0].thumb) cover = episodes[0].thumb;

  /* Featured video on the home page. Default: episode 1 (skipping featuredStart seconds).
     "trailer: trailer.mp4" plays <MEDIA_BASE>/trailer/trailer.mp4 instead, with episode 1 as the
     fallback: at build time when the file is missing locally, and in the browser if it fails to load. */
  const ep1 = episodes[0] ? { video: episodes[0].video, start: fm.featuredStart || 0 } : null;
  let feat = ep1, featuredFallback = null, trailer = null;
  if (fm.featuredVideo != null) {
    feat = { video: mediaUrl(slug, fm.featuredVideo, where, 'featuredVideo').url, start: fm.featuredStart || 0 };
  } else if (fm.trailer != null) {
    if (!isStr(fm.trailer)) err(where, '"trailer" must be a file name, e.g. trailer.mp4');
    else {
      const clean = posix(fm.trailer).replace(/^\/+/, '');
      const url = isUrl(clean) ? clean : `${MEDIA_BASE}/trailer/${clean}`;
      const missing = !isUrl(clean) && !MEDIA_IS_URL && !fs.existsSync(path.join(ROOT, MEDIA_BASE, 'trailer', clean));
      if (missing) note(where, `trailer not found at ${MEDIA_BASE}/trailer/${clean}; featured uses episode 1`);
      else {
        const thumb = fs.existsSync(path.join(SERIES_DIR, slug, 'thumbs', 'trailer.jpg')) ? `series/${slug}/thumbs/trailer.jpg` : null;
        trailer = { video: url, start: fm.trailerStart || 0, thumb };
        feat = { video: url, start: trailer.start };
        featuredFallback = ep1;
      }
    }
  }

  const durations = episodes.map(e => e.duration);
  return {
    slug, title: isStr(fm.title) ? fm.title.trim() : slug,
    artist: fm.artist || null, genre: fm.genre || null, accent: fm.accent || null,
    order: Number.isFinite(fm.order) ? fm.order : 999, status, featured: fm.featured === true,
    label: fm.label || null, credit: fm.credit || null, coverFrame: fm.coverFrame || null,
    logo, cover, description,
    totalDuration: durations.length && durations.every(d => d != null) ? durations.reduce((a, b) => a + b, 0) : null,
    featuredVideo: feat ? feat.video : null, featuredStart: feat ? feat.start : 0, featuredFallback, trailer,
    episodes
  };
}

function copyDir(src, dst, skip) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name), d = path.join(dst, ent.name);
    if (skip && skip(ent.name)) continue;
    if (ent.isDirectory()) copyDir(s, d, skip); else fs.copyFileSync(s, d);
  }
}

/* ---------------- main ---------------- */
if (!fs.existsSync(SERIES_DIR)) { console.error('No series/ folder found.'); process.exit(1); }
const folders = fs.readdirSync(SERIES_DIR, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
if (!folders.length) err('series/', 'no series folders found');

const series = folders.map(readSeries).filter(Boolean)
  .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));

const live = series.filter(s => s.status === 'live');
const featuredList = series.filter(s => s.featured);
for (const s of featuredList) if (s.status !== 'live') err(`series/${s.slug}`, 'a coming-soon series cannot be featured');
if (featuredList.length > 1) err('series/', `only one series can be featured, found: ${featuredList.map(s => s.slug).join(', ')}`);
let featured = featuredList.length === 1 ? featuredList[0].slug : null;
if (!featured && live.length) { featured = live[0].slug; warn('series/', `no series has "featured: true", using "${featured}"`); }
if (!live.length) err('series/', 'no live series');

for (const w of warnings) console.warn(`  warn  ${w}`);
if (errors.length) {
  for (const e of errors) console.error(`  ERROR ${e}`);
  console.error(`\nBuild failed: ${errors.length} error(s). Nothing was written.`);
  process.exit(1);
}

const data = { mediaBase: MEDIA_BASE, featured, series };
fs.writeFileSync(OUT_JSON, JSON.stringify(data, null, 2) + '\n');
console.log(`series.json: ${live.length} live, ${series.length - live.length} coming soon, featured "${featured}", ` +
  `${series.reduce((a, s) => a + s.episodes.length, 0)} episodes, media from "${MEDIA_BASE}"` +
  (warnings.length ? ` (${warnings.length} warning(s))` : ''));

if (WANT_DIST) {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST);
  for (const f of ['index.html', 'fonts.html', 'series.json', '_headers']) if (fs.existsSync(path.join(ROOT, f))) fs.copyFileSync(path.join(ROOT, f), path.join(DIST, f));
  copyDir(path.join(ROOT, 'assets'), path.join(DIST, 'assets'));
  copyDir(SERIES_DIR, path.join(DIST, 'series'), name => name === 'series.md');
  if (!MEDIA_IS_URL) warn('dist', `MEDIA_BASE is local ("${MEDIA_BASE}"); videos are NOT copied into dist/. Set MEDIA_BASE to the R2 URL for production.`), console.warn(`  warn  ${warnings[warnings.length - 1]}`);
  console.log('dist/ ready.');
}
