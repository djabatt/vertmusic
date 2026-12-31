#!/usr/bin/env node
/*
 * npm run deploy: build dist/ and upload it to Cloudflare Pages as production
 * (project vertical-music-watch, --branch main) -> https://vertical-music-watch.pages.dev
 * Works the same on Windows, macOS and Linux. SITE_URL / MEDIA_BASE already set in the environment win.
 * Videos: with MEDIA_SOURCE=r2 (the default) they come from the R2 bucket, so the deploy stops if a
 * file in media-hd/ has not been uploaded (npm run upload:media) -- the site would point at videos
 * that are not there. MEDIA_SOURCE=pages deploys the 720p files from media/ inside dist/ instead.
 * Needs "npx wrangler login" once. --branch main is required: our git branch is dev, and without it
 * Cloudflare would make a preview deployment.
 */
'use strict';
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { spawnSync } = require('child_process');

const PROJECT = 'vertical-music-watch';
const SITE = 'https://watch.verticalmusic.ai';    // custom domain (link previews, og:url, canonical); Pages URL: https://vertical-music-watch.pages.dev

const ROOT = path.resolve(__dirname, '..');
const env = { ...process.env, SITE_URL: process.env.SITE_URL || SITE };
const run = (args, label) => {
  console.log(`\n> ${label}`);
  const r = spawnSync(process.execPath, args, { cwd: ROOT, env, stdio: 'inherit' });
  if (r.status !== 0) { console.error(`\n${label} failed (exit ${r.status}). Nothing more was done.`); process.exit(r.status || 1); }
};

const MEDIA_SOURCE = (env.MEDIA_SOURCE || 'r2').toLowerCase();
if (MEDIA_SOURCE === 'r2') {
  const HD = path.join(ROOT, 'media-hd'), STATE = path.join(HD, '.uploaded-remote.json');
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  const up = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {};
  const files = fs.existsSync(HD) ? walk(HD).filter(f => /\.mp4$/i.test(f) && !/\.part\.mp4$/i.test(f)) : [];
  const missing = files.map(f => path.relative(HD, f).split(path.sep).join('/'))
    .filter(k => !up[k] || up[k].size !== fs.statSync(path.join(HD, k)).size ||
      up[k].sha1 !== crypto.createHash('sha1').update(fs.readFileSync(path.join(HD, k))).digest('hex'));
  if (!files.length || missing.length) {
    console.error(!files.length ? 'No HD videos in media-hd/ (npm run encode:hd).' : `Not uploaded to R2 yet: ${missing.join(', ')}`);
    console.error('Run npm run upload:media first (or deploy the Pages-hosted 720p with MEDIA_SOURCE=pages).');
    process.exit(1);
  }
  console.log(`Videos: ${files.length} HD files in R2 (vertical-music-media), all uploaded`);
} else console.log('Videos: 720p from media/, inside dist/ (MEDIA_SOURCE=pages)');
console.log(`Deploying production (Pages branch main), link previews for ${env.SITE_URL}`);
run([path.join(ROOT, 'tools', 'build.js'), '--dist'], 'build dist/');
run([path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'pages', 'deploy', 'dist',
  '--project-name', PROJECT, '--branch', 'main'], 'wrangler pages deploy dist --branch main');
console.log(`\nDone: ${SITE}`);
