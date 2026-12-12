import './style.css';
import { diffChars, diffWords, diffLines } from 'diff';

const $ = (id) => document.getElementById(id);
const left = $('left'), right = $('right');
const leftOut = $('leftOut'), rightOut = $('rightOut');
const opts = { mode: $('mode'), ignoreCase: $('ignoreCase'), ignoreWs: $('ignoreWs'), showInvis: $('showInvis') };
const STORE = 'text-diff-state-v1';

// ---------- rendering helpers ----------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Hidden / look-alike characters that are almost always an error in copy or feeds.
// kind: 'nbsp' = looks like a space, 'zw' = zero-width / invisible, 'ctl' = control / direction mark
const SPECIAL = {};
const def = (kind, glyph, name, ...cps) => cps.forEach((cp) => { SPECIAL[String.fromCodePoint(cp)] = [kind, glyph, name]; });
def('nbsp', '⍽', 'No-break space', 0xa0);
def('nbsp', '⍽', 'Narrow no-break space', 0x202f);
def('nbsp', '⍽', 'Unicode space', 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x205f, 0x3000);
def('zw', '␀', 'Zero-width space', 0x200b);
def('zw', '␀', 'Zero-width non-joiner', 0x200c);
def('zw', '␀', 'Zero-width joiner', 0x200d);
def('zw', '␀', 'Byte order mark / zero-width no-break space', 0xfeff);
def('zw', '␀', 'Word joiner', 0x2060);
def('zw', '␀', 'Soft hyphen', 0xad);
def('zw', '␀', 'Invisible operator', 0x2061, 0x2062, 0x2063, 0x2064);
def('zw', '␀', 'Mongolian vowel separator', 0x180e);
def('ctl', '⇄', 'Left-to-right / right-to-left mark', 0x200e, 0x200f, 0x061c);
def('ctl', '⇄', 'Bidi embedding / override', 0x202a, 0x202b, 0x202c, 0x202d, 0x202e);
def('ctl', '⇄', 'Bidi isolate', 0x2066, 0x2067, 0x2068, 0x2069);
def('ctl', '↵', 'Line / paragraph separator', 0x2028, 0x2029);
def('ctl', '␛', 'Control character', 0x0b, 0x0c, 0x85, 0x00, 0x07, 0x08, 0x1b, 0x7f);
const hex = (ch) => 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');

function visual(text, invis) {
  let out = '';
  for (const ch of text) {
    const sp = SPECIAL[ch];
    if (sp) out += `<b class="sp ${sp[0]}" title="${sp[2]} (${hex(ch)})">${sp[1]}</b>`;
    else if (invis && ch === ' ') out += '<b class="sp">·</b>';
    else if (invis && ch === '\t') out += '<b class="sp">→\t</b>';
    else if (invis && ch === '\n') out += '<b class="sp">↵</b>\n';
    else if (invis && ch === '\r') out += '<b class="sp">␍</b>';
    else out += esc(ch);
  }
  return out;
}

// count hidden characters in a string, grouped by name
function hiddenIn(text) {
  const found = new Map();
  for (const ch of text) if (SPECIAL[ch]) { const k = `${SPECIAL[ch][2]} ${hex(ch)}`; found.set(k, (found.get(k) || 0) + 1); }
  return found;
}

function runDiff(a, b) {
  const o = { ignoreCase: opts.ignoreCase.checked };
  const m = opts.mode.value;
  if (m === 'lines') return diffLines(a, b, { ...o, ignoreWhitespace: opts.ignoreWs.checked });
  if (m === 'words') return diffWords(a, b, o);
  return diffChars(a, b, o);
}

let lock = false;
let diffEls = [];
let current = -1;

function render() {
  const a = left.value, b = right.value;
  const invis = opts.showInvis.checked;
  let l = '', r = '', nDel = 0, nAdd = 0, blocks = 0, gid = -1, prevDiff = false;
  const parts = runDiff(a, b).map((p) => ({ ...p }));
  if (opts.ignoreWs.checked && opts.mode.value !== 'lines') {
    // hide pure-whitespace differences
    for (const p of parts) if ((p.added || p.removed) && !p.value.trim()) { p.ws = true; }
  }
  for (const p of parts) {
    const v = visual(p.value, invis);
    const isDiff = (p.added || p.removed) && !p.ws;
    if (isDiff && !prevDiff) gid++;
    prevDiff = isDiff;
    if (p.added && !p.ws) { r += `<mark class="bad" data-d data-g="${gid}">${v}</mark>`; nAdd += p.value.length; blocks++; }
    else if (p.removed && !p.ws) { l += `<mark class="bad" data-d data-g="${gid}">${v}</mark>`; nDel += p.value.length; blocks++; }
    else if (p.added || p.removed) { if (p.added) r += `<mark class="ok">${v}</mark>`; else l += `<mark class="ok">${v}</mark>`; }
    else { l += `<mark class="ok">${v}</mark>`; r += `<mark class="ok">${v}</mark>`; }
  }
  leftOut.innerHTML = l;
  rightOut.innerHTML = r;
  // index differences in reading order (left + right marks paired by position)
  diffEls = [...leftOut.querySelectorAll('[data-d]'), ...rightOut.querySelectorAll('[data-d]')];
  current = -1;
  $('pos').textContent = '';
  $('summary').innerHTML = !a && !b
    ? 'Paste text on both sides to compare.'
    : blocks === 0
      ? '<span class="ok">✔ Identical — no differences found.</span>'
      : `<span class="bad">${blocks} difference${blocks > 1 ? 's' : ''}</span> · ${nDel} char${nDel === 1 ? '' : 's'} not matching on the left · ${nAdd} char${nAdd === 1 ? '' : 's'} not matching on the right`;
  const hl = hiddenIn(a), hr = hiddenIn(b);
  const nHL = [...hl.values()].reduce((x, y) => x + y, 0), nHR = [...hr.values()].reduce((x, y) => x + y, 0);
  if (nHL || nHR) {
    const list = (mp) => [...mp].map(([k, n]) => `${k} ×${n}`).join(', ');
    $('summary').insertAdjacentHTML('beforeend', `<span class="hid" title="${esc(`Left: ${list(hl) || 'none'}\nRight: ${list(hr) || 'none'}`)}">${nHL + nHR} hidden character${nHL + nHR > 1 ? 's' : ''} (left ${nHL}, right ${nHR})</span>`);
  }
  localStorage.setItem(STORE, JSON.stringify({
    a, b, mode: opts.mode.value, ic: opts.ignoreCase.checked, iw: opts.ignoreWs.checked, si: invis,
  }));
}

function lineOf(el) {
  const pane = el.closest('.out');
  const rg = document.createRange();
  rg.setStart(pane, 0); rg.setEndBefore(el);
  return (rg.toString().match(/\n/g) || []).length + 1;
}

function go(dir) {
  const groups = [...new Set(diffEls.map((e) => e.dataset.g))].map(Number).sort((a, b) => a - b);
  if (!groups.length) { $('pos').textContent = 'No differences'; return; }
  current = (current + dir + groups.length) % groups.length;
  const g = groups[current];
  diffEls.forEach((e) => e.classList.remove('cur'));
  const els = diffEls.filter((e) => Number(e.dataset.g) === g);
  els.forEach((e) => e.classList.add('cur'));
  const first = els[0];
  // scroll both panes so this difference is centred
  for (const pane of [leftOut, rightOut]) {
    const target = els.find((e) => e.closest('.out') === pane) || first;
    lock = true;
    pane.scrollTop = target.offsetTop - pane.offsetTop - pane.clientHeight / 2;
    requestAnimationFrame(() => (lock = false));
  }
  const ln = lineOf(first);
  $('pos').textContent = `Difference ${current + 1} of ${groups.length} · line ${ln}`;
  // also jump the input boxes to the same line
  for (const ta of [left, right]) {
    const lines = ta.value.split('\n');
    const idx = lines.slice(0, ln - 1).join('\n').length + (ln > 1 ? 1 : 0);
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 20;
    ta.scrollTop = Math.max(0, (ln - 3) * lh);
  }
}

// ---------- theme ----------
$('theme').onclick = () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('text-diff-theme', next);
};

// ---------- wiring ----------
let t;
const schedule = () => { clearTimeout(t); t = setTimeout(render, 120); };
[left, right].forEach((el) => el.addEventListener('input', schedule));
Object.values(opts).forEach((el) => el.addEventListener('change', render));
$('next').onclick = () => go(1);
$('prev').onclick = () => go(-1);
$('swap').onclick = () => { [left.value, right.value] = [right.value, left.value]; render(); };
$('clear').onclick = () => { left.value = right.value = ''; render(); };

// keep the two result panes scrolling together
const sync = (from, to) => from.addEventListener('scroll', () => {
  if (lock) return; lock = true;
  to.scrollTop = from.scrollTop; to.scrollLeft = from.scrollLeft;
  requestAnimationFrame(() => (lock = false));
});
sync(leftOut, rightOut); sync(rightOut, leftOut);

// restore last session
try {
  const s = JSON.parse(localStorage.getItem(STORE) || 'null');
  if (s) {
    left.value = s.a || ''; right.value = s.b || '';
    opts.mode.value = s.mode || 'chars'; opts.ignoreCase.checked = !!s.ic;
    opts.ignoreWs.checked = !!s.iw; opts.showInvis.checked = s.si !== false;
  }
} catch { /* ignore */ }
render();
