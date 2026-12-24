/* Viewer progress in this browser only: { [seriesSlug]: [watchedEpisodeIndex, ...] }.
   Same key as the prototype, so progress from the demo carries over. */
const KEY = 'vm-watched-v2';

let watched = {};
try { watched = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { watched = {}; }

const save = () => { try { localStorage.setItem(KEY, JSON.stringify(watched)); } catch (e) { /* private mode / quota */ } };

export const isWatched = (slug, i) => (watched[slug] || []).includes(i);

export function markWatched(slug, i) {
  const w = watched[slug] || (watched[slug] = []);
  if (!w.includes(i)) { w.push(i); save(); }
}

/* One-off flags (e.g. "swipe hint already learned"). */
export function getFlag(key) { try { return localStorage.getItem(key) === '1'; } catch (e) { return false; } }
export function setFlag(key) { try { localStorage.setItem(key, '1'); } catch (e) { /* private mode */ } }

/* What the series page's main button does: first unwatched episode, restarted from 0. */
const ep = n => `EP ${String(n).padStart(2, '0')}`;
export function nextUp(s) {
  const w = watched[s.slug] || [];
  if (!w.length) return { ep: 0, label: `Play ${ep(1)}` };
  for (let i = 0; i < s.episodes.length; i++) if (!w.includes(i)) return { ep: i, label: `Continue ${ep(i + 1)}` };
  return { ep: 0, label: `Watch again from ${ep(1)}` };
}
