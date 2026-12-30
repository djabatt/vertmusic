#!/usr/bin/env node
/*
 * Build dist/ and upload it to Cloudflare Pages (project vertical-music-watch), one target at a time.
 * Works the same on Windows, macOS and Linux (no shell-specific env syntax).
 *
 *   npm run deploy         production   --branch main    home layout "buttons"  https://vertical-music-watch.pages.dev
 *   npm run deploy:demo1   demo 1       --branch demo-1  home layout "buttons"  https://demo-1.vertical-music-watch.pages.dev
 *   npm run deploy:demo2   demo 2       --branch demo-2  home layout "cards"    https://demo-2.vertical-music-watch.pages.dev
 *
 * A Pages branch other than the production branch becomes a preview deployment with a stable alias
 * <branch>.<project>.pages.dev. The /media/* Function (byte ranges for iPhone Safari) is uploaded
 * with every deployment, previews included. SITE_URL / MEDIA_BASE already set in the environment win.
 * Needs "npx wrangler login" once.
 */
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');

const PROJECT = 'vertical-music-watch';
const TARGETS = {
  main:   { branch: 'main',   layout: 'buttons', site: `https://${PROJECT}.pages.dev` },
  demo1:  { branch: 'demo-1', layout: 'buttons', site: `https://demo-1.${PROJECT}.pages.dev` },
  demo2:  { branch: 'demo-2', layout: 'cards',   site: `https://demo-2.${PROJECT}.pages.dev` }
};

const name = process.argv[2] || 'main';
const t = TARGETS[name];
if (!t) { console.error(`Unknown target "${name}". Use one of: ${Object.keys(TARGETS).join(', ')}`); process.exit(1); }

const ROOT = path.resolve(__dirname, '..');
const env = { ...process.env, HOME_LAYOUT: t.layout, SITE_URL: process.env.SITE_URL || t.site };
const run = (args, label) => {
  console.log(`\n> ${label}`);
  const r = spawnSync(process.execPath, args, { cwd: ROOT, env, stdio: 'inherit' });
  if (r.status !== 0) { console.error(`\n${label} failed (exit ${r.status}). Nothing more was done.`); process.exit(r.status || 1); }
};

console.log(`Deploying "${name}": layout ${t.layout}, Pages branch ${t.branch}, link previews for ${env.SITE_URL}`);
run([path.join(ROOT, 'tools', 'build.js'), '--dist'], `build dist/ (HOME_LAYOUT=${t.layout})`);
run([path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'pages', 'deploy', 'dist',
  '--project-name', PROJECT, '--branch', t.branch], `wrangler pages deploy dist --branch ${t.branch}`);
console.log(`\nDone. ${t.branch === 'main' ? 'Production' : 'Branch alias'}: ${t.site}`);
