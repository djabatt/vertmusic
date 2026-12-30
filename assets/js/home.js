/* Home: one screen. The trailer plays muted on loop at the top (series.md "homeBackground: trailer";
   the series cover is its poster and the fallback: no trailer, a video error, or reduced motion) and
   fades into the page above the Vertical Music logo + "Every Song Tells a Story." (the trailer is the
   brand trailer). Then "Watch Trailer", "Watch <series>" ("All N episodes": EP 01, then swipe) and a
   small "Episodes" link (the series page). The background itself has no tap handler. */
import { featured } from './data.js';
import { $, setImg, reducedMotion, tryPlay } from './ui.js';

const fv = $('fv'), home = $('home');
let cb = {};
let F = null;            // featured series
let videoBg = false;     // the trailer plays behind the home screen
let resumeAt = 0;        // where it was when the player released it

/* Background video on/off. The trailer is only fetched when home is shown, so a deep link into the
   player never loads it. Paused under the episodes page; under the player it is also released
   ("release": no src, its download stops) so the episode gets all the bandwidth, and it carries on
   from the same point when the viewer comes back home. Always muted. */
export function setPlaying(p, { release = false } = {}) {
  if (!videoBg) return;
  if (p) {
    if (!fv.getAttribute('src')) {
      fv.src = F.trailer.video;
      if (resumeAt) fv.addEventListener('loadedmetadata', () => { fv.currentTime = resumeAt % (fv.duration || Infinity); }, { once: true });
    }
    fv.muted = true;
    tryPlay(fv);
  } else {
    fv.pause();
    if (release && fv.getAttribute('src')) {
      resumeAt = fv.currentTime;
      fv.removeAttribute('src');
      fv.load();
    }
  }
}

function useCoverOnly() {
  videoBg = false;
  fv.pause();
  fv.removeAttribute('src');
  fv.hidden = true;
  home.classList.remove('vbg');
}

/* The background covers only the top of the screen and fades out above our logo. Its height is set
   so the middle of the trailer frame (where the trailer's own text cards sit) lands above the logo
   on any screen: phone, short phone, desktop frame. */
function fitHeroBg() {
  const bg = home.querySelector('.bg'), frame = $('homeFrame'), t = $('homeTitle');
  if (!t.offsetHeight) { bg.style.height = ''; return; }
  const fh = frame.clientHeight;
  const top = t.getBoundingClientRect().top - frame.getBoundingClientRect().top;
  const gap = 0.15 * frame.clientWidth * 16 / 9;   // half the height of the trailer's text, plus air
  bg.style.height = Math.round(Math.max(fh * 0.36, Math.min(fh * 0.8, 2 * (top - gap)))) + 'px';
}

function render() {
  F = featured();
  if (!F) return;
  setImg($('homeCover'), F.cover);
  setImg($('homeAmb'), F.cover);
  const n = F.episodes.length;
  $('homeAllLabel').textContent = `Watch ${F.title}`;
  $('homeAllSub').textContent = n === 1 ? '1 episode' : `All ${n} episodes`;
  $('homeTrailer').hidden = !F.trailer;
  if ('ResizeObserver' in window) new ResizeObserver(fitHeroBg).observe($('homeFrame'));
  fitHeroBg();

  videoBg = !!(F.trailer && F.homeBackground === 'trailer' && !reducedMotion());
  if (videoBg) {
    fv.hidden = false;
    fv.muted = true;
    if (F.cover) fv.poster = F.cover;
    home.classList.add('vbg');          // src is set by setPlaying(true), when home is shown
    fv.addEventListener('error', () => { if (fv.getAttribute('src')) useCoverOnly(); });
    /* loop before the trailer's own end card (the Vertical Music logo), which would sit right
       above ours (series.md "homeLoopEnd") */
    const end = F.trailer.homeLoopEnd;
    if (end) fv.addEventListener('timeupdate', () => { if (fv.currentTime >= end - 0.3) fv.currentTime = F.trailer.start || 0; });
  } else {
    fv.removeAttribute('autoplay');
  }
}

export function init(callbacks) {
  cb = callbacks;
  render();
  $('homeTrailer').addEventListener('click', () => F && F.trailer && cb.onPlayTrailer(F.slug));
  $('homeAll').addEventListener('click', () => F && cb.onPlaySeries(F.slug));
  $('homeList').addEventListener('click', () => F && cb.onOpenSeries(F.slug));
}
