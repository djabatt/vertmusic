/* Watch Page main: featured video (autoplays muted, tap to pause, session mute), series rail. */
import { S } from './state.js';
import { featured, liveSeries, comingSoon } from './data.js';
import { $, esc, I, logoHTML, setImg, tryPlay } from './ui.js';

const fv = $('fv'), feat = $('feat'), prog = $('featProg');
let cb = {};
let F = null;            // featured series
let start = 0;           // seconds to skip at the start of the featured video (logo intro)
let wantPlay = false;    // what the UI wants; the paused/playing look follows the real video events

export function renderMute() {
  $('muteBtn').innerHTML = S.muted ? I.muted : I.sound;
  $('muteBtn').setAttribute('aria-label', S.muted ? 'Turn sound on' : 'Turn sound off');
}

/* The player changed the session sound setting. */
export function syncMute() { fv.muted = S.muted; renderMute(); }

export function setPlaying(p) {
  wantPlay = p;
  if (!F) return;
  if (p) { fv.muted = S.muted; tryPlay(fv, cb.onForcedMute); } else fv.pause();
}

export function tick() {
  if (!fv.duration) return;
  if (start) {
    /* skip the intro on load and on every loop, before it is shown */
    if (fv.currentTime < start - 0.25 || fv.currentTime > fv.duration - 0.12) fv.currentTime = start;
  }
  const span = fv.duration - start;
  prog.style.width = `${span > 0 ? Math.max(0, (fv.currentTime - start) / span) * 100 : 0}%`;
}

function setFeaturedSource(url, skip) {
  start = skip;
  fv.src = url;
  if (start) fv.addEventListener('loadedmetadata', () => { fv.currentTime = start; }, { once: true });
}

/* Caption over the featured video.
   Trailer mode: VM logo + "Every Song Tells a Story." (tap = trailer full screen with sound)
                 + "Watch <series>" (EP 01).
   Series mode (no trailer): series title + episode count (tap = series page). */
function renderCaption() {
  const trailer = !!F.trailer;
  $('featTrailer').hidden = !trailer;
  $('featWho').hidden = trailer;
  feat.classList.toggle('trailer', trailer);
  $('featWatch').textContent = `Watch ${F.title}`;
  const first = F.episodes[0];
  const poster = trailer ? F.trailer.thumb : first && first.thumb;
  if (poster) fv.poster = poster; else fv.removeAttribute('poster');
}

function renderFeatured() {
  F = featured();
  if (!F) { feat.hidden = true; return; }
  setFeaturedSource(F.featuredVideo, F.featuredStart || 0);
  /* trailer missing or broken -> fall back to episode 1 (once), and stop offering the trailer */
  if (F.featuredFallback) {
    const fb = F.featuredFallback;
    const onError = () => {
      if (!fv.getAttribute('src')) return;
      fv.removeEventListener('error', onError);
      F.trailer = null;
      renderCaption();
      setFeaturedSource(fb.video, fb.start || 0);
      if (wantPlay) setPlaying(true);
    };
    fv.addEventListener('error', onError);
  }
  renderCaption();
  setImg($('featAmb'), F.cover);
  $('featLogo').innerHTML = logoHTML(F);
  const n = F.episodes.length;
  $('featSub').textContent = [`${n} episode${n === 1 ? '' : 's'}`, F.genre].filter(Boolean).join(' · ');
  $('featWho').setAttribute('aria-label', `Open ${F.title} series page`);
}

function card(s) {
  const n = s.episodes.length;
  return `<button class="card" data-sid="${esc(s.slug)}" aria-label="Play ${esc(s.title)} from episode 1"${s.accent ? ` style="--accent:${esc(s.accent)}"` : ''}>` +
    `<span class="th">${s.cover ? `<img src="${esc(s.cover)}" alt="" loading="lazy">` : ''}` +
    `<span class="cnt glass">${n} episode${n === 1 ? '' : 's'}</span><span class="logo">${logoHTML(s)}</span></span>` +
    `<span class="nm">${esc(s.title)}</span><span class="sub">${esc(s.artist || s.genre || '')}</span></button>`;
}

function soonCard(title, sub) {
  return `<div class="card soon"><span class="th"><span class="tag">${I.vmLogo}<b>COMING SOON</b><span>${esc(sub)}</span></span></span>` +
    `<span class="nm">${esc(title)}</span><span class="sub">Stay tuned</span></div>`;
}

function renderRail() {
  const soon = comingSoon();
  $('rail').innerHTML = liveSeries().map(card).join('') +
    (soon.length ? soon.map(s => soonCard(s.title, s.artist || 'In production')).join('')
      : soonCard('More from Vertical Music', 'New series in production'));
}

export function init(callbacks) {
  cb = callbacks;
  renderFeatured();
  renderRail();
  renderMute();

  fv.addEventListener('play', () => feat.classList.remove('paused'));
  fv.addEventListener('pause', () => feat.classList.add('paused'));

  const toggle = () => setPlaying(fv.paused);
  $('featHit').addEventListener('click', toggle);
  $('featHit').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
  $('featWho').addEventListener('click', () => F && cb.onOpenSeries(F.slug));
  $('featTrailerOpen').addEventListener('click', () => F && F.trailer && cb.onPlayTrailer(F.slug));
  $('featWatch').addEventListener('click', () => F && cb.onPlaySeries(F.slug));
  $('muteBtn').addEventListener('click', () => {
    S.muted = !S.muted;
    renderMute();
    fv.muted = S.muted;
    cb.onMuteChange();
    if (wantPlay || !fv.paused) tryPlay(fv, cb.onForcedMute);   // inside the tap, so iOS allows sound
  });

  $('rail').addEventListener('click', e => {
    const c = e.target.closest('.card[data-sid]');
    if (c) cb.onPlaySeries(c.dataset.sid);
  });
  const step = d => $('rail').scrollBy({ left: d * $('rail').clientWidth * 0.8, behavior: 'smooth' });
  $('railPrev').addEventListener('click', () => step(-1));
  $('railNext').addEventListener('click', () => step(1));
}
