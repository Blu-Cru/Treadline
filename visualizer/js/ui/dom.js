// Tiny DOM helpers (no framework, no build step).
import { icon } from './icons.js';

/** h('div.cls#id', {attrs/props/on*}, ...children) */
export function h(spec, props, ...kids) {
  const m = spec.match(/^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i);
  const el = document.createElement((m && m[1]) || 'div');
  if (m && m[2]) {
    for (const part of m[2].match(/[.#][\w-]+/g)) {
      if (part[0] === '.') el.classList.add(part.slice(1)); else el.id = part.slice(1);
    }
  }
  if (props) {
    for (const k of Object.keys(props)) {
      const v = props[k];
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k in el && k !== 'list' && k !== 'form') { try { el[k] = v; } catch (e) { el.setAttribute(k, v); } }
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, kids);
  return el;
}
function append(el, kids) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) append(el, k);
    else el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
export const $ = (sel, root) => (root || document).querySelector(sel);
export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

export function download(filename, text, mime) {
  const blob = new Blob([text], { type: mime || 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename, style: { display: 'none' } });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 500);
}

export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch (e) { /* fall back */ }
  const ta = h('textarea', { value: text, style: { position: 'fixed', left: '-9999px', top: '0' } });
  document.body.appendChild(ta);
  ta.select();
  let okay = false;
  try { okay = document.execCommand('copy'); } catch (e) { okay = false; }
  ta.remove();
  return okay;
}

/** Ask the user for files; resolves with [{name, text}] (or dataURL when asDataUrl). */
export function pickFiles(accept, asDataUrl) {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept, style: { display: 'none' } });
    inp.addEventListener('change', async () => {
      const out = [];
      for (const f of inp.files) out.push({ name: f.name, text: await readFile(f, asDataUrl) });
      inp.remove();
      resolve(out);
    });
    document.body.appendChild(inp);
    inp.click();
  });
}
export function readFile(file, asDataUrl) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    if (asDataUrl) r.readAsDataURL(file); else r.readAsText(file);
  });
}

let toastTimer = null;
export function toast(msg, kind) {
  let el = $('#toast');
  if (!el) { el = h('div#toast', { role: 'status' }); document.body.appendChild(el); }
  el.textContent = msg;
  el.className = 'show ' + (kind || '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, kind === 'error' ? 5000 : 2600);
}

// ---------------------------------------------------------------------------------------------
// Buttons with icons, tooltips, menus, segmented controls
// ---------------------------------------------------------------------------------------------
/**
 * Icon-only button. `label` is both the accessible name and the tooltip.
 * opts: { cls: '.danger.on', disabled, pressed (toggle state), key (data-k), tipSide }
 */
export function iconBtn(name, label, onclick, opts) {
  opts = opts || {};
  return h('button.icon-btn' + (opts.cls || ''), {
    type: 'button', 'aria-label': label, dataset: { tip: opts.tip || label, ...(opts.tipSide ? { tipSide: opts.tipSide } : {}), ...(opts.key ? { k: opts.key } : {}) },
    'aria-pressed': opts.pressed === undefined ? undefined : String(!!opts.pressed), disabled: opts.disabled, onclick,
  }, icon(name, opts.size));
}
/** Button with an icon and a text label. */
export function labelBtn(name, label, onclick, opts) {
  opts = opts || {};
  return h('button' + (opts.cls || ''), { type: 'button', disabled: opts.disabled, onclick, dataset: opts.tip ? { tip: opts.tip } : undefined, 'aria-label': opts.aria },
    name ? icon(name, opts.size) : null, h('span.lbl', null, label));
}

// One tooltip element for the whole page, shown for anything with data-tip.
let tipEl = null, tipTimer = null, tipFor = null, tipMuted = null; // tipMuted: just clicked, stay quiet until the pointer leaves it
function hideTip() { clearTimeout(tipTimer); tipFor = null; if (tipEl) tipEl.classList.remove('show'); }
function showTip(target) {
  if (!tipEl) { tipEl = h('div#tip', { role: 'tooltip' }); document.body.appendChild(tipEl); }
  tipEl.textContent = target.dataset.tip;
  tipEl.classList.add('show');
  const r = target.getBoundingClientRect(), t = tipEl.getBoundingClientRect();
  let x, y;
  if (target.dataset.tipSide === 'right') { x = r.right + 8; y = r.top + r.height / 2 - t.height / 2; }
  else {
    x = r.left + r.width / 2 - t.width / 2;
    y = r.bottom + 8;
    if (y + t.height > window.innerHeight - 4) y = r.top - t.height - 8;
  }
  tipEl.style.left = Math.round(Math.max(6, Math.min(window.innerWidth - t.width - 6, x))) + 'px';
  tipEl.style.top = Math.round(Math.max(6, y)) + 'px';
}
function tipTarget(e) { return e.target && e.target.closest ? e.target.closest('[data-tip]') : null; }
document.addEventListener('pointerover', (e) => {
  const t = tipTarget(e);
  if (t !== tipMuted) tipMuted = null;
  if (t === tipFor) return;
  hideTip();
  if (!t || t === tipMuted || e.pointerType === 'touch') return;
  tipFor = t;
  tipTimer = setTimeout(() => { if (tipFor === t && t.isConnected) showTip(t); }, 350);
});
document.addEventListener('pointerdown', (e) => { hideTip(); tipMuted = tipTarget(e); }, true);
document.addEventListener('focusin', (e) => {
  const t = tipTarget(e);
  if (t && t.matches(':focus-visible')) { hideTip(); tipFor = t; showTip(t); }
});
document.addEventListener('focusout', hideTip);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); }, true);

/**
 * Dropdown menu under `anchor`. items: [{ label, icon, hint, desc, checked, danger, disabled, onclick } | 'sep'].
 * Arrow keys move, Enter picks, Escape or a click outside closes. Returns { close }.
 */
let openMenu = null;
export function menu(anchor, items, opts) {
  opts = opts || {};
  if (openMenu) { const same = openMenu.anchor === anchor; openMenu.close(); if (same) return null; }
  const close = () => {
    box.remove();
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', close);
    anchor.setAttribute('aria-expanded', 'false');
    if (openMenu && openMenu.close === close) openMenu = null;
  };
  const pick = (it) => { close(); anchor.focus({ preventScroll: true }); it.onclick(); };
  const box = h('div.menu' + (opts.wide ? '.wide' : ''), { role: 'menu', 'aria-label': opts.label || anchor.getAttribute('aria-label') || anchor.textContent },
    items.map((it) => it === 'sep' ? h('div.menu-sep', { role: 'separator' })
      : h('button.menu-item' + (it.danger ? '.danger' : ''), { type: 'button', role: it.checked === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': it.checked === undefined ? undefined : String(!!it.checked), disabled: it.disabled, onclick: () => pick(it) },
        it.checked !== undefined ? h('span.menu-check', null, it.checked ? icon('check', 16) : null) : (it.icon ? icon(it.icon) : null),
        h('span.menu-text', null, h('span.menu-label', null, it.label), it.desc ? h('span.menu-desc', null, it.desc) : null),
        it.hint ? h('kbd', null, it.hint) : null)));
  const onDown = (e) => { if (!box.contains(e.target) && !anchor.contains(e.target)) close(); };
  const onKey = (e) => {
    const btns = [...box.querySelectorAll('button:not(:disabled)')];
    const i = btns.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); anchor.focus({ preventScroll: true }); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); btns[(i + 1) % btns.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); btns[(i - 1 + btns.length) % btns.length].focus(); }
    else if (e.key === 'Tab') close();
    else e.stopPropagation(); // single-key shortcuts stay off while a menu is open; Enter and Space still press the item
  };
  document.body.appendChild(box);
  const r = anchor.getBoundingClientRect(), b = box.getBoundingClientRect();
  let x = opts.side === 'right' ? r.right + 8 : (opts.align === 'end' ? r.right - b.width : r.left);
  let y = opts.side === 'right' ? r.top : r.bottom + 6;
  if (y + b.height > window.innerHeight - 8) y = Math.max(8, opts.side === 'right' ? window.innerHeight - b.height - 8 : r.top - b.height - 6);
  const left = Math.round(Math.max(8, Math.min(window.innerWidth - b.width - 8, x))), top = Math.round(y);
  box.style.left = left + 'px';
  box.style.top = top + 'px';
  // It grows out of the button that opened it, so it is clear where it came from.
  const ox = opts.side === 'right' ? 0 : Math.max(0, Math.min(b.width, r.left + r.width / 2 - left));
  const oy = opts.side === 'right' ? Math.max(0, Math.min(b.height, r.top + r.height / 2 - top)) : (top < r.top ? b.height : 0);
  box.style.transformOrigin = ox + 'px ' + oy + 'px';
  if (!reducedMotion()) box.animate([{ opacity: 0, transform: 'scale(0.9)' }, { opacity: 1, transform: 'none' }], { duration: 150, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  anchor.setAttribute('aria-haspopup', 'menu'); anchor.setAttribute('aria-expanded', 'true');
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', close);
  const first = box.querySelector('button[aria-checked="true"]') || box.querySelector('button:not(:disabled)');
  if (first) first.focus({ preventScroll: true });
  openMenu = { anchor, close };
  return openMenu;
}

export const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

// The option each segmented control had last time it was drawn, so a new choice can glide over.
const segChosen = new Map();
/**
 * Segmented control: a row of options, one chosen. options: [[value, label, hint?]].
 * The chosen option sits on a pill; when the choice changes it glides over, the edge in front first.
 */
export function segmented(k, value, options, onValue, label) {
  const i = options.findIndex((o) => o[0] === value), n = options.length;
  const was = segChosen.has(k) ? segChosen.get(k) : i;
  segChosen.set(k, i);
  const pill = h('span.seg-pill', { 'aria-hidden': 'true' });
  pill.style.setProperty('--n', String(n));
  pill.style.setProperty('--i', String(was >= 0 ? was : i));
  pill.hidden = i < 0;
  if (was >= 0 && i >= 0 && was !== i && !reducedMotion()) {
    pill.style.setProperty('--lag-l', i > was ? '70ms' : '0ms'); // moving right, the right edge leads
    pill.style.setProperty('--lag-r', i < was ? '70ms' : '0ms');
    requestAnimationFrame(() => { void pill.offsetWidth; pill.style.setProperty('--i', String(i)); });
  } else pill.style.setProperty('--i', String(i));
  return h('div.seg-ctl.glides', { role: 'radiogroup', 'aria-label': label || k }, pill,
    options.map((o) => h('button' + (o[0] === value ? '.on' : ''), {
      type: 'button', role: 'radio', 'aria-checked': String(o[0] === value), dataset: { k: k + '.' + o[0], ...(o[2] ? { tip: o[2] } : {}) },
      onclick: () => { if (o[0] !== value) onValue(o[0]); },
    }, o[1])));
}

/**
 * An icon button for something that cannot be undone: it has to be held. It fills while held and
 * acts when full; let go early and it drains back. A plain click says to hold it.
 * opts: { cls, disabled, ms (how long to hold, default 900) }
 */
export function holdBtn(name, label, onConfirm, opts) {
  opts = opts || {};
  const ms = opts.ms || 900;
  const b = h('button.icon-btn.hold' + (opts.cls || ''), { type: 'button', 'aria-label': label + '. Hold to confirm.', dataset: { tip: 'Hold to ' + label.charAt(0).toLowerCase() + label.slice(1) }, disabled: opts.disabled }, icon(name));
  let p = 0, held = false, last = 0, raf = 0, done = false, pressedAt = 0;
  const set = (v) => { p = v; b.style.setProperty('--hold', v.toFixed(3)); };
  const frame = (now) => {
    const dt = Math.min(64, now - last); last = now;
    if (held) set(Math.min(1, p + dt / ms));
    else set(Math.max(0, p - dt / (ms / 3))); // drains three times faster than it fills
    if (held && p >= 1 && !done) { done = true; held = false; b.classList.remove('holding'); set(0); onConfirm(); return; }
    raf = p > 0 || held ? requestAnimationFrame(frame) : 0;
  };
  const start = () => {
    if (b.disabled || held) return;
    held = true; done = false; pressedAt = performance.now(); b.classList.add('holding');
    if (reducedMotion()) { held = false; b.classList.remove('holding'); onConfirm(); return; }
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
  };
  const stop = () => {
    if (!held) return;
    held = false; b.classList.remove('holding');
    if (performance.now() - pressedAt < 250) toast('Hold the button to ' + label.charAt(0).toLowerCase() + label.slice(1) + '.');
  };
  b.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (err) { /* fine */ } start(); });
  b.addEventListener('pointerup', stop);
  b.addEventListener('pointercancel', stop);
  b.addEventListener('lostpointercapture', stop);
  b.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); start(); } });
  b.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); stop(); } });
  b.addEventListener('blur', stop);
  return b;
}

/** Modal dialog. Returns { close, body }. */
export function modal(title, content, opts) {
  opts = opts || {};
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey, true); if (opts.onClose) opts.onClose(); };
  const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.menu')) { e.stopPropagation(); close(); } };
  const body = h('div.modal-body', null, content);
  const box = h('div.modal' + (opts.wide ? '.wide' : ''), { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div.modal-head', null, h('h2', null, title), iconBtn('close', 'Close (Esc)', close)),
    body);
  const back = h('div.modal-back', { onpointerdown: (e) => { if (e.target === back) close(); } }, box);
  document.body.appendChild(back);
  document.addEventListener('keydown', onKey, true);
  const first = box.querySelector('textarea, input, select, button.primary');
  if (first) setTimeout(() => first.focus(), 0);
  return { close, body, box };
}

/** Yes / no question. Resolves true when the user confirms. */
export function confirmDialog(title, message, yesLabel, danger) {
  return new Promise((resolve) => {
    let answer = false;
    const cancel = h('button', { type: 'button', onclick: () => dlg.close() }, 'Cancel');
    const dlg = modal(title, h('div', null, h('p', null, message),
      h('div.row.end', null, cancel,
        h('button.primary' + (danger ? '.danger-fill' : ''), { type: 'button', onclick: () => { answer = true; dlg.close(); } }, yesLabel || 'OK'))),
      { onClose: () => resolve(answer) });
    if (danger) setTimeout(() => cancel.focus(), 0); // Enter must not delete by accident
  });
}

/**
 * Colours and font stacks for the canvases. The values live in css/style.css (the tokens from
 * DESIGN.md); reading them here keeps the canvases and the chrome on one palette.
 */
let themeCache = null;
export function theme() {
  if (themeCache) return themeCache;
  const cs = getComputedStyle(document.documentElement);
  const v = (name) => cs.getPropertyValue(name).trim();
  themeCache = {
    bg: v('--navy-900'), panel: v('--navy-800'), tile: v('--field-tile'), seam: v('--field-seam'), ink: v('--ink'),
    chalk: v('--fg'), chalk2: v('--muted'), paint: v('--gold'), red: v('--red'),
    goalBlue: v('--goal-blue'), goalRed: v('--goal-red'), purple: v('--artifact-purple'), green: v('--artifact-green'),
    left: v('--series-left'), right: v('--series-right'), log: v('--log'), live: v('--live'),
    mono: v('--font-mono'), text: v('--font-text'),
  };
  return themeCache;
}

export const fmtNum = (v, d) => {
  if (!isFinite(v)) return '–';
  const k = Math.pow(10, d === undefined ? 2 : d);
  const r = Math.round(v * k) / k;
  return String(r === 0 ? 0 : r);
};
