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
6. Commit and push. Cloudflare Pages rebuilds the site.

Videos must contain no burned-in titles; all text comes from `series.md`. Encode as H.264 + AAC MP4,
9:16 (540×960 or 720×1280), with `-movflags +faststart` so playback starts before the whole file downloads.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Build `series.json` and serve the repo at port 3000 |
| `npm run data` | Build and validate `series.json` only |
| `npm run thumbs` | Make missing episode thumbnails with ffmpeg (`node tools/thumbs.js --force` remakes all) |
| `npm run build` | Build `series.json` and assemble the deployable `dist/` folder |

## Deploy (Cloudflare Pages)

- Build command: `npm run build`
- Output directory: `dist`
- Environment variable: `MEDIA_BASE` = the public URL of the video bucket (e.g. `https://media.verticalmusic.ai`).
  Video paths in `series.md` resolve to `<MEDIA_BASE>/<slug>/<file>`.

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
  thumbs.js    episode thumbnails with ffmpeg
```
