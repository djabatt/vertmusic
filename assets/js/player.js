/* Full-screen player.
   ONE <video id="pv"> is reused for every episode (only its src changes). iOS grants sound
   permission per element after a user gesture, so reusing it keeps sound on across episodes. */
import { S } from './state.js';
import { getSeries } from './data.js';
import { markWatched, getFlag, setFlag } from './progress.js';
import { preloadVideo } from './preload.js';
import { attachPager } from './gestures.js';
import { $, esc, I, setImg, tryPlay, reducedMotion, epLabel, logoHTML } from './ui.js';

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
/* Item at position i: -1 is the trailer, else an episode. The trailer sits above EP 01 when the
   session reached it (Watch Trailer, or after the last episode); "Watch All" starts at EP 01 with
   nothing above it. */
const hasTrailer = () => !!(series() && series().trailer);
const minEp = () => (S.intro && hasTrailer() ? -1 : 0);
function item(i) {
  const s = series();
  if (!s || i < minEp() || i >= s.episodes.length) return null;
  if (i === -1) return { title: 'Vertical Music', label: 'TRAILER', video: s.trailer.video, start: s.trailer.start };
  return { ...s.episodes[i], label: epLabel(i + 1) };
}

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


/* Shown only when the episode changes: "EP 03" + title, then fades. */
function showTitle() {
  const e = item(S.ep);
  epTitle.innerHTML = `<small>${e.label}</small><b>${esc(e.title)}</b>`;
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
  if (getFlag(HINT_KEY) || !s || !item(S.ep + 1)) return;
  hintT = setTimeout(() => { if (isOn() && !busy && !pv.paused) $('swHint').classList.add('show'); }, HINT_DELAY);
}
function learnedSwipe() {
  clearTimeout(hintT);
  $('swHint').classList.remove('show');
  setFlag(HINT_KEY);
}

function updateArrows() {
  const s = series();
  $('plUp').disabled = !s || !item(S.ep - 1);
  $('plDown').disabled = !s || !item(S.ep + 1);
}

/* ---------- episode loading ---------- */
function loadEp(autoplay) {
  const s = series(), e = item(S.ep);
  stage.classList.remove('failed');
  stage.classList.add('loading');
  if (scrub) { clearTimeout(scrub.trail); scrub = null; stage.classList.remove('scrubbing'); }   // episode changed mid-scrub
  prog.style.width = '0';

  pv.removeAttribute('poster');
  pv.src = e.video;
  pv.muted = S.muted;
  if (e.start) pv.addEventListener('loadedmetadata', () => { if (pv.currentTime < e.start) pv.currentTime = e.start; }, { once: true });
  if (autoplay) tryPlay(pv, forcedMute); else setPP(false);

  /* no per-episode thumbnails: the panes that slide in and the desktop glow use the series cover */
  setImg($('plAmb'), s.cover);
  const pe = item(S.ep - 1), ne = item(S.ep + 1);
  setImg($('paneP'), pe && s.cover);
  setImg($('paneN'), (ne || afterLast()) && s.cover);

  /* the series logo image when there is one (alt = the title), else the title as text */
  if ($('plLogo').dataset.sid !== s.slug) {
    $('plLogo').dataset.sid = s.slug;
    $('plLogo').classList.toggle('img', !!s.logo);
    if (s.logo) $('plLogo').innerHTML = logoHTML(s); else $('plLogo').textContent = s.title;
  }
  updateArrows();
  scheduleHint();
  $('plLogo').setAttribute('aria-label', `Open ${s.title} series page`);
  showTitle();

  if (ne) preloadVideo(ne.video);
  else if (afterLast()) preloadVideo(s.trailer.video);   // the trailer follows the last episode
}

/* On the last episode with a trailer: the trailer comes next (when it ends). */
const afterLast = () => { const s = series(); return !!(s && hasTrailer() && S.ep === s.episodes.length - 1); };

/* Animated change of episode (swipe, wheel, keys, auto-next). "to" overrides the target
   (the trailer after the last episode slides in from below like a next episode). */
function slide(dir, to) {
  const s = series();
  if (!s || busy) return;
  if (to === -1) S.intro = true;
  const t = to ?? S.ep + dir;
  if (!item(t)) { setTrack(0, true); stage.classList.remove('drag'); return; }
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

/* Next item. When a video ends: an episode is marked watched; after the last episode the trailer
   plays; when the trailer ends the viewer goes back home. */
export function next(fromEnd) {
  const s = series();
  if (!s) return;
  if (fromEnd && S.ep >= 0) markWatched(s.slug, S.ep);
  if (fromEnd && S.ep === -1) { cb.onHome && cb.onHome(); return; }
  if (fromEnd && afterLast()) { slide(1, -1); return; }
  if (item(S.ep + 1)) slide(1);
  else if (fromEnd) cb.onHome && cb.onHome();      // last episode and no trailer
}

/* A change of episode the viewer asked for (swipe, wheel, keys, arrows): also retires the hint. */
export function step(dir) {
  learnedSwipe();
  if (dir > 0) next(false); else prev();
}

export function prev() {
  if (item(S.ep - 1)) slide(-1);
  else { pv.currentTime = item(S.ep).start || 0; tryPlay(pv, forcedMute); }
}

/* Tap / Space: toggle playback and bring the controls up. */
export function toggle() {
  if (stage.classList.contains('failed')) return;
  pv.paused ? tryPlay(pv, forcedMute) : pv.pause();
  revealUI(UI_AFTER_TAP);
}

/* ---------- open / close / jump ---------- */
export function open(sid, ep, { autoplay = true } = {}) {
  setTrack(0, false);
  busy = false;
  S.sid = sid;
  S.ep = ep;
  S.intro = ep === -1;
  player.classList.add('on');
  player.setAttribute('aria-hidden', 'false');
  loadEp(autoplay);
}

/* Jump to an episode in the open series without the slide animation. */
export function show(ep, { autoplay = true } = {}) {
  if (ep === -1) S.intro = true;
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
  player.classList.remove('on');
  player.setAttribute('aria-hidden', 'true');
  S.sid = null;
  S.intro = false;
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
  if (!S.muted && pv.paused && !stage.classList.contains('failed')) tryPlay(pv, forcedMute);
  revealUI(UI_AFTER_TAP);
  cb.onMuteChange && cb.onMuteChange();
}
function forcedMute() { cb.onForcedMute && cb.onForcedMute(); renderMute(); soundHint(); }

export function tick() {
  if (pv.duration && !scrub) showPos(pv.currentTime);
}

/* ---------- seek bar (TikTok-style scrubbing) ----------
   Press on the bar = jump there; drag = scrub: the video pauses, the frame follows the finger
   (seeks throttled to one per SEEK_EVERY ms, fastSeek where the browser has it), "0:42 / 1:36"
   shows above the bar. Release = exact seek, and playback resumes if it was playing.
   The bar is above the swipe layer, so it never starts a swipe or a tap-to-pause. */
const SEEK_EVERY = 100;
const seekEl = $('plSeek'), seekTime = $('plSeekTime');
let scrub = null;
const mmss = t => { t = Math.max(0, Math.floor(t)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
function showPos(t) {
  const d = pv.duration || 0;
  prog.style.width = d ? `${Math.min(100, (t / d) * 100)}%` : '0';
  seekEl.setAttribute('aria-valuemax', String(Math.round(d)));
  seekEl.setAttribute('aria-valuenow', String(Math.round(t)));
  seekEl.setAttribute('aria-valuetext', `${mmss(t)} of ${mmss(d)}`);
}
const clampT = t => Math.max(0, Math.min(t, (pv.duration || 0) - 0.05));
function seekTo(t, exact) {
  if (exact || typeof pv.fastSeek !== 'function') pv.currentTime = t; else pv.fastSeek(t);
}
function scrubAt(clientX, final) {
  const r = seekEl.getBoundingClientRect();
  const t = clampT(((clientX - r.left) / r.width) * pv.duration);
  scrub.t = t;
  showPos(t);
  seekTime.innerHTML = `${mmss(t)} <span>/ ${mmss(pv.duration)}</span>`;
  const now = performance.now();
  clearTimeout(scrub.trail);
  if (final) { seekTo(t, true); return; }
  if (now - scrub.last >= SEEK_EVERY) { scrub.last = now; seekTo(t, false); }
  /* trailing seek: when the finger rests, show the exact frame under it (fastSeek may stop at a keyframe) */
  scrub.trail = setTimeout(() => { if (scrub) { scrub.last = performance.now(); seekTo(scrub.t, true); } }, SEEK_EVERY);
}
function scrubEnd(e) {
  if (!scrub || e.pointerId !== scrub.id) return;
  if (e.type === 'pointerup') scrubAt(e.clientX, true); else seekTo(scrub.t, true);
  const resume = scrub.wasPlaying;
  clearTimeout(scrub.trail);
  scrub = null;
  stage.classList.remove('scrubbing');
  if (resume) tryPlay(pv, forcedMute);
}
function attachSeek() {
  seekEl.addEventListener('pointerdown', e => {
    e.stopPropagation();
    if ((e.pointerType === 'mouse' && e.button !== 0) || busy || !pv.duration || stage.classList.contains('failed')) return;
    e.preventDefault();
    scrub = { id: e.pointerId, wasPlaying: !pv.paused, last: 0, t: pv.currentTime };
    try { seekEl.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
    stage.classList.add('scrubbing');
    if (!pv.paused) pv.pause();
    scrubAt(e.clientX, false);
  });
  seekEl.addEventListener('pointermove', e => { if (scrub && e.pointerId === scrub.id) scrubAt(e.clientX, false); });
  seekEl.addEventListener('pointerup', scrubEnd);
  seekEl.addEventListener('pointercancel', scrubEnd);
  seekEl.addEventListener('lostpointercapture', scrubEnd);
  seekEl.addEventListener('click', e => e.stopPropagation());
}

/* Keyboard (desktop): ArrowLeft / ArrowRight = -5 / +5 s */
export function seekBy(sec) {
  if (!isOn() || !pv.duration || busy) return;
  const t = clampT(pv.currentTime + sec);
  seekTo(t, true);
  showPos(t);
  revealUI(UI_AFTER_TAP);
}
export const isScrubbing = () => !!scrub;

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
  attachSeek();
  $('plLogo').addEventListener('click', () => cb.onLogo && cb.onLogo());

  attachPager({
    hit: $('plHit'), stage,
    isBusy: () => busy,
    canGo: dir => !!item(S.ep + dir),
    dragStart: () => stage.classList.add('drag'),
    move: dy => setTrack(dy, false),
    commit: dir => { learnedSwipe(); slide(dir); },
    cancel: () => { setTrack(0, true); stage.classList.remove('drag'); },
    tap: toggle,
    wheel: dir => step(dir)
  });
  $('plSnd').addEventListener('click', toggleSound);
  $('plTfs').addEventListener('click', () => { if (S.muted) toggleSound(); });
  renderMute();
  $('plUp').addEventListener('click', () => step(-1));
  $('plDown').addEventListener('click', () => step(1));
}
