/* Home: one screen. Background (series cover, or the trailer muted on loop) behind a dark gradient,
   the series title, "Watch Trailer", "Watch All N Episodes" and a small "Episodes" link.
   The background is decoration only: it has no tap handler and never starts an episode. */
import { featured } from './data.js';
import { $, esc, logoHTML, setImg, reducedMotion } from './ui.js';

const fv = $('fv'), home = $('home');
let cb = {};
let F = null;            // featured series
let videoBg = false;     // background is the muted trailer (series.md "homeBackground: trailer")

/* Background video on/off (paused while the player or the episodes page is open). */
export function setPlaying(p) {
  if (!videoBg) return;
  if (p) { fv.muted = true; const r = fv.play(); if (r && r.catch) r.catch(() => {}); } else fv.pause();
}

function useCoverOnly() {
  videoBg = false;
  fv.pause();
  fv.removeAttribute('src');
  fv.hidden = true;
  home.classList.remove('vbg');
}

function render() {
  F = featured();
  if (!F) return;
  setImg($('homeCover'), F.cover);
  setImg($('homeAmb'), F.cover);
  /* Title: the series logo image from series.md "logo:" when there is one, else text
     (in reading order: title, "One song. Ten episodes.", songwriter). */
  $('homeTitle').innerHTML = F.logo
    ? logoHTML(F)                                   // <img alt="<title>">
    : `<span class="lockup"><b>${esc(F.title)}</b>` + (F.label ? `<small>${esc(F.label)}</small>` : '') +
      (F.artist ? `<em>${esc(F.artist)}</em>` : '') + `</span>`;
  $('homeTitle').classList.toggle('img', !!F.logo);

  const n = F.episodes.length;
  $('homeAllLabel').textContent = n === 1 ? 'Watch the Episode' : `Watch All ${n} Episodes`;
  $('homeTrailer').hidden = !F.trailer;

  videoBg = !!(F.trailer && F.homeBackground === 'trailer' && !reducedMotion());
  if (videoBg) {
    fv.hidden = false;
    fv.muted = true;
    fv.src = F.trailer.video;
    home.classList.add('vbg');
    fv.addEventListener('error', () => { if (fv.getAttribute('src')) useCoverOnly(); }, { once: true });
  }
}

export function init(callbacks) {
  cb = callbacks;
  render();
  $('homeTrailer').addEventListener('click', () => F && F.trailer && cb.onPlayTrailer(F.slug));
  $('homeAll').addEventListener('click', () => F && cb.onPlaySeries(F.slug));
  $('homeList').addEventListener('click', () => F && cb.onOpenSeries(F.slug));
}
