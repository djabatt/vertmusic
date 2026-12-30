/* Home: one screen, in one of two layouts chosen at build time (HOME_LAYOUT, series.json "layout"):
     buttons  the series title, "Watch Trailer", "Watch All N Episodes" and a small "Episodes" link
     cards    a hero with the series title (tap = the episodes page), then two 2:3 cards:
              "Watch Trailer · 1:00" and "Watch All N Episodes · 16 min"
   Behind both: the trailer muted on loop (series.md "homeBackground: trailer"), with the series
   cover as its poster and as the fallback (no trailer, a video error, or reduced motion), under a
   dark gradient. The background itself has no tap handler. */
import { featured, layout } from './data.js';
import { $, esc, fmt, logoHTML, setImg, reducedMotion } from './ui.js';

const fv = $('fv'), home = $('home');
let cb = {};
let F = null;            // featured series
let videoBg = false;     // background is the muted trailer
let resumeAt = 0;        // where the background was when the player released it

/* Background video on/off. The trailer is only fetched when home is shown, so a deep link into the
   player never loads it. Paused under the episodes page; under the player it is also released
   ("release": no src, its download stops) so the episode gets all the bandwidth, and it carries on
   from the same point when the viewer comes back home. */
export function setPlaying(p, { release = false } = {}) {
  if (!videoBg) return;
  if (p) {
    if (!fv.getAttribute('src')) {
      fv.src = F.trailer.video;
      if (resumeAt) fv.addEventListener('loadedmetadata', () => { fv.currentTime = resumeAt % (fv.duration || Infinity); }, { once: true });
    }
    fv.muted = true;
    const r = fv.play(); if (r && r.catch) r.catch(() => {});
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

/* The title: the series logo image from series.md "logo:" when there is one, else text
   (in reading order: title, "One song. Ten episodes.", songwriter). */
function title(el) {
  el.innerHTML = F.logo
    ? logoHTML(F)                                   // <img alt="<title>">
    : `<span class="lockup"><b>${esc(F.title)}</b>` + (F.label ? `<small>${esc(F.label)}</small>` : '') +
      (F.artist ? `<em>${esc(F.artist)}</em>` : '') + `</span>`;
  el.classList.toggle('img', !!F.logo);
}

/* The background covers only the top of the screen and fades out above our title. Its height is set
   so the middle of the trailer frame (where the trailer's own text cards and logo sit) lands above
   the title on any screen: phone, short phone, desktop frame. Both layouts. */
function fitHeroBg() {
  const bg = home.querySelector('.bg'), frame = $('homeFrame');
  const t = $(home.dataset.layout === 'cards' ? 'heroTitle' : 'homeTitle');
  if (!t.offsetHeight) { bg.style.height = ''; return; }
  const fh = frame.clientHeight;
  const top = t.getBoundingClientRect().top - frame.getBoundingClientRect().top;
  const gap = 0.15 * frame.clientWidth * 16 / 9;   // half the height of the trailer's logo/text, plus air
  bg.style.height = Math.round(Math.max(fh * 0.36, Math.min(fh * 0.8, 2 * (top - gap)))) + 'px';
}

function render() {
  F = featured();
  if (!F) return;
  const cards = layout() === 'cards';
  home.dataset.layout = cards ? 'cards' : 'buttons';
  $('homeButtons').hidden = cards;
  $('homeCards').hidden = !cards;
  setImg($('homeCover'), F.cover);
  setImg($('homeAmb'), F.cover);

  const n = F.episodes.length;
  const all = n === 1 ? 'Watch the Episode' : `Watch All ${n} Episodes`;
  if (cards) {
    title($('heroTitle'));
    $('cardTrailer').hidden = !F.trailer;
    if (F.trailer) {
      setImg($('cardTrailerImg'), F.trailer.thumb || F.cover);
      $('cardTrailerMeta').textContent = F.trailer.duration ? fmt(F.trailer.duration) : 'Trailer';
      $('cardTrailer').setAttribute('aria-label', `Watch Trailer, ${$('cardTrailerMeta').textContent}`);
    }
    setImg($('cardAllImg'), F.cover || (F.episodes[0] && F.episodes[0].thumb));
    $('cardAllLabel').textContent = all;
    $('cardAllMeta').textContent = F.totalDuration ? `${Math.round(F.totalDuration / 60)} min` : `${n} episodes`;
    $('cardAll').setAttribute('aria-label', `${all}, ${$('cardAllMeta').textContent}`);
  } else {
    title($('homeTitle'));
    $('homeAllLabel').textContent = all;
    $('homeTrailer').hidden = !F.trailer;
  }

  if ('ResizeObserver' in window) new ResizeObserver(fitHeroBg).observe($('homeFrame'));
  fitHeroBg();

  videoBg = !!(F.trailer && F.homeBackground === 'trailer' && !reducedMotion());
  if (videoBg) {
    fv.hidden = false;
    fv.muted = true;
    if (F.cover) fv.poster = F.cover;
    home.classList.add('vbg');          // src is set by setPlaying(true), when home is shown
    fv.addEventListener('error', () => { if (fv.getAttribute('src')) useCoverOnly(); });
  } else {
    fv.removeAttribute('autoplay');
  }
}

export function init(callbacks) {
  cb = callbacks;
  render();
  const trailer = () => F && F.trailer && cb.onPlayTrailer(F.slug);
  const all = () => F && cb.onPlaySeries(F.slug);
  const list = () => F && cb.onOpenSeries(F.slug);
  $('homeTrailer').addEventListener('click', trailer);
  $('homeAll').addEventListener('click', all);
  $('homeList').addEventListener('click', list);
  $('cardTrailer').addEventListener('click', trailer);
  $('cardAll').addEventListener('click', all);
  $('homeHero').addEventListener('click', list);    // the hero, its title and the Episodes link in it
}
