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
  check: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#27E6F9" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  vmBars: (size = 34) => `<svg width="${size}" height="${size}" viewBox="0 0 26 26" aria-hidden="true"><g fill="url(#vmg)"><rect x="2" y="10" width="2.6" height="6" rx="1.3"/><rect x="7" y="7" width="2.6" height="12" rx="1.3"/><rect x="11.7" y="2" width="2.6" height="22" rx="1.3"/><rect x="16.4" y="7" width="2.6" height="12" rx="1.3"/><rect x="21.4" y="10" width="2.6" height="6" rx="1.3"/></g></svg>`
};

/* Series logo: the image from series.md "logo:", or a text lockup (artist small, title big)
   until the client's logo files arrive. Size comes from the surrounding .logo context in CSS. */
export function logoHTML(s) {
  if (s.logo) return `<img src="${esc(s.logo)}" alt="${esc(s.title)}">`;
  return `<span class="lockup"${s.accent ? ` style="--accent:${esc(s.accent)}"` : ''}>` +
    (s.artist ? `<small>${esc(s.artist)}</small>` : '') + `<b>${esc(s.title)}</b></span>`;
}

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
