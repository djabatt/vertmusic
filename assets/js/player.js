/* Full-screen player.
   ONE <video id="pv"> is reused for every episode (only its src changes). iOS grants sound
   permission per element after a user gesture, so reusing it keeps sound on across episodes. */
import { S } from './state.js';
import { getSeries } from './data.js';
import { markWatched } from './progress.js';
import { preloadVideo, preloadImage } from './preload.js';
import { attachPager } from './gestures.js';
import { $, esc, I, logoHTML, setImg, tryPlay, reducedMotion } from './ui.js';

const player = $('player'), stage = $('stage'), track = $('track'), pv = $('pv');
const ppBtn = $('plPP'), epTitle = $('epTitle'), prog = $('plProg');
const SLIDE_MS = 340;

let cb = {};
let busy = false;
let titleT = 0, ppT = 0;

export const isOn = () => player.classList.contains('on');
const series = () => getSeries(S.sid);

/* ---------- overlays ---------- */
function setPP(playing) {
  ppBtn.innerHTML = playing ? I.pause : I.play;
  ppBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  clearTimeout(ppT);
  if (playing) ppT = setTimeout(() => ppBtn.classList.add('fade'), 700);
  else ppBtn.classList.remove('fade');
}

function showTitle() {
  const e = series().episodes[S.ep];
  epTitle.innerHTML = `<small>Episode ${S.ep + 1}</small><b>${esc(e.title)}</b>`;
  epTitle.classList.add('show');
  clearTimeout(titleT);
  titleT = setTimeout(() => epTitle.classList.remove('show'), 3000);
}

function setTrack(y, animate) {
  track.style.transition = animate ? `transform ${SLIDE_MS}ms cubic-bezier(.2,.85,.25,1)` : 'none';
  track.style.transform = `translate3d(0,${y}px,0)`;
}

/* ---------- episode loading ---------- */
function loadEp(autoplay) {
  const s = series(), e = s.episodes[S.ep];
  stage.classList.remove('failed');
  stage.classList.add('loading');
  prog.style.width = '0';

  if (e.thumb) pv.poster = e.thumb; else pv.removeAttribute('poster');
  pv.src = e.video;
  pv.muted = S.muted;
  if (autoplay) tryPlay(pv, cb.onForcedMute); else setPP(false);

  setImg($('plAmb'), e.thumb);
  const pe = s.episodes[S.ep - 1], ne = s.episodes[S.ep + 1];
  setImg($('paneP'), pe && pe.thumb);
  setImg($('paneN'), ne && ne.thumb);

  $('plLogoBox').innerHTML = logoHTML(s);
  $('plLogo').setAttribute('aria-label', `Open ${s.title} series page`);
  $('dots').innerHTML = s.episodes.length > 1 ? s.episodes.map((_, i) => `<i${i === S.ep ? ' class="cur"' : ''}></i>`).join('') : '';
  showTitle();

  if (ne) { preloadVideo(ne.video); preloadImage(ne.thumb); }
  if (pe) preloadImage(pe.thumb);
}

/* Animated change of episode (swipe, wheel, keys, auto-next). */
function slide(dir) {
  const s = series();
  if (!s || busy) return;
  const t = S.ep + dir;
  if (t < 0 || t >= s.episodes.length) { setTrack(0, true); stage.classList.remove('drag'); return; }
  busy = true;
  pv.pause();
  stage.classList.add('drag');

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    track.removeEventListener('transitionend', finish);
    S.ep = t;
    loadEp(true);
    setTrack(0, false);
    void track.offsetHeight;
    stage.classList.remove('drag');
    busy = false;
    cb.onEpisode && cb.onEpisode();
  };
  if (reducedMotion()) { finish(); return; }     // no transition = no transitionend
  track.addEventListener('transitionend', finish);
  setTimeout(finish, SLIDE_MS + 150);             // safety net if transitionend is missed
  setTrack(-dir * stage.clientHeight, true);
}

export function next(fromEnd) {
  const s = series();
  if (!s) return;
  if (fromEnd) markWatched(s.slug, S.ep);
  if (S.ep < s.episodes.length - 1) slide(1);
  else if (fromEnd) cb.onFinished && cb.onFinished();
}

export function prev() {
  if (S.ep > 0) slide(-1);
  else { pv.currentTime = 0; tryPlay(pv, cb.onForcedMute); }
}

export function toggle() {
  if (stage.classList.contains('failed')) return;
  pv.paused ? tryPlay(pv, cb.onForcedMute) : pv.pause();
}

/* ---------- open / close / jump ---------- */
export function open(sid, ep, { autoplay = true } = {}) {
  setTrack(0, false);
  busy = false;
  S.sid = sid;
  S.ep = ep;
  player.classList.add('on');
  player.setAttribute('aria-hidden', 'false');
  loadEp(autoplay);
}

/* Jump to an episode in the open series without the slide animation. */
export function show(ep, { autoplay = true } = {}) {
  S.ep = ep;
  setTrack(0, false);
  loadEp(autoplay);
}

export function close() {
  pv.pause();
  clearTimeout(titleT);
  player.classList.remove('on');
  player.setAttribute('aria-hidden', 'true');
  S.sid = null;
}

export const pause = () => pv.pause();
export function setMuted(m) { pv.muted = m; }

export function tick() {
  if (pv.duration) prog.style.width = `${(pv.currentTime / pv.duration) * 100}%`;
}

/* ---------- wiring ---------- */
export function init(callbacks) {
  cb = callbacks;
  setPP(false);

  pv.addEventListener('play', () => setPP(true));
  pv.addEventListener('pause', () => setPP(false));
  pv.addEventListener('waiting', () => stage.classList.add('loading'));
  pv.addEventListener('playing', () => stage.classList.remove('loading'));
  pv.addEventListener('canplay', () => stage.classList.remove('loading'));
  pv.addEventListener('ended', () => next(true));
  pv.addEventListener('error', () => {
    if (!pv.getAttribute('src')) return;
    stage.classList.remove('loading');
    stage.classList.add('failed');
    setPP(false);
  });

  ppBtn.addEventListener('click', toggle);
  $('plLogo').addEventListener('click', () => cb.onLogo && cb.onLogo());

  attachPager({
    hit: $('plHit'), stage,
    isBusy: () => busy,
    canGo: dir => { const s = series(); return !!s && S.ep + dir >= 0 && S.ep + dir < s.episodes.length; },
    dragStart: () => stage.classList.add('drag'),
    move: dy => setTrack(dy, false),
    commit: dir => slide(dir),
    cancel: () => { setTrack(0, true); stage.classList.remove('drag'); },
    tap: toggle,
    wheel: dir => (dir > 0 ? slide(1) : prev())
  });
}
