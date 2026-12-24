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

/* What the series page's main button does: first unwatched episode, restarted from 0. */
export function nextUp(s) {
  const w = watched[s.slug] || [];
  if (!w.length) return { ep: 0, label: 'Play Episode 1' };
  for (let i = 0; i < s.episodes.length; i++) if (!w.includes(i)) return { ep: i, label: `Continue Episode ${i + 1}` };
  return { ep: 0, label: 'Watch again from Episode 1' };
}
