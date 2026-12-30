/* Home, in one of two layouts chosen at build time (HOME_LAYOUT, series.json "layout"):
     buttons  one screen: the trailer muted on loop at the top, the series title, "Watch Trailer",
              "Watch All N Episodes" and a small "Episodes" link
     cards    the prototype's home (prototype-reference.html): a featured 9:16 area playing the trailer
              muted on loop ("Now playing", title, mute button, progress line; tap = EP 01, then swipe
              through the series), a "Series" rail of 2:3 cards (the series: its episodes page; the
              trailer: plays it), a footer.
   The series cover is the trailer's poster and the fallback (no trailer, a video error, reduced motion). */
import { S } from './state.js';
import { featured, layout, comingSoon } from './data.js';
import { $, esc, fmt, I, logoHTML, setImg, reducedMotion, tryPlay } from './ui.js';

const fv = $('fv'), home = $('home');
let cb = {};
let F = null;            // featured series
let cards = false;
let videoBg = false;     // the trailer plays behind / in the featured area
let resumeAt = 0;        // where it was when the player released it

/* Background video on/off. The trailer is only fetched when home is shown, so a deep link into the
   player never loads it. Paused under the episodes page; under the player it is also released
   ("release": no src, its download stops) so the episode gets all the bandwidth, and it carries on
   from the same point when the viewer comes back home. Buttons layout: always muted. Cards layout:
   follows the session sound (the mute button), like the prototype. */
export function setPlaying(p, { release = false } = {}) {
  if (cards) renderMute();
  if (!videoBg) return;
  if (p) {
    if (!fv.getAttribute('src')) {
      fv.src = F.trailer.video;
      if (resumeAt) fv.addEventListener('loadedmetadata', () => { fv.currentTime = resumeAt % (fv.duration || Infinity); }, { once: true });
    }
    fv.muted = cards ? S.muted : true;
    tryPlay(fv, forcedMute);
    if (cards) tick();
  } else {
    fv.pause();
    if (release && fv.getAttribute('src')) {
      resumeAt = fv.currentTime;
      fv.removeAttribute('src');
      fv.load();
    }
  }
}

function forcedMute() { if (cards) { cb.onSound && cb.onSound(true); renderMute(); } }

function useCoverOnly() {
  videoBg = false;
  fv.pause();
  fv.removeAttribute('src');
  fv.hidden = true;
  home.classList.remove('vbg');
}

/* ---------------- buttons layout ---------------- */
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
   the title on any screen: phone, short phone, desktop frame. */
function fitHeroBg() {
  const bg = home.querySelector('.bg'), frame = $('homeFrame'), t = $('homeTitle');
  if (cards || !t.offsetHeight) { bg.style.height = ''; return; }
  const fh = frame.clientHeight;
  const top = t.getBoundingClientRect().top - frame.getBoundingClientRect().top;
  const gap = 0.15 * frame.clientWidth * 16 / 9;   // half the height of the trailer's logo/text, plus air
  bg.style.height = Math.round(Math.max(fh * 0.36, Math.min(fh * 0.8, 2 * (top - gap)))) + 'px';
}

/* ---------------- cards layout ---------------- */
function renderMute() {
  const b = $('featMute');
  b.innerHTML = S.muted ? I.muted : I.sound;
  b.setAttribute('aria-label', S.muted ? 'Turn sound on' : 'Turn sound off');
}

/* thin progress line under the featured video, while home is showing */
let raf = 0;
function tick() {
  cancelAnimationFrame(raf);
  const step = () => {
    if (fv.duration) $('featProg').style.width = (fv.currentTime / fv.duration * 100) + '%';
    if (!fv.paused) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
}

const SOON_ICON = '<svg width="34" height="34" viewBox="0 0 26 26" aria-hidden="true"><defs><linearGradient id="vmgSoon" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#27E6F9"/><stop offset="1" stop-color="#0A84F5"/></linearGradient></defs><g fill="url(#vmgSoon)"><rect x="2" y="10" width="2.6" height="6" rx="1.3"/><rect x="7" y="7" width="2.6" height="12" rx="1.3"/><rect x="11.7" y="2" width="2.6" height="22" rx="1.3"/><rect x="16.4" y="7" width="2.6" height="12" rx="1.3"/><rect x="21.4" y="10" width="2.6" height="6" rx="1.3"/></g></svg>';

function card({ act, img, pill, name, sub, label }) {
  return `<button class="card" data-act="${act}" aria-label="${esc(label)}"><span class="th">` +
    `<img src="${esc(img || '')}" alt="" loading="lazy" decoding="async"><span class="cnt glass">${esc(pill)}</span>` +
    `<span class="ctitle">${esc(name)}</span></span><span class="nm">${esc(name)}</span><span class="sub">${esc(sub)}</span></button>`;
}

function renderCards() {
  const n = F.episodes.length;
  setImg($('pCover'), F.cover);
  setImg($('pAmb'), F.cover);
  $('pVbox').appendChild(fv);                      // the one background <video>, inside the featured frame
  $('pH1').textContent = F.title;
  $('featTitle').textContent = F.title;
  $('featSub').textContent = [`${n} episode${n === 1 ? '' : 's'}`, F.genre].filter(Boolean).join(' · ');
  $('featWho').setAttribute('aria-label', `Play ${F.title} from episode 1`);
  renderMute();
  const list = [card({ act: 'series', img: F.card || F.cover, pill: `${n} episode${n === 1 ? '' : 's'}`, name: F.title, sub: F.genre || '',
    label: `Open the ${F.title} episodes page` })];
  if (F.trailer) list.push(card({ act: 'trailer', img: F.trailer.thumb || F.cover, pill: F.trailer.duration ? fmt(F.trailer.duration) : 'Trailer',
    name: 'Trailer', sub: 'Watch the trailer', label: 'Watch the trailer' }));
  if (comingSoon()) list.push(`<div class="card soon"><span class="th"><span class="tag">${SOON_ICON}<b>COMING SOON</b><span>New series in production</span></span></span>` +
    `<span class="nm">More from Vertical Music</span><span class="sub">Stay tuned</span></div>`);
  $('rail').innerHTML = list.join('');
}

function render() {
  F = featured();
  if (!F) return;
  cards = layout() === 'cards';
  home.dataset.layout = cards ? 'cards' : 'buttons';
  $('homeButtons').hidden = cards;
  $('phome').hidden = !cards;
  setImg($('homeCover'), F.cover);
  setImg($('homeAmb'), F.cover);

  if (cards) renderCards();
  else {
    title($('homeTitle'));
    const n = F.episodes.length;
    $('homeAllLabel').textContent = n === 1 ? 'Watch the Episode' : `Watch All ${n} Episodes`;
    $('homeTrailer').hidden = !F.trailer;
    if ('ResizeObserver' in window) new ResizeObserver(fitHeroBg).observe($('homeFrame'));
    fitHeroBg();
  }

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
  /* cards layout */
  $('featHit').addEventListener('click', all);         // the featured trailer and its title: EP 01, then swipe on
  $('featHit').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); all(); } });
  $('featWho').addEventListener('click', all);
  $('featMute').addEventListener('click', () => {
    cb.onSound && cb.onSound(!S.muted);
    renderMute();
    fv.muted = S.muted;
    if (videoBg && !S.muted) tryPlay(fv, forcedMute);
  });
  $('rail').addEventListener('click', e => {
    const c = e.target.closest('.card[data-act]');
    if (c) (c.dataset.act === 'trailer' ? trailer : list)();
  });
  const step = d => $('rail').scrollBy({ left: d * $('rail').clientWidth * 0.8, behavior: 'smooth' });
  $('railPrev').addEventListener('click', () => step(-1));
  $('railNext').addEventListener('click', () => step(1));
}
