# Vertical Music: Watch portal

The vertical (9:16) streaming site for Vertical Music series, served at `watch.verticalmusic.ai`.
It's a static site in plain HTML, CSS and JavaScript, with no backend. Every series is a folder
with a `series.md` file. A small build script turns those files into `series.json`, and the page
renders everything from that file.

## Run it locally

Requires Node 18+.

```bash
npm install
npm run dev          # builds series.json and serves the site at http://localhost:3000
```

Episode videos are not in Git. For local work, put them in `media/<series-slug>/`
(that folder is ignored), for example `media/wichita-lineman/ep01.mp4`.

To test on a phone, connect it to the same Wi-Fi and open `http://<your-computer-IP>:3000`.
Always check swipe and sound on a real iPhone.

## What the viewer sees

- **Home:** one screen, no scrolling. The trailer plays muted on loop at the top
  (`homeBackground: trailer`; the cover is its poster and the fallback when there is no trailer, it
  fails to load, or the viewer prefers reduced motion) and fades into a dark page under the title.
  The Vertical Music logo + "Every Song Tells a Story." (the trailer is the brand trailer), two big
  buttons only: **Watch Trailer** (full screen, with sound) and **Watch Wichita Lineman · All 10
  episodes**, which opens the episodes page. The background loops before the trailer's own end logo
  (`homeLoopEnd` in series.md).
- **Player:** tap an episode on the episodes page to play it, then swipe up for the next episode, down
  for the previous one, without going back to the list. Back (or Esc, or the series logo top left)
  returns to the list with that episode highlighted; Back from the list goes home. A one-time "Swipe up for next
  episode" hint is the only instruction. After EP 10 the trailer plays; when the trailer ends the
  viewer is back home. From the trailer, swipe up goes to EP 01.
- **Episodes page:** cover with the series logo over it, description, Play / Continue, and the list of episodes, each with a
  9:16 thumbnail (`thumbs/epNN.jpg`).

## Add or change a series

1. Create a folder `series/<slug>/`. Use lowercase letters, numbers and dashes.
2. Add a `series.md` like this:

   ```md
   ---
   title: Wichita Lineman
   label: One song. Ten episodes.   # optional line under the title
   artist: Jimmy Webb               # optional, the songwriter
   genre: Drama                     # optional
   order: 1
   status: live                     # live | draft (draft = not shown)
   featured: true                   # exactly one live series is featured on the home page
   credit: Commissioned by Primary Wave   # optional, on the episodes page
   trailer: trailer.mp4             # optional: <MEDIA_BASE>/trailer/trailer.mp4
   homeLoopEnd: 52.2                # optional: the home background loops before this second
   homeBackground: trailer          # trailer (muted loop on the home page) | cover
   coverFrame: { episode: 8, time: 70 }   # the frame npm run cover turns into cover.jpg (no burned-in text)
   ogFrame: { episode: 1, time: 28.5 }    # optional: another frame for og.jpg (link preview), else coverFrame
   ogFocus: 0.5                     # where the 1200x630 link-preview crop sits (0 top, 1 bottom)
   logo: logo.png                   # optional series logo (transparent PNG/SVG in this folder); a logo.webp
                                    # next to it is used first. Without a logo the title is text
   cover: cover.jpg                 # optional, defaults to cover.jpg
   episodes:
     - title: "Get Up"
       video: ep01.mp4              # file name under MEDIA_BASE/<slug>/, or a full https:// URL
       duration: 97                 # seconds, optional
       thumbAt: 8                   # optional: thumbnail frame in seconds (default: first non-black frame)
       description: "One line shown in the episode list."
   ---
   The series description goes here, below the closing line. Blank lines start new paragraphs.
   ```

3. Put the master files in `media/originals/` and run `npm run encode` (web encodes into
   `media/<slug>/` and `media/trailer/`; the originals are only read).
4. Run `npm run cover` to make `cover.jpg` and `og.jpg` from `coverFrame`, the episode thumbnails
   `thumbs/epNN.jpg`. This needs
   [ffmpeg](https://ffmpeg.org/) installed.
5. Run `npm run data` (or `npm run dev`) and fix anything it reports. Errors stop the build;
   warnings don't.
6. Commit, then run `npm run deploy` (see Deploy below).

Episode videos should contain no burned-in titles; all text comes from `series.md`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Build `series.json` and serve the repo at port 3000 |
| `npm run data` | Build and validate `series.json` only |
| `npm run cover` (alias `npm run thumbs`) | Make `cover.jpg`, `og.jpg` and the episode thumbnails with ffmpeg (`node tools/thumbs.js --force` remakes them) |
| `npm run build` | Build `series.json` and assemble the deployable `dist/` folder (prints file count and size) |
| `npm run encode` | Web encodes from `media/originals/` (only read) into `media/<slug>/` and `media/trailer/` (720×1280 H.264, < 24 MB each; `--force` redoes all) |
| `npm run serve:dist` | Serve `dist/` at port 3001, to check the production build locally |
| `npm run deploy` | Build `dist/` and upload it as production (`--branch main`) → https://vertical-music-watch.pages.dev. The only deploy. |

## Deploy (Cloudflare Pages, direct upload)

1. Once: `npx wrangler login` (pick the Vertical Music account).
2. `npm run deploy`. It builds `dist/` and uploads it to the Pages project `vertical-music-watch`.
   `--branch main` makes it the production deploy (our git branch is `dev`; without it Cloudflare
   makes a preview deploy).
   `tools/deploy.js` runs it, and works on Windows too. There is one site, production: the
   demo-1 / demo-2 preview deployments were removed after the client approved demo 1 (30 Dec).

What goes into `dist/`: the pages, `series.json`, `_headers`, `manifest.webmanifest`, `assets/`,
the images in `series/` (cover, link-preview image, thumbnails) and the encoded videos that
`series.json` points at (`media/<slug>/`, `media/trailer/`). Never `media/originals`, `series.md`,
`CLAUDE.md`, PDFs or the prototype. The build fails if any file is 25 MB or more (Pages limit).

Videos (`functions/media/[[path]].js`): Pages answers Range requests on static files with
200 + the whole file, and iPhone Safari only plays video from a server that returns 206. A Pages
Function on `/media/*` serves the byte ranges itself (206 / 416 / HEAD / If-Range), taking file
sizes from `functions/media-sizes.json`, which the build writes (generated, gitignored; so always
build before deploying, as `npm run deploy` does). `wrangler pages deploy` picks up `functions/`
from the repo root. Only `/media/*` runs the Function; every other path stays static. Check it
locally with `npx wrangler pages dev dist`.

Caching (`_headers`): unversioned files (`/`, `index.html`, `series.json`, `manifest.webmanifest`,
`fonts.html`) are `no-cache`, so phones check for a new deploy every time; `assets/`, `series/` and `media/`
are cached for a year as immutable, which is safe because the build adds `?v=<content hash>` to
every URL that points at them.

Env vars for the build:
- `MEDIA_BASE`: default `media` (videos are copied into `dist/`). Set it to the video bucket URL
  (e.g. `https://media.verticalmusic.ai`) to serve videos from R2 instead; nothing is copied then.
- `SITE_URL`: absolute address used in the link-preview tags. Default
  `https://vertical-music-watch.pages.dev`; at launch `https://watch.verticalmusic.ai`.

**Private demo for now:** `index.html` has `<meta name="robots" content="noindex">` and `_headers`
sends `X-Robots-Tag: noindex` on every path. Remove both at launch.

## Links

- Home: `/`
- Player: `/?series=wichita-lineman&ep=3`
- Series page: `/?series=wichita-lineman&view=series`

The browser Back button and the phone's back gesture move from the series page to the player to home.

## Code map

```
index.html            page markup (home, player, series page)
assets/css/style.css  all styles
assets/js/
  main.js      boot and navigation (keeps screens and browser history in step)
  router.js    URL <-> screen, History API
  data.js      loads series.json
  state.js     shared state (sound, current series/episode)
  home.js      home screen (trailer background, logo + tagline, Watch Trailer / Watch Wichita Lineman)
  player.js    full-screen player (one <video> reused for every episode)
  gestures.js  swipe / tap / wheel for the player
  preload.js   preloads the next episode
  series.js    series page
  progress.js  watched episodes, stored in this browser
  ui.js        helpers, icons, series logo markup
tools/
  build.js     series/*/series.md -> series.json (+ dist/)
  thumbs.js    series cover, link-preview image (og.jpg), episode + trailer thumbnails with ffmpeg
  deploy.js    build + wrangler upload to production (branch main)
  encode.js    web encodes of the originals
_headers               Cloudflare Pages headers (cache, noindex)
functions/media/       Pages Function: byte-range video serving for /media/*
manifest.webmanifest   web-app manifest (icons in assets/img/)
```
