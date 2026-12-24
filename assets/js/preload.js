/* Preload the next episode so auto-next and swipes start without a long black gap.

   The prototype used a <video style="display:none">. Browsers skip or deprioritise loading for
   elements that are not rendered, so this element stays rendered (1 px, transparent, positioned
   just off-screen; see .preload in style.css).

   Chrome / Android share the media cache between <video> elements in a page, so the player's
   own <video> picks up the buffered data when it switches to that URL. iOS Safari treats
   preload="auto" as a hint and may still fetch only the start of the file: test on a real
   iPhone. The player keeps a single <video> on purpose (it keeps iOS sound permission), so
   this preloader never plays. */

const nv = document.createElement('video');
nv.className = 'preload';
nv.muted = true;
nv.playsInline = true;
nv.setAttribute('playsinline', '');
nv.preload = 'auto';
nv.setAttribute('aria-hidden', 'true');
nv.tabIndex = -1;
document.body.appendChild(nv);

let current = '';

export function preloadVideo(url) {
  if (!url || url === current) return;
  current = url;
  nv.src = url;
  nv.load();
}

const imgCache = new Map();
export function preloadImage(url) {
  if (!url || imgCache.has(url)) return;
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  imgCache.set(url, img);
  if (imgCache.size > 40) imgCache.delete(imgCache.keys().next().value);
}
