#!/usr/bin/env node
/*
 * npm run deploy: build dist/ and upload it to Cloudflare Pages as production
 * (project vertical-music-watch, --branch main) -> https://vertical-music-watch.pages.dev
 * Works the same on Windows, macOS and Linux. SITE_URL / MEDIA_BASE already set in the environment win.
 * Needs "npx wrangler login" once. --branch main is required: our git branch is dev, and without it
 * Cloudflare would make a preview deployment.
 */
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');

const PROJECT = 'vertical-music-watch';
const SITE = `https://${PROJECT}.pages.dev`;

const ROOT = path.resolve(__dirname, '..');
const env = { ...process.env, SITE_URL: process.env.SITE_URL || SITE };
const run = (args, label) => {
  console.log(`\n> ${label}`);
  const r = spawnSync(process.execPath, args, { cwd: ROOT, env, stdio: 'inherit' });
  if (r.status !== 0) { console.error(`\n${label} failed (exit ${r.status}). Nothing more was done.`); process.exit(r.status || 1); }
};

console.log(`Deploying production (Pages branch main), link previews for ${env.SITE_URL}`);
run([path.join(ROOT, 'tools', 'build.js'), '--dist'], 'build dist/');
run([path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'pages', 'deploy', 'dist',
  '--project-name', PROJECT, '--branch', 'main'], 'wrangler pages deploy dist --branch main');
console.log(`\nDone: ${SITE}`);
