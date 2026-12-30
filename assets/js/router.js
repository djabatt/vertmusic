/* URL + History API navigation, so the phone's back gesture / browser Back works.

   URLs (query strings, so any static host serves them without rewrite rules):
     /                                   home
     ?series=wichita-lineman&ep=3        full-screen player, episode 3
     ?series=wichita-lineman&ep=trailer  full-screen trailer (swipe up = EP 01)
     ?series=wichita-lineman&view=series series page opened from home
     ?series=wichita-lineman&ep=3&view=series   series page over the paused player

   History stack:  [home] -> [series page (episode list)] -> [player]
                   [home] -> [player]  (the trailer, from home)
     - opening the episode list or the player pushes an entry
     - changing episode inside the player replaces the entry (Back goes home, not through every episode)
     - closing things in the UI goes Back, so UI and history never drift apart
   A deep link is rebuilt as [home, <link>] (an episode: [home, list, <link>]) so Back stays on the site.

   Every entry carries { vm: 1, depth }. depth 0 = home entry; back() never goes below it. */

const BASE = location.pathname;

export function parse(search = location.search) {
  const q = new URLSearchParams(search);
  const sid = q.get('series');
  if (!sid) return { screen: 'home' };
  const raw = q.get('ep');
  const ep = raw === 'trailer' ? -1 : raw != null && /^\d+$/.test(raw) && +raw >= 1 ? +raw - 1 : null;
  if (q.get('view') === 'series') return { screen: 'sheet', sid, ep };
  return { screen: 'player', sid, ep: ep ?? 0 };
}

export function toUrl(r) {
  if (r.screen === 'home') return BASE;
  const q = new URLSearchParams({ series: r.sid });
  if (r.ep != null) q.set('ep', r.ep === -1 ? 'trailer' : String(r.ep + 1));
  if (r.screen === 'sheet') q.set('view', 'series');
  return `${BASE}?${q}`;
}

export const depth = () => (history.state && history.state.vm ? history.state.depth : 0);
const entry = (r, d) => ({ vm: 1, depth: d, screen: r.screen, sid: r.sid ?? null, ep: r.ep ?? null });

/* true when the current entry was created by this app (e.g. after a reload). */
export const isAppEntry = () => !!(history.state && history.state.vm);

export function push(r) { history.pushState(entry(r, depth() + 1), '', toUrl(r)); }
export function replace(r) { history.replaceState(entry(r, depth()), '', toUrl(r)); }

/* Back for UI-initiated closes. The UI has already been updated, so the popstate this
   causes is swallowed (then `after` runs). If there is nothing of ours to go back to,
   replace the entry with `parent` instead of leaving the site. steps > 1 goes back several entries
   at once (one popstate), never below the home entry. */
let expected = 0;
const afters = [];
let guard = null;
export function back(parent, after, steps = 1) {
  if (depth() > 0) {
    expected++; afters.push(after || null);
    history.go(-Math.max(1, Math.min(steps, depth())));
    clearTimeout(guard);                               // safety: never stay "expecting" forever
    guard = setTimeout(() => { expected = 0; afters.length = 0; }, 1500);
  } else {
    replace(parent);
    if (after) after();
  }
}

/* fn(route) runs for Back/Forward that the UI did not start itself. */
export function onRoute(fn) {
  addEventListener('popstate', () => {
    if (expected > 0) {
      expected--;
      const a = afters.shift();
      if (a) a();
      return;
    }
    fn(parse());
  });
}
