/* TikTok-style vertical pager gestures for the player.
   - drag: the track follows the finger; rubber band at the first/last episode
   - release: change episode if moved > 18% of the height or flicked faster than 0.45 px/ms, else snap back
   - tap (< 12 px, < 500 ms): toggle play
   - mouse wheel (throttled 700 ms)
   Keyboard is handled in main.js. */

const DRAG_START = 8;       // px before a press counts as a drag
const TAP_MOVE = 12;        // px
const TAP_TIME = 500;       // ms
const COMMIT = 0.18;        // fraction of stage height
const FLICK = 0.45;         // px/ms
const RUBBER = 0.28;
const WHEEL_LOCK = 700;     // ms

/* opts: { hit, stage, isBusy(), canGo(dir), move(dy), commit(dir), cancel(), tap(), dragStart(), wheel(dir) }
   dir: +1 = next episode (content moves up), -1 = previous */
export function attachPager(opts) {
  const { hit, stage } = opts;
  let d = null;
  let wheelLock = 0;

  hit.addEventListener('pointerdown', e => {
    if (opts.isBusy() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    d = { y: e.clientY, x: e.clientX, t: performance.now(), dy: 0, maxMove: 0, moved: false, id: e.pointerId };
    try { hit.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
  });

  hit.addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.id) return;
    let dy = e.clientY - d.y;
    d.maxMove = Math.max(d.maxMove, Math.hypot(e.clientX - d.x, dy));
    if (!d.moved && Math.abs(dy) < DRAG_START) return;
    if (!d.moved) { d.moved = true; hit.style.cursor = 'grabbing'; opts.dragStart(); }
    if ((dy > 0 && !opts.canGo(-1)) || (dy < 0 && !opts.canGo(1))) dy *= RUBBER;
    d.dy = dy;
    opts.move(dy);
  });

  function end(e) {
    if (!d || e.pointerId !== d.id) return;
    const g = d; d = null;
    hit.style.cursor = '';
    const dt = Math.max(1, performance.now() - g.t);
    if (!g.moved) {
      if (e.type === 'pointerup' && g.maxMove < TAP_MOVE && dt < TAP_TIME) opts.tap();
      return;
    }
    const H = stage.clientHeight, v = g.dy / dt;
    if ((g.dy < -H * COMMIT || v < -FLICK) && opts.canGo(1)) opts.commit(1);
    else if ((g.dy > H * COMMIT || v > FLICK) && opts.canGo(-1)) opts.commit(-1);
    else opts.cancel();
  }
  hit.addEventListener('pointerup', end);
  hit.addEventListener('pointercancel', end);

  stage.addEventListener('wheel', e => {
    e.preventDefault();
    const now = performance.now();
    if (now < wheelLock || Math.abs(e.deltaY) < 30) return;
    wheelLock = now + WHEEL_LOCK;
    opts.wheel(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });
}
