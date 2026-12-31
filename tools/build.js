#!/usr/bin/env node
/*
 * Build: series/<slug>/series.md  ->  series.json  (and, with --dist, a deployable dist/ folder)
 *
 *   node tools/build.js            write series.json at the repo root (local dev)
 *   node tools/build.js --dist     also assemble dist/ (what Cloudflare Pages serves)
 *
 * Env:
 *   MEDIA_BASE   where episode videos live. Default "media" (local, gitignored folder): the encodes
 *                referenced by series.json are then copied into dist/media/.
 *                Later: e.g. https://media.verticalmusic.ai (R2), and nothing is copied.
 *                A video "ep01.mp4" in series/sunny resolves to  <MEDIA_BASE>/sunny/ep01.mp4
 *   MEDIA_SOURCE r2 (default) | pages. r2: the videos are full-HD encodes in media-hd/ (npm run encode:hd),
 *                uploaded to the R2 bucket vertical-music-media (npm run upload:media) and served at the
 *                same /media/... URLs by functions/media/[[path]].js; ?v= hashes come from media-hd/ and
 *                dist/ gets NO videos. pages: the 720p encodes in media/ are copied into dist/media/ and
 *                served from Pages (the old setup; MEDIA_SOURCE=pages npm run deploy to switch back).
 *   SITE_URL     absolute site address for the link-preview tags (og:image must be absolute).
 *                Default https://watch.verticalmusic.ai (the custom domain; also gives the canonical link)
 *
 * Caching: _headers marks /assets/*, /series/* and /media/* immutable for a year, so every URL to
 * them carries ?v=<content hash>. A changed file gets a new URL; an unchanged one stays cached.
 *
 * dist/ gets only an explicit list of files (never media/originals, CLAUDE.md, PDFs or the prototype),
 * and the build fails if any file in it is 25 MB or more (Cloudflare Pages limit: 25 MiB a file).
 *
 * Every problem in every series.md is collected and printed; any error fails the build (exit 1).
 */
'use strict';
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { execFileSync } = require('child_process');
const matter = require('gray-matter');

const ROOT = path.resolve(__dirname, '..');
const SERIES_DIR = path.join(ROOT, 'series');
const OUT_JSON = path.join(ROOT, 'series.json');
const DIST = path.join(ROOT, 'dist');
const MEDIA_BASE = (process.env.MEDIA_BASE || 'media').replace(/\/+$/, '');
const MEDIA_IS_URL = /^https?:\/\//i.test(MEDIA_BASE);
const MEDIA_SOURCE = (process.env.MEDIA_SOURCE || 'r2').toLowerCase();
if (!['r2', 'pages'].includes(MEDIA_SOURCE)) { console.error(`MEDIA_SOURCE must be r2 or pages, not "${MEDIA_SOURCE}"`); process.exit(1); }
const R2 = MEDIA_SOURCE === 'r2' && !MEDIA_IS_URL;
const HD_DIR = 'media-hd';
/* where the local copy of a video is (for durations and ?v= hashes): media-hd/ for R2 (media/ in local dev
   when there are no HD encodes yet), else MEDIA_BASE */
const LOCAL_MEDIA = R2 && (fs.existsSync(path.join(ROOT, HD_DIR)) || process.argv.includes('--dist')) ? HD_DIR : MEDIA_BASE;
const localOf = url => (!MEDIA_IS_URL && url.startsWith(MEDIA_BASE + '/') ? LOCAL_MEDIA + url.slice(MEDIA_BASE.length) : url);
const WANT_DIST = process.argv.includes('--dist');
const SITE_URL = (process.env.SITE_URL || 'https://watch.verticalmusic.ai').replace(/\/+$/, '');
const MAX_FILE = 25e6;   // bytes; Cloudflare Pages refuses files over 25 MiB, keep a margin

const SERIES_KEYS = ['title', 'slug', 'artist', 'genre', 'accent', 'order', 'status', 'featured',
  'trailer', 'trailerStart', 'homeLoopEnd', 'homeBackground', 'logo', 'cover', 'coverFrame', 'ogFrame', 'ogFocus', 'credit', 'label', 'episodes'];
const EPISODE_KEYS = ['title', 'video', 'thumb', 'thumbAt', 'duration', 'description'];
const STATUSES = ['live', 'draft'];          // draft = not shown anywhere
const BACKGROUNDS = ['cover', 'trailer'];    // home background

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

/* A file inside the series folder (logo, cover). Returns the site-relative URL or null. */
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
    local = path.join(ROOT, LOCAL_MEDIA, slug, clean);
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
  if (fm.homeBackground != null && !BACKGROUNDS.includes(fm.homeBackground)) err(where, `"homeBackground" must be one of: ${BACKGROUNDS.join(', ')}`);
  if (fm.coverFrame != null && !(fm.coverFrame && Number.isInteger(fm.coverFrame.episode) && Number.isFinite(fm.coverFrame.time)))
    err(where, '"coverFrame" must look like { episode: 9, time: 12.5 }');
  if (fm.ogFrame != null && !(fm.ogFrame && Number.isInteger(fm.ogFrame.episode) && Number.isFinite(fm.ogFrame.time)))
    err(where, '"ogFrame" must look like { episode: 1, time: 28.5 }');
  if (fm.ogFocus != null && !(Number.isFinite(fm.ogFocus) && fm.ogFocus >= 0 && fm.ogFocus <= 1)) err(where, '"ogFocus" must be a number from 0 (top) to 1 (bottom)');
  for (const k of ['credit', 'label']) if (fm[k] != null && !isStr(fm[k])) err(where, `"${k}" must be text`);
  if (fm.homeLoopEnd != null && !(Number.isFinite(fm.homeLoopEnd) && fm.homeLoopEnd > 0)) err(where, '"homeLoopEnd" must be a number of seconds');
  if (fm.trailerStart != null && !(Number.isFinite(fm.trailerStart) && fm.trailerStart >= 0)) err(where, '"trailerStart" must be a number of seconds');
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
    const video = mediaUrl(slug, e.video, ew, 'video');
    if (e.thumbAt != null && !(Number.isFinite(e.thumbAt) && e.thumbAt >= 0)) err(ew, '"thumbAt" must be a number of seconds');
    /* thumbnail: "thumb:" if given, else thumbs/epNN.jpg when it exists (npm run cover makes them) */
    const thumb = e.thumb != null ? seriesAsset(slug, e.thumb, ew, 'thumb', false)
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
      video: video.url, thumb, thumbAt: Number.isFinite(e.thumbAt) ? e.thumbAt : null, duration };
  }).filter(Boolean);

  const logo = seriesAsset(slug, fm.logo, where, 'logo', true);
  /* a .webp next to a PNG/JPG logo (logo.png + logo.webp) is offered first, the PNG is the fallback */
  const webpRel = logo && !isUrl(logo) && /\.(png|jpe?g)$/i.test(logo) ? logo.replace(/\.(png|jpe?g)$/i, '.webp') : null;
  const logoWebp = webpRel && fs.existsSync(path.join(ROOT, ...webpRel.split('/'))) ? webpRel : null;
  const og = fs.existsSync(path.join(SERIES_DIR, slug, 'og.jpg')) ? `series/${slug}/og.jpg` : null;
  let cover = fm.cover != null ? seriesAsset(slug, fm.cover, where, 'cover', true)
    : (fs.existsSync(path.join(SERIES_DIR, slug, 'cover.jpg')) ? `series/${slug}/cover.jpg` : null);
  if (!cover && status === 'live') warn(where, 'no cover image (add cover.jpg, or coverFrame + npm run cover)');

  /* Trailer: "trailer: trailer.mp4" = <MEDIA_BASE>/trailer/trailer.mp4. It is the "Watch Trailer"
     button on the home page, plays after the last episode, and can be the home background
     ("homeBackground: trailer"). Missing locally at build time: no trailer (the button is hidden). */
  let trailer = null;
  if (fm.trailer != null) {
    if (!isStr(fm.trailer)) err(where, '"trailer" must be a file name, e.g. trailer.mp4');
    else {
      const clean = posix(fm.trailer).replace(/^\/+/, '');
      const url = isUrl(clean) ? clean : `${MEDIA_BASE}/trailer/${clean}`;
      const missing = !isUrl(clean) && !MEDIA_IS_URL && !fs.existsSync(path.join(ROOT, LOCAL_MEDIA, 'trailer', clean));
      if (missing) warn(where, `trailer not found at ${LOCAL_MEDIA}/trailer/${clean} (run: npm run encode${R2 ? ':hd' : ''}); no "Watch Trailer" button`);
      else {
        const local = isUrl(clean) || MEDIA_IS_URL ? null : path.join(ROOT, LOCAL_MEDIA, 'trailer', clean);
        trailer = { video: url, start: fm.trailerStart || 0, duration: local ? probeDuration(local) : null,
          homeLoopEnd: Number.isFinite(fm.homeLoopEnd) ? fm.homeLoopEnd : null };
      }
    }
  }

  const durations = episodes.map(e => e.duration);
  return {
    slug, title: isStr(fm.title) ? fm.title.trim() : slug,
    artist: fm.artist || null, genre: fm.genre || null, accent: fm.accent || null,
    order: Number.isFinite(fm.order) ? fm.order : 999, status, featured: fm.featured === true,
    label: fm.label || null, credit: fm.credit || null, coverFrame: fm.coverFrame || null, ogFrame: fm.ogFrame || null, ogFocus: fm.ogFocus ?? null,
    logo, logoWebp, cover, og, description,
    totalDuration: durations.length && durations.every(d => d != null) ? durations.reduce((a, b) => a + b, 0) : null,
    trailer, homeBackground: fm.homeBackground || 'cover',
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
function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

/* ---------------- cache busting: ?v=<content hash> ---------------- */
const hashCache = new Map();
function fileHash(abs) {
  if (!hashCache.has(abs)) {
    const h = crypto.createHash('sha1');
    const fd = fs.openSync(abs, 'r'), buf = Buffer.alloc(1 << 20);
    try { let n; while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n)); }
    finally { fs.closeSync(fd); }
    hashCache.set(abs, h.digest('hex').slice(0, 10));
  }
  return hashCache.get(abs);
}
/* A site-relative URL to a local file gets ?v=<hash>; absolute URLs and missing files are left alone. */
function ver(url) {
  if (!url || isUrl(url) || url.includes('?')) return url;
  const abs = path.join(ROOT, ...localOf(url).split('/'));   // videos: hashed from the file that is served (HD for R2)
  return fs.existsSync(abs) ? `${url}?v=${fileHash(abs)}` : url;
}
function versionSeries(s) {
  for (const k of ['logo', 'logoWebp', 'cover', 'og']) s[k] = ver(s[k]);
  if (s.trailer) s.trailer.video = ver(s.trailer.video);
  for (const e of s.episodes) { e.video = ver(e.video); e.thumb = ver(e.thumb); }
}

/* One hash for everything under assets/ : HTML, CSS and JS point at assets/...?v=<it>, and every
   ES module import gets the same suffix so each module still loads exactly once. */
function assetsVersion() {
  const h = crypto.createHash('sha1');
  for (const f of walk(path.join(ROOT, 'assets')).sort()) h.update(posix(path.relative(ROOT, f))).update(fileHash(f));
  return h.digest('hex').slice(0, 10);
}
const addAssetVersion = (text, v) => text.replace(/(["'(])(assets\/[^"'()?#\s]+)(?=["')])/g, `$1$2?v=${v}`);
/* series/... image paths written straight into a page get their own file hash */
const addSeriesVersion = text => text.replace(/(["'(])(series\/[^"'()?#\s]+\.(?:jpe?g|png|webp|svg|avif|gif))(?=["')])/gi, (m, q, u) => q + ver(u));
const addImportVersion = (text, v) => text
  .replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.\.?\/[^'"?]+\.js)\2/g, `$1$2$3?v=${v}$2`);

const escAttr = v => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
/* First sentences of the description, up to ~200 characters, for link previews. */
function shortDescription(paras) {
  const text = (paras[0] || '').trim();
  if (text.length <= 200) return text;
  let out = '';
  for (const sentence of text.match(/[^.!?]+[.!?]+(\s|$)/g) || [text]) {
    if ((out + sentence).trim().length > 200) break;
    out += sentence;
  }
  return (out.trim() || text.slice(0, 197).trim() + '…');
}
/* The <!-- build:meta --> block of index.html, rebuilt for dist/ with absolute URLs. */
function metaBlock(s) {
  const title = 'Vertical Music — Every Song Tells a Story.';   // the home is the brand page (brand trailer behind it)
  const desc = shortDescription(s.description);
  const img = s.og || s.cover;
  const tags = [
    `<meta name="description" content="${escAttr(desc)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Vertical Music">`,
    `<meta property="og:title" content="${escAttr(title)}">`,
    `<meta property="og:description" content="${escAttr(desc)}">`,
    `<meta property="og:url" content="${SITE_URL}/">`,
    `<link rel="canonical" href="${SITE_URL}/">`,
  ];
  if (img) {
    tags.push(`<meta property="og:image" content="${SITE_URL}/${img}">`, `<meta property="og:image:type" content="image/jpeg">`);
    if (s.og) tags.push(`<meta property="og:image:width" content="1200">`, `<meta property="og:image:height" content="630">`);
    tags.push(`<meta property="og:image:alt" content="${escAttr(`${s.title}: a still from the series`)}">`);
  }
  tags.push(`<meta name="twitter:card" content="${img ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${escAttr(title)}">`,
    `<meta name="twitter:description" content="${escAttr(desc)}">`);
  if (img) tags.push(`<meta name="twitter:image" content="${SITE_URL}/${img}">`);
  return `<!-- build:meta -->\n${tags.join('\n')}\n<!-- /build:meta -->`;
}

/* ---------------- main ---------------- */
if (!fs.existsSync(SERIES_DIR)) { console.error('No series/ folder found.'); process.exit(1); }
const folders = fs.readdirSync(SERIES_DIR, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
if (!folders.length) err('series/', 'no series folders found');

const series = folders.map(readSeries).filter(Boolean)
  .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));

const live = series.filter(s => s.status === 'live');
const featuredList = series.filter(s => s.featured);
for (const s of featuredList) if (s.status !== 'live') err(`series/${s.slug}`, 'a draft series cannot be featured');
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

for (const s of series) versionSeries(s);
const data = { mediaBase: MEDIA_BASE, mediaSource: R2 ? 'r2' : MEDIA_IS_URL ? 'url' : 'pages', featured, series };
fs.writeFileSync(OUT_JSON, JSON.stringify(data, null, 2) + '\n');
console.log(`series.json: ${live.length} live, ${series.length - live.length} draft, featured "${featured}", ` +
  `${series.reduce((a, s) => a + s.episodes.length, 0)} episodes, media from "${MEDIA_BASE}"` +
  (warnings.length ? ` (${warnings.length} warning(s))` : ''));

if (WANT_DIST) {
  const assetsV = assetsVersion();
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST);
  const toDist = (rel, text) => {
    const d = path.join(DIST, ...rel.split('/'));
    fs.mkdirSync(path.dirname(d), { recursive: true });
    if (text != null) fs.writeFileSync(d, text); else fs.copyFileSync(path.join(ROOT, ...rel.split('/')), d);
  };

  /* pages: asset URLs versioned; index.html gets the link-preview tags with absolute URLs */
  const feat = series.find(s => s.slug === featured);
  for (const f of ['index.html', 'fonts.html']) {
    let html = addSeriesVersion(addAssetVersion(fs.readFileSync(path.join(ROOT, f), 'utf8'), assetsV));
    if (f === 'index.html') {
      if (!/<!-- build:meta -->[\s\S]*?<!-- \/build:meta -->/.test(html)) err('index.html', 'missing the <!-- build:meta --> ... <!-- /build:meta --> block');
      html = html.replace(/<!-- build:meta -->[\s\S]*?<!-- \/build:meta -->/, metaBlock(feat));
    }
    toDist(f, html);
  }
  toDist('series.json');
  for (const f of ['_headers', 'manifest.webmanifest', 'robots.txt']) {
    if (!fs.existsSync(path.join(ROOT, f))) { err(f, 'missing (needed in dist/)'); continue; }
    toDist(f, f === '_headers' ? null : addAssetVersion(fs.readFileSync(path.join(ROOT, f), 'utf8'), assetsV));
  }

  /* assets/: JS imports and asset paths inside CSS/JS versioned too */
  for (const abs of walk(path.join(ROOT, 'assets'))) {
    const rel = posix(path.relative(ROOT, abs));
    if (/\.js$/.test(rel)) toDist(rel, addImportVersion(addAssetVersion(fs.readFileSync(abs, 'utf8'), assetsV), assetsV));
    else if (/\.css$/.test(rel)) toDist(rel, addAssetVersion(fs.readFileSync(abs, 'utf8'), assetsV));
    else toDist(rel);
  }

  /* series/: images only (series.md stays out) */
  for (const abs of walk(SERIES_DIR)) {
    const rel = posix(path.relative(ROOT, abs));
    if (/\.(jpe?g|png|webp|svg|avif|gif)$/i.test(rel)) toDist(rel);
  }

  /* media/: exactly the videos series.json points at (never media/originals). With R2 none are copied:
     they must exist in media-hd/ (their hash is in the URLs) and be uploaded with npm run upload:media. */
  let videos = 0;
  if (R2) {
    for (const s of series) for (const u of [...s.episodes.map(e => e.video), s.trailer && s.trailer.video]) {
      if (!u || isUrl(u)) continue;
      const rel = localOf(u.split('?')[0]);
      if (!fs.existsSync(path.join(ROOT, ...rel.split('/')))) err(rel, 'HD video not found (run: npm run encode:hd), or build with MEDIA_SOURCE=pages');
      else if (!/\?v=/.test(u)) err(u, 'video URL has no ?v= hash');
      else videos++;
    }
  } else if (!MEDIA_IS_URL) {
    const urls = new Set();
    for (const s of series) {
      for (const e of s.episodes) urls.add(e.video);
      if (s.trailer) urls.add(s.trailer.video);
    }
    for (const u of urls) {
      if (!u || isUrl(u)) continue;
      const rel = u.split('?')[0];
      if (/(^|\/)originals\//i.test(rel)) { err(rel, 'refusing to publish media/originals'); continue; }
      if (!fs.existsSync(path.join(ROOT, ...rel.split('/')))) { err(rel, 'video not found (run: npm run encode)'); continue; }
      toDist(rel); videos++;
    }
  }

  /* byte sizes of the copied videos for the /media/* Function (functions/media/[[path]].js):
     the Pages asset store gives it no Content-Length, and ranges need the total. Generated, gitignored. */
  const sizes = {};
  if (!MEDIA_IS_URL && fs.existsSync(path.join(DIST, 'media'))) for (const abs of walk(path.join(DIST, 'media'))) sizes['/' + posix(path.relative(DIST, abs))] = fs.statSync(abs).size;
  fs.writeFileSync(path.join(ROOT, 'functions', 'media-sizes.json'), JSON.stringify(sizes, null, 2) + '\n');

  /* checks: nothing private, nothing too big */
  const files = walk(DIST);
  const FORBIDDEN = /(^|\/)(originals\/|CLAUDE\.md$|prototype-reference\.html$|node_modules\/|\.git\/|[^/]*\.pdf$|series\.md$)/i;
  let total = 0;
  for (const abs of files) {
    const rel = posix(path.relative(DIST, abs));
    const size = fs.statSync(abs).size;
    total += size;
    if (FORBIDDEN.test(rel)) err(`dist/${rel}`, 'must never be published');
    if (size >= MAX_FILE) err(`dist/${rel}`, `${(size / 1e6).toFixed(1)} MB; Cloudflare Pages allows under 25 MB a file`);
  }
  if (errors.length) {
    for (const e of errors) console.error(`  ERROR ${e}`);
    fs.rmSync(DIST, { recursive: true, force: true });
    console.error(`\ndist/ build failed: ${errors.length} error(s). dist/ was removed.`);
    process.exit(1);
  }
  const largest = files.reduce((a, f) => Math.max(a, fs.statSync(f).size), 0);
  console.log(`dist/ ready: ${files.length} files, ${(total / 1e6).toFixed(1)} MB` +
    ` (${R2 ? `${videos} videos on R2 from ${HD_DIR}/, none in dist` : `${videos} videos from ${MEDIA_IS_URL ? MEDIA_BASE : 'media/'}`}; largest file ${(largest / 1e6).toFixed(1)} MB; assets ?v=${assetsV}; previews for ${SITE_URL})`);
}
