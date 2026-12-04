// Liquid tab bar (like iOS 26): press and drag across the tabs and the glass pill comes
// with you like a lens. It stretches with your speed, bends the labels under it, and when
// you let go it springs onto the nearest tab and opens it.
import { lensFor } from './lens.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function initTabDrag({ bar, pill, vertical, enabled, onPick, onCancel }) {
  let d = null;
  let swallowUntil = 0;
  const tabs = () => [...bar.querySelectorAll('a[data-tab]')];

  bar.addEventListener('pointerdown', (e) => {
    const tab = e.target.closest('a[data-tab]');
    if (!tab || e.button > 0 || !enabled()) return;
    d = { id: e.pointerId, x: e.clientX, y: e.clientY, v: vertical(), moved: false, w: tab.offsetWidth, h: tab.offsetHeight, last: 0, t: 0, vel: 0 };
  });

  function start() {
    d.moved = true;
    bar.classList.add('dragging');
    pill.style.opacity = 1;
    pill.style.width = `${d.w}px`;
    pill.style.height = `${d.h}px`;
    const r = parseFloat(getComputedStyle(pill).borderTopLeftRadius) || d.h / 2;
    lensFor(d.w, d.h, r, { k: 0.5, round: 4 }).then((id) => d && pill.style.setProperty('--lens', `url(#${id})`));
  }

  function move(e) {
    const br = bar.getBoundingClientRect();
    const list = tabs();
    const first = list[0], last = list.at(-1);
    const size = d.v ? d.h : d.w;
    const pos = d.v ? e.clientY - br.top : e.clientX - br.left;
    const min = d.v ? first.offsetTop : first.offsetLeft;
    const max = (d.v ? last.offsetTop + last.offsetHeight : last.offsetLeft + last.offsetWidth) - size;
    // a little rubber band past the first and last tab
    let at = pos - size / 2;
    if (at < min) at = min - Math.sqrt(min - at) * 3;
    if (at > max) at = max + Math.sqrt(at - max) * 3;
    if (d.v) {
      pill.style.top = `${at}px`;
      pill.style.left = `${first.offsetLeft}px`;
    } else pill.style.left = `${at}px`;
    // the faster you move, the more the glass stretches (and thins across)
    const now = performance.now();
    if (d.t) d.vel = d.vel * 0.65 + ((pos - d.last) / Math.max(8, now - d.t)) * 0.35;
    d.last = pos;
    d.t = now;
    const s = clamp(Math.abs(d.vel) * 0.22, 0, 0.32);
    pill.style.setProperty('--sx', (d.v ? 1 - s * 0.35 : 1 + s).toFixed(3));
    pill.style.setProperty('--sy', (d.v ? 1 + s : 1 - s * 0.35).toFixed(3));
    // light up the tab under the glass
    const c = at + size / 2;
    let best = null, bd = Infinity;
    for (const t of list) {
      const m = d.v ? t.offsetTop + t.offsetHeight / 2 : t.offsetLeft + t.offsetWidth / 2;
      if (Math.abs(m - c) < bd) (bd = Math.abs(m - c)), (best = t);
    }
    list.forEach((t) => t.classList.toggle('peek', t === best));
    d.best = best;
  }

  addEventListener(
    'pointermove',
    (e) => {
      if (!d || e.pointerId !== d.id) return;
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 7) return;
        start();
      }
      move(e);
    },
    { passive: true },
  );

  const end = (e, cancel) => {
    if (!d || e.pointerId !== d.id) return;
    const was = d;
    d = null;
    if (!was.moved) return;
    swallowUntil = performance.now() + 400; // the release must not also click the tab it started on
    bar.classList.remove('dragging');
    tabs().forEach((t) => t.classList.remove('peek'));
    pill.style.setProperty('--sx', 1);
    pill.style.setProperty('--sy', 1);
    if (!cancel && was.best) onPick(was.best);
    else onCancel();
  };
  addEventListener('pointerup', (e) => end(e, false));
  addEventListener('pointercancel', (e) => end(e, true));
  bar.addEventListener(
    'click',
    (e) => {
      if (performance.now() < swallowUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
}
