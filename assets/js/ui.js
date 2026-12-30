/* Small shared helpers: DOM lookup, escaping, formatting, icons, series logo markup. */

export const $ = id => document.getElementById(id);

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* 97 -> "1:37" */
export const fmt = d => d == null ? '' : `${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, '0')}`;

/* Set or clear an <img> src without leaving a broken-image icon. */
export function setImg(img, src) {
  if (src) img.src = src; else img.removeAttribute('src');
}

export const I = {
  play: '<svg class="ico" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
  playDark: '<svg class="ico" viewBox="0 0 24 24" fill="#04121F" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
  pause: '<svg class="ico" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>',
  muted: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="#fff"/><path d="M17 9l5 6M22 9l-5 6"/></svg>',
  sound: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="#fff"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>',
  check: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#27E6F9" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
};

/* Series logo: the image from series.md "logo:", or a typographic title until a real logo arrives:
   label ("One song. Ten episodes."), the title in a light weight, the songwriter. The order and
   case come from the surrounding context in CSS (home: TITLE first, in capitals).
   Size comes from the surrounding .logo context in CSS. */
export function logoHTML(s) {
  if (s.logo) return `<picture>${s.logoWebp ? `<source srcset="${esc(s.logoWebp)}" type="image/webp">` : ''}` +
    `<img src="${esc(s.logo)}" alt="${esc(s.title)}" decoding="async"></picture>`;
  return `<span class="lockup">` + (s.label ? `<small>${esc(s.label)}</small>` : '') +
    `<b>${esc(s.title)}</b>` + (s.artist ? `<em>${esc(s.artist)}</em>` : '') + `</span>`;
}

export const epLabel = n => `EP ${String(n).padStart(2, '0')}`;

/* play() that never throws. If unmuted playback is refused (no user gesture yet),
   fall back to muted and report it so the session sound state stays truthful. */
export function tryPlay(v, onForcedMute) {
  const p = v.play();
  if (p && p.catch) p.catch(err => {
    if (err && err.name === 'AbortError') return;        // src changed mid-load: harmless
    if (!v.muted) { v.muted = true; onForcedMute && onForcedMute(); v.play().catch(() => {}); }
  });
}

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
