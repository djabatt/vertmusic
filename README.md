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

## Add or change a series

1. Create a folder `series/<slug>/`. Use lowercase letters, numbers and dashes, e.g. `series/sunny/`.
2. Add a `series.md` like this:

   ```md
   ---
   title: Sunny
   artist: Bobby Hebb          # optional, shown above the title
   genre: Music vertical       # optional
   accent: "#FFC94D"           # optional colour for the title lockup (keep the quotes)
   order: 2                    # position in the series rail
   status: live                # live | coming-soon
   featured: false             # exactly one live series is featured on the home page
   logo: logo.svg              # optional, file in this folder; otherwise the title is set in type
   cover: cover.jpg            # optional, defaults to cover.jpg, then the first episode thumbnail
   episodes:
     - title: Sunny
       video: ep01.mp4         # file name under MEDIA_BASE/<slug>/, or a full https:// URL
       duration: 98            # seconds, optional
       description: One line shown in the episode list.
   ---
   The series description goes here, below the closing line. Blank lines start new paragraphs.
   ```

   Optional for the featured series:
   - `trailer: trailer.mp4` plays `<MEDIA_BASE>/trailer/trailer.mp4` on the home page
     (`trailerStart:` seconds to skip). If the trailer is missing locally at build time, or
     fails to load in the browser, episode 1 plays instead.
   - `featuredStart: 7.5` sets the seconds to skip when episode 1 is featured (e.g. a logo intro).
   - `featuredVideo: some.mp4` plays a different file from the series folder (instead of `trailer`).

3. Upload the videos to the media bucket under `<slug>/` (locally: `media/<slug>/`).
4. Run `npm run thumbs` to make the episode thumbnails (`series/<slug>/thumbs/epNN.jpg`, first
   visible frame). This needs [ffmpeg](https://ffmpeg.org/) installed.
5. Run `npm run data` (or `npm run dev`) and fix anything it reports. Errors stop the build;
   warnings don't.
6. Commit, then run `npm run deploy` (see Deploy below).

Videos must contain no burned-in titles; all text comes from `series.md`. Encode as H.264 + AAC MP4,
9:16 (540×960 or 720×1280), with `-movflags +faststart` so playback starts before the whole file downloads.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Build `series.json` and serve the repo at port 3000 |
| `npm run data` | Build and validate `series.json` only |
| `npm run thumbs` | Make missing episode thumbnails with ffmpeg (`node tools/thumbs.js --force` remakes all) |
| `npm run build` | Build `series.json` and assemble the deployable `dist/` folder (prints file count and size) |
| `npm run encode` | Web encodes from `media/originals/` (only read) into `media/<slug>/` |
| `npm run serve:dist` | Serve `dist/` at port 3001, to check the production build locally |
| `npm run deploy` | Build `dist/` and upload it to Cloudflare Pages as production (`wrangler pages deploy … --branch main`) |

## Deploy (Cloudflare Pages, direct upload)

1. Once: `npx wrangler login` (pick the Vertical Music account).
2. `npm run deploy`. It builds `dist/` and uploads it to the Pages project `vertical-music-watch`.
   `--branch main` makes it the production deploy (our git branch is `dev`; without it Cloudflare
   makes a preview deploy).

What goes into `dist/`: the pages, `series.json`, `_headers`, `manifest.webmanifest`, `assets/`,
the images in `series/` (thumbs, cover, link-preview image) and the encoded videos that
`series.json` points at (`media/<slug>/`, `media/trailer/`). Never `media/originals`, `series.md`,
`CLAUDE.md`, PDFs or the prototype. The build fails if any file is 25 MB or more (Pages limit).

Videos (`functions/media/[[path]].js`): Pages answers Range requests on static files with
200 + the whole file, and iPhone Safari only plays video from a server that returns 206. A Pages
Function on `/media/*` serves the byte ranges itself (206 / 416 / HEAD / If-Range), taking file
sizes from `functions/media-sizes.json`, which the build writes (generated, gitignored; so always
build before deploying, as `npm run deploy` does). `wrangler pages deploy` picks up `functions/`
from the repo root. Only `/media/*` runs the Function; every other path stays static. Check it
locally with `npx wrangler pages dev dist`.

Caching (`_headers`): pages and `series.json` always revalidate; `assets/`, `series/` and `media/`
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
  home.js      featured video, series rail
  player.js    full-screen player (one <video> reused for every episode)
  gestures.js  swipe / tap / wheel for the player
  preload.js   preloads the next episode
  series.js    series page
  progress.js  watched episodes, stored in this browser
  ui.js        helpers, icons, series logo markup
tools/
  build.js     series/*/series.md -> series.json (+ dist/)
  thumbs.js    episode thumbnails, series cover and link-preview image (og.jpg) with ffmpeg
  encode.js    web encodes of the originals
_headers               Cloudflare Pages headers (cache, noindex)
functions/media/       Pages Function: byte-range video serving for /media/*
manifest.webmanifest   web-app manifest (icons in assets/img/)
```
