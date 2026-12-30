/* Boot + navigation controller: loads series.json, wires the screens, keeps UI and history in step. */
import { S } from './state.js';
import { load, getSeries } from './data.js';
import * as R from './router.js';
import * as home from './home.js';
import * as player from './player.js';
import * as sheet from './series.js';

/* Lock page scrolling (and iOS bounce / pull-to-refresh) while the player or series page is up. */
const syncScroll = () => { document.documentElement.classList.toggle('locked', player.isOn() || sheet.isOn()); };

/* Make a parsed route safe: unknown series -> home, bad episode number -> 0. */
function validate(r) {
  if (r.screen === 'home') return r;
  const s = getSeries(r.sid);
  if (!s) return { screen: 'home' };
  if (r.ep === -1 && !s.trailer) r = { ...r, ep: 0 };
  if (r.ep != null && (r.ep < -1 || r.ep >= s.episodes.length)) r = { ...r, ep: 0 };
  return r;
}

/* ---------------- UI transitions (no history changes) ---------------- */
function uiHome() {
  if (sheet.isOn()) sheet.close();
  if (player.isOn()) player.close();
  syncScroll();
  home.setPlaying(true);
}

function uiPlayer(sid, ep, { autoplay = true } = {}) {
  if (sheet.isOn()) sheet.close();
  home.setPlaying(false, { release: true });
  if (player.isOn() && S.sid === sid) { if (S.ep !== ep) player.show(ep, { autoplay }); }
  else player.open(sid, ep, { autoplay });
  syncScroll();
}

/* nowEp: the episode to highlight as "now playing" (default: the paused player's, when opened over it) */
function uiSheet(sid, from, nowEp = from === 'player' && S.sid === sid ? S.ep : -1) {
  if (from === 'home') home.setPlaying(false); else player.pause();
  sheet.open(sid, from, nowEp);
  syncScroll();
}

/* Apply a route coming from the URL (first load, Back/Forward). */
function apply(r) {
  r = validate(r);
  if (r.screen === 'home') return uiHome();
  if (r.screen === 'player') return uiPlayer(r.sid, r.ep);   // same series+episode = back from the series page: stays paused
  /* series page */
  if (r.ep != null) {
    if (!player.isOn() || S.sid !== r.sid) { home.setPlaying(false, { release: true }); player.open(r.sid, r.ep, { autoplay: false }); }
    else if (S.ep !== r.ep) player.show(r.ep, { autoplay: false });
    uiSheet(r.sid, 'player');
  } else {                               // the episode list; Back from the player lands here
    const was = player.isOn() && S.sid === r.sid ? S.ep : -1;
    if (player.isOn()) player.close();
    uiSheet(r.sid, 'home', was);         // highlights the episode that was playing
  }
}

/* ---------------- user actions (UI first, inside the tap, then history) ---------------- */
const playerRoute = () => ({ screen: 'player', sid: S.sid, ep: S.ep });

/* A tap on a home button is a user gesture, so playback may start with sound. */
const soundOn = () => { if (S.muted) { S.muted = false; player.setMuted(false); } };

const nav = {
  playTrailer(sid) {                      // "Watch Trailer": full screen with sound; swipe up = EP 01
    soundOn();
    uiPlayer(sid, -1);
    R.push({ screen: 'player', sid, ep: -1 });
  },
  openSeriesFromHome(sid) {              // "Watch Wichita Lineman": the episode list
    uiSheet(sid, 'home');
    R.push({ screen: 'sheet', sid });
  },
  toList() {                             // series logo in the player, Esc: back to the episode list
    const sid = S.sid, was = S.ep;
    player.close();
    uiSheet(sid, 'home', was);           // its X / Back then goes home; highlights the episode
    const r = { screen: 'sheet', sid };
    if (R.depth() >= 2) R.back(r);       // [home, list, player] -> [home, list]
    else R.replace(r);                   // [home, player] (trailer, or no list below) -> [home, list]
  },
  closeSheet() {                          // X, backdrop, Esc
    const from = S.sheetFrom;
    sheet.close();
    syncScroll();
    if (from === 'home') { home.setPlaying(true); R.back({ screen: 'home' }); }
    else R.back(playerRoute());           // player stays paused where it was
  },
  playFromSheet(ep) {
    const sid = S.sheetSid, from = S.sheetFrom;
    soundOn();                            // the tap is a user gesture: start with sound (the session setting)
    uiPlayer(sid, ep);                    // starts playback inside the tap (iOS sound)
    const r = { screen: 'player', sid, ep };
    if (from === 'home') R.push(r);       // [home, list] -> [home, list, player]: Back returns to the list
    else R.back(r, () => R.replace(r));   // [home, player, sheet] -> [home, player(ep)]
  },
  episodeChanged() { R.replace(playerRoute()); },
  home() {                                // the trailer ended (after EP 10, or opened from home)
    uiHome();
    R.back({ screen: 'home' }, null, R.depth());   // all the way down to the home entry
  }
};

/* ---------------- boot ---------------- */
async function boot() {
  try { await load(); }
  catch (e) {
    console.error(e);
    document.body.innerHTML = '<div class="fatal"><b>Something went wrong loading the series.</b>Please refresh the page.</div>';
    return;
  }

  home.init({
    onOpenSeries: nav.openSeriesFromHome,
    onPlayTrailer: nav.playTrailer
  });
  player.init({
    onEpisode: nav.episodeChanged,
    onHome: nav.home,
    onLogo: nav.toList,
    onForcedMute: () => { S.muted = true; }
  });
  sheet.init({ onClose: nav.closeSheet, onPlay: nav.playFromSheet });
  R.onRoute(apply);

  /* First load. A deep link becomes [home, link] so Back lands on home, not off the site.
     After a reload the entries already exist (history.state is ours), so keep them. */
  const r = validate(R.parse());
  if (!R.isAppEntry()) {
    R.replace({ screen: 'home' });
    if (r.screen === 'player' && r.ep >= 0) R.push({ screen: 'sheet', sid: r.sid });   // Back from an episode = the list
    if (r.screen !== 'home') R.push(r);
  } else if (r.screen === 'home') {
    R.replace({ screen: 'home' });       // tidy an invalid URL
  }
  apply(r);
  if (player.isOn()) player.soundHint();   // deep link straight into the player: starts muted

  document.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (sheet.isOn()) { if (e.key === 'Escape') nav.closeSheet(); return; }
    if (!player.isOn()) return;
    if (e.key === ' ' || e.key === 'k') { e.preventDefault(); player.toggle(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); player.step(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); player.step(-1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); player.seekBy(-5); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); player.seekBy(5); }
    else if (e.key === 'Escape') nav.toList();
  });

  (function frame() {
    if (!document.hidden && player.isOn()) player.tick();
    requestAnimationFrame(frame);
  })();
}

boot();
