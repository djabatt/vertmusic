/* Full-screen player.
   ONE <video id="pv"> is reused for every episode (only its src changes). iOS grants sound
   permission per element after a user gesture, so reusing it keeps sound on across episodes. */
import { S } from './state.js';
import { getSeries } from './data.js';
import { markWatched, getFlag, setFlag } from './progress.js';
import { preloadVideo, preloadImage } from './preload.js';
import { attachPager } from './gestures.js';
import { $, esc, I, setImg, tryPlay, reducedMotion } from './ui.js';

const player = $('player'), stage = $('stage'), track = $('track'), pv = $('pv');
const ppBtn = $('plPP'), epTitle = $('epTitle'), prog = $('plProg');
const SLIDE_MS = 280;
const SLIDE_EASE = 'cubic-bezier(.2,.9,.25,1)';
const HINT_KEY = 'vm-swipe-hint-v1';   // set once the viewer has swiped
const HINT_DELAY = 3000;

let cb = {};
let busy = false;
let titleT = 0, uiT = 0, uiUntil = 0, hintT = 0, tfsT = 0;
const UI_AFTER_PLAY = 2000;   // ms the controls stay up after playback starts
const UI_AFTER_TAP = 2500;    // ms the controls stay up after a tap
const TITLE_MS = 2000;

export const isOn = () => player.classList.contains('on');
const series = () => getSeries(S.sid);

/* ---------- overlays ----------
   Minimal while playing: only the video, the progress line and a faded sound button.
   The controls (series name, full-strength sound button) come up while paused, for 2.5 s
   after a tap and for 2 s after playback starts. The play button shows only when paused. */
function revealUI(ms) {
  stage.classList.add('ui');
  clearTimeout(uiT);
  if (pv.paused) { uiUntil = Infinity; return; }
  uiUntil = Math.max(uiUntil === Infinity ? 0 : uiUntil, Date.now() + ms);
  uiT = setTimeout(() => { if (!pv.paused) stage.classList.remove('ui'); uiUntil = 0; }, uiUntil - Date.now());
}

function setPP(playing) {
  ppBtn.innerHTML = I.play;
  ppBtn.setAttribute('aria-label', 'Play');
  stage.classList.toggle('paused', !playing);
  if (playing) revealUI(UI_AFTER_PLAY); else revealUI(0);   // revealUI keeps a longer pending tap timer
}

export const epLabel = n => `EP ${String(n).padStart(2, '0')}`;

/* Shown only when the episode changes: "EP 03" + title, then fades. */
function showTitle() {
  const e = series().episodes[S.ep];
  epTitle.innerHTML = `<small>${epLabel(S.ep + 1)}</small><b>${esc(e.title)}</b>`;
  epTitle.classList.add('show');
  clearTimeout(titleT);
  titleT = setTimeout(() => epTitle.classList.remove('show'), TITLE_MS);
}

function setTrack(y, animate) {
  track.style.transition = animate ? `transform ${SLIDE_MS}ms ${SLIDE_EASE}` : 'none';
  track.style.transform = `translate3d(0,${y}px,0)`;
}

/* ---------- first-time swipe hint ----------
   3 s into an episode that has a next one, until the viewer swipes for the first time. */
function scheduleHint() {
  clearTimeout(hintT);
  $('swHint').classList.remove('show');
  const s = series();
  if (getFlag(HINT_KEY) || !s || S.ep >= s.episodes.length - 1) return;
  hintT = setTimeout(() => { if (isOn() && !busy && !pv.paused) $('swHint').classList.add('show'); }, HINT_DELAY);
}
function learnedSwipe() {
  clearTimeout(hintT);
  $('swHint').classList.remove('show');
  setFlag(HINT_KEY);
}

function updateArrows() {
  const s = series();
  $('plUp').disabled = !s || S.ep <= 0;
  $('plDown').disabled = !s || S.ep >= s.episodes.length - 1;
}

/* ---------- episode loading ---------- */
function loadEp(autoplay) {
  const s = series(), e = s.episodes[S.ep];
  hideEnd();
  stage.classList.remove('failed');
  stage.classList.add('loading');
  prog.style.width = '0';

  if (e.thumb) pv.poster = e.thumb; else pv.removeAttribute('poster');
  pv.src = e.video;
  pv.muted = S.muted;
  if (autoplay) tryPlay(pv, forcedMute); else setPP(false);

  setImg($('plAmb'), e.thumb);
  const pe = s.episodes[S.ep - 1], ne = s.episodes[S.ep + 1];
  setImg($('paneP'), pe && pe.thumb);
  setImg($('paneN'), ne && ne.thumb);

  $('plLogo').textContent = s.title;
  updateArrows();
  scheduleHint();
  $('plLogo').setAttribute('aria-label', `Open ${s.title} series page`);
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
  else if (fromEnd) showEnd();
}

/* ---------- end of the series: Coming Soon screen over the blurred last frame ---------- */
const isEnded = () => stage.classList.contains('ended');
function showEnd() {
  clearTimeout(hintT);
  $('swHint').classList.remove('show');
  epTitle.classList.remove('show');
  hideSoundHint();
  stage.classList.add('ended');
  $('endCard').setAttribute('aria-hidden', 'false');
  $('endAgain').focus({ preventScroll: true });
}
function hideEnd() {
  stage.classList.remove('ended');
  $('endCard').setAttribute('aria-hidden', 'true');
}

/* A change of episode the viewer asked for (swipe, wheel, keys, arrows): also retires the hint. */
export function step(dir) {
  if (isEnded()) return;
  learnedSwipe();
  if (dir > 0) next(false); else prev();
}

export function prev() {
  if (S.ep > 0) slide(-1);
  else { pv.currentTime = 0; tryPlay(pv, forcedMute); }
}

/* Tap / Space: toggle playback and bring the controls up. */
export function toggle() {
  if (stage.classList.contains('failed') || isEnded()) return;
  pv.paused ? tryPlay(pv, forcedMute) : pv.pause();
  revealUI(UI_AFTER_TAP);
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
  clearTimeout(uiT);
  clearTimeout(hintT);
  $('swHint').classList.remove('show');
  hideEnd();
  player.classList.remove('on');
  player.setAttribute('aria-hidden', 'true');
  S.sid = null;
}

export const pause = () => pv.pause();

/* ---------- sound (one session setting shared with the home page) ---------- */
export function renderMute() {
  const b = $('plSnd');
  b.innerHTML = S.muted ? I.muted : I.sound;
  b.setAttribute('aria-label', S.muted ? 'Turn sound on' : 'Turn sound off');
  b.setAttribute('aria-pressed', String(!S.muted));
  if (!S.muted) hideSoundHint();
}
export function setMuted(m) { pv.muted = m; renderMute(); }

/* "Tap for sound" pill next to the sound button, for 4 s (deep links start muted). */
export function soundHint() {
  if (!S.muted || !isOn()) return;
  $('plTfs').classList.add('show');
  clearTimeout(tfsT);
  tfsT = setTimeout(hideSoundHint, 4000);
}
function hideSoundHint() { clearTimeout(tfsT); $('plTfs').classList.remove('show'); }

/* Click handler: unmuting calls play() inside the tap, which is what iOS needs for sound. */
function toggleSound() {
  S.muted = !S.muted;
  pv.muted = S.muted;
  renderMute();
  if (!S.muted && pv.paused && !stage.classList.contains('failed') && !stage.classList.contains('ended')) tryPlay(pv, forcedMute);
  revealUI(UI_AFTER_TAP);
  cb.onMuteChange && cb.onMuteChange();
}
function forcedMute() { cb.onForcedMute && cb.onForcedMute(); renderMute(); soundHint(); }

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
    isBusy: () => busy || isEnded(),
    canGo: dir => { const s = series(); return !!s && S.ep + dir >= 0 && S.ep + dir < s.episodes.length; },
    dragStart: () => stage.classList.add('drag'),
    move: dy => setTrack(dy, false),
    commit: dir => { learnedSwipe(); slide(dir); },
    cancel: () => { setTrack(0, true); stage.classList.remove('drag'); },
    tap: toggle,
    wheel: dir => step(dir)
  });
  $('plSnd').addEventListener('click', toggleSound);
  $('endAgain').addEventListener('click', () => { show(0); cb.onEpisode && cb.onEpisode(); });
  $('endHome').addEventListener('click', () => cb.onHome && cb.onHome());
  $('plTfs').addEventListener('click', () => { if (S.muted) toggleSound(); });
  renderMute();
  $('plUp').addEventListener('click', () => step(-1));
  $('plDown').addEventListener('click', () => step(1));
}
