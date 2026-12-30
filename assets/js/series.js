/* Series main page: cover, logo, meta, Play/Continue, episode list (9:16 thumbnail, number, title,
   description; ✓ watched, now playing). */
import { S } from './state.js';
import { getSeries } from './data.js';
import { isWatched, nextUp } from './progress.js';
import { $, esc, fmt, I, logoHTML, setImg, epLabel } from './ui.js';

const sheet = $('sheet'), panel = $('panel');
let cb = {};
let opener = null;

export const isOn = () => sheet.classList.contains('on');

/* nowEp: index playing in the player underneath, or -1. */
export function open(sid, from, nowEp = -1) {
  const s = getSeries(sid);
  if (!s) return;
  S.sheetSid = sid;
  S.sheetFrom = from;
  opener = document.activeElement;

  $('shCoverBox').style.setProperty('--accent', s.accent || '');
  setImg($('shCover'), s.cover);
  $('shLogo').innerHTML = logoHTML(s);
  $('shName').textContent = s.title;
  $('shName').classList.add('sr');                      // the logo (or typographic title) on the cover already shows it
  $('shCredit').textContent = s.credit || '';
  $('shCredit').hidden = !s.credit;

  const n = s.episodes.length;
  const meta = [`${n} episode${n === 1 ? '' : 's'}`];
  if (s.genre) meta.push(s.genre);
  if (s.totalDuration) meta.push(n > 1 ? `${fmt(s.totalDuration / n)} avg` : fmt(s.totalDuration));
  if (s.totalDuration && n > 1) meta.push(`${Math.round(s.totalDuration / 60)} min total`);
  $('shMeta').innerHTML = meta.map(m => `<span>${esc(m)}</span>`).join('');
  $('shDesc').innerHTML = s.description.map(p => `<p>${esc(p)}</p>`).join('');

  const nu = nextUp(s);
  $('shPlay').innerHTML = I.playDark + esc(nu.label);
  $('shPlay').dataset.ep = nu.ep;

  $('shList').innerHTML = s.episodes.map((e, i) => {
    const now = i === nowEp, done = isWatched(s.slug, i);
    const status = now ? 'Now playing' : done ? 'Watched' : '';
    return `<button class="ep${now ? ' now' : ''}${done && !now ? ' done' : ''}" data-ep="${i}"${now ? ' aria-current="true"' : ''}>` +
      `<span class="t">${e.thumb ? `<img src="${esc(e.thumb)}" alt="" loading="lazy" decoding="async">` : ''}</span>` +
      `<span class="tx"><small>${epLabel(i + 1)}${e.duration ? ` · ${fmt(e.duration)}` : ''}</small><b>${esc(e.title)}</b><span>${now ? 'Now playing' : esc(e.description)}</span></span>` +
      `<span class="st">${now ? '<span class="eq"><i></i><i></i><i></i></span>' : done ? I.check : ''}` +
      `${status ? `<span class="sr">${status}</span>` : ''}</span></button>`;
  }).join('');

  sheet.classList.add('on');
  sheet.setAttribute('aria-hidden', 'false');
  panel.scrollTop = 0;
  $('shClose').focus({ preventScroll: true });
}

export function close() {
  sheet.classList.remove('on');
  sheet.setAttribute('aria-hidden', 'true');
  if (opener && opener.isConnected && opener.offsetParent !== null) opener.focus({ preventScroll: true });
  opener = null;
}

export function init(callbacks) {
  cb = callbacks;
  $('shClose').addEventListener('click', () => cb.onClose());
  sheet.addEventListener('click', e => { if (e.target === sheet) cb.onClose(); });
  $('shPlay').addEventListener('click', () => cb.onPlay(+$('shPlay').dataset.ep));
  $('shList').addEventListener('click', e => {
    const b = e.target.closest('.ep');
    if (b) cb.onPlay(+b.dataset.ep);
  });
}
