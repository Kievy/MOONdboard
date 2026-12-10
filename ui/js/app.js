// MOONdboard — canvas infinito de moodboard.
import { ICONS } from './icons.js';
import * as api from './api.js';

/* ==========================================================================
   Constantes (tamanhos padrão seguem a regra de 8)
   ========================================================================== */
const INK = ['ink', '#8E8E93', '#FF3B30', '#FF9500', '#FFCC00', '#34C759', '#007AFF', '#5856D6', '#AF52DE', '#FF2D55'];
const NOTE_COLORS = ['#FFE58A', '#FFC38A', '#FFB3C7', '#D9C6FF', '#A9D3FF', '#B8EBC0', '#E5E5EA'];
const FILL_COLORS = ['#1D1D1F', '#E5E5EA', '#FF3B30', '#FF9500', '#FFCC00', '#34C759', '#007AFF', '#5856D6', '#AF52DE', '#FF2D55'];
const SWATCH_SEQ = ['#F4CE3C', '#FF9F45', '#0B0B3B', '#1F8A4C', '#E9E9E9', '#E4572E', '#5B8DEF', '#C86BFA'];
const PALETTES = { ink: INK, note: NOTE_COLORS, fill: FILL_COLORS };
const PEN_WIDTHS = [2, 4, 8, 16];
const FONTS = { sans: 'var(--font)', serif: 'var(--font-serif)', mono: 'var(--font-mono)' };
const FONT_PRESETS = [['sans', 'Padrão'], ['serif', 'Serifada'], ['mono', 'Monoespaçada']];
const FONT_NAME = Object.fromEntries(FONT_PRESETS);
const SHAPES = ['rect', 'ellipse', 'triangle'];
const CLIP_MARK = 'moondboard/items:';
const HISTORY_LIMIT = 100;
const MIN_SIZE = 16;
const CARD_BASE = { link: 96, audio: 96, file: 88 };

/* ==========================================================================
   Utilidades
   ========================================================================== */
const $ = (s, r = document) => r.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round = (v, p = 100) => Math.round(v * p) / p;
const uid = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 16) : Math.random().toString(36).slice(2, 14));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const colorCss = (c) => (c === 'ink' || !c ? 'var(--ink)' : c);
const isTyping = (t) => !!t && (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
/** `font` é um estilo (sans/serif/mono) ou o nome de uma fonte instalada. */
const fontCss = (font) => FONTS[font] || (font ? `'${String(font).replace(/['\\]/g, '')}', var(--font)` : FONTS.sans);
const fontName = (font) => FONT_NAME[font] || font || FONT_NAME.sans;
const fileStem = (p) => p.split(/[\\/]/).pop().replace(/\.moond$/i, '');

export function icon(name, { filled = false, size = 24 } = {}) {
  const d = ICONS[name];
  if (!d) return '';
  return `<svg class="ri" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${filled && d.f ? d.f : d.o}</svg>`;
}
function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    el.innerHTML = icon(el.dataset.icon, { filled: 'filled' in el.dataset, size: +(el.dataset.size || 24) });
  });
}

/* ==========================================================================
   DOM
   ========================================================================== */
const canvas = $('#canvas');
const world = $('#world');
const selLayer = $('#selection-layer');
const marqueeEl = $('#marquee');
const draftPath = $('#draft path');
const ctxBar = $('#context-bar');
const toolTray = $('#tool-tray');
const menuEl = $('#menu');
const popoverEl = $('#popover');
const modalEl = $('#modal');
const toastEl = $('#toast');
const dropOverlay = $('#drop-overlay');
const emptyEl = $('#empty-state');
const emptyRecent = $('#empty-recent');
const titleInput = $('#board-title');
const dirtyDot = $('#dirty-dot');
const zoomLabel = $('#zoom-label');
const backPill = $('#back-pill');

/* ==========================================================================
   Estado
   ========================================================================== */
function emptyBoard() {
  return { app: 'MOONdboard', version: 1, title: 'Sem título', viewport: { x: 0, y: 0, zoom: 1 }, items: [] };
}

const S = {
  board: emptyBoard(),
  filePath: null,
  assetsDir: '',
  sep: '\\',
  dirty: false,
  tool: 'select',
  selection: new Set(),
  editingId: null,
  pen: { color: 'ink', width: 4, marker: false },
  noteColor: NOTE_COLORS[0],
  shapeKind: 'rect',
  shapeColor: '#E5E5EA',
  arrowColor: 'ink',
  swatchIdx: 0,
  lastPointer: null,
  spaceDown: false,
  modalOpen: false,
  recents: [],
};

let canvasRect = canvas.getBoundingClientRect();
const vp = () => S.board.viewport;
const items = () => S.board.items;
const byId = (id) => S.board.items.find((i) => i.id === id);
const selectedItems = () => S.board.items.filter((i) => S.selection.has(i.id));
const assetUrl = (name) => api.fileSrc(S.assetsDir + S.sep + name);

function setAssets(dir) {
  S.assetsDir = dir || '';
  S.sep = S.assetsDir.includes('\\') ? '\\' : '/';
}

/* ==========================================================================
   Histórico (desfazer / refazer) — snapshots dos itens
   ========================================================================== */
let baseline = '[]';
const past = [];
const future = [];
const snap = () => JSON.stringify(S.board.items);

function resetHistory() {
  baseline = snap();
  past.length = 0;
  future.length = 0;
  updateUndoButtons();
}
function commit() {
  const now = snap();
  if (now === baseline) return;
  past.push(baseline);
  if (past.length > HISTORY_LIMIT) past.shift();
  future.length = 0;
  baseline = now;
  markDirty();
  updateUndoButtons();
}
function restore(json) {
  S.board.items = JSON.parse(json);
  for (const id of [...S.selection]) if (!byId(id)) S.selection.delete(id);
  render();
  buildContextBar();
  markDirty();
  updateUndoButtons();
}
function undo() {
  stopEditing();
  if (!past.length) return;
  future.push(baseline);
  baseline = past.pop();
  restore(baseline);
}
function redo() {
  stopEditing();
  if (!future.length) return;
  past.push(baseline);
  baseline = future.pop();
  restore(baseline);
}
function updateUndoButtons() {
  $('[data-cmd="undo"]').disabled = !past.length;
  $('[data-cmd="redo"]').disabled = !future.length;
}

/* ==========================================================================
   Sujo / autosave / título da janela
   ========================================================================== */
let autosaveTimer = 0;
function markDirty() {
  S.dirty = true;
  updateTitle();
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    if (!S.dirty) return;
    api.invoke('autosave', { payload: JSON.stringify({ board: S.board, filePath: S.filePath }) }).catch(() => {});
  }, 1500);
}
function markClean() {
  S.dirty = false;
  clearTimeout(autosaveTimer);
  api.invoke('clear_autosave').catch(() => {});
  updateTitle();
}
function updateTitle() {
  dirtyDot.hidden = !S.dirty;
  const t = `${S.board.title || 'Sem título'}${S.dirty ? ' •' : ''} — MOONdboard`;
  document.title = t;
  api.currentWindow()?.setTitle(t).catch(() => {});
}

/* ==========================================================================
   Viewport (pan / zoom)
   ========================================================================== */
function toWorld(cx, cy) {
  const v = vp();
  return { x: (cx - canvasRect.left - v.x) / v.zoom, y: (cy - canvasRect.top - v.y) / v.zoom };
}
function toScreen(x, y) {
  const v = vp();
  return { x: x * v.zoom + v.x, y: y * v.zoom + v.y };
}
function viewCenter() {
  return toWorld(canvasRect.left + canvasRect.width / 2, canvasRect.top + canvasRect.height / 2);
}
const ZOOM_MIN = 0.05;
const ZOOM_MAX = 8;

/** Garante um viewport válido (zoom positivo e números finitos). */
function sanitizeViewport(v) {
  v.zoom = Number.isFinite(v.zoom) && v.zoom > 0 ? clamp(v.zoom, ZOOM_MIN, ZOOM_MAX) : 1;
  if (!Number.isFinite(v.x)) v.x = canvasRect.width / 2;
  if (!Number.isFinite(v.y)) v.y = canvasRect.height / 2;
}

function applyViewport() {
  const v = vp();
  sanitizeViewport(v);
  world.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.zoom})`;
  // Espaçamento dos pontos do fundo entre 16 e 64px em qualquer zoom.
  let g = 24 * v.zoom;
  for (let i = 0; g < 16 && i < 16; i++) g *= 2;
  for (let i = 0; g > 64 && i < 16; i++) g /= 2;
  canvas.style.backgroundSize = `${g}px ${g}px`;
  canvas.style.backgroundPosition = `${v.x}px ${v.y}px`;
  zoomLabel.textContent = `${Math.round(v.zoom * 100)}%`;
  renderSelection();
  scheduleLostCheck();
}

/** Volta para o ponto inicial do quadro: eixo (0,0) no centro, zoom 100%. */
function goToOrigin() {
  animateTo({ zoom: 1, x: canvasRect.width / 2, y: canvasRect.height / 2 });
}

/** Mostra "Voltar ao conteúdo" quando nenhum item está visível na tela. */
let lostTimer = 0;
function scheduleLostCheck() {
  clearTimeout(lostTimer);
  lostTimer = setTimeout(updateLostPill, 120);
}
function updateLostPill() {
  const list = items();
  let lost = list.length > 0;
  if (lost) {
    const a = toWorld(canvasRect.left, canvasRect.top);
    const b = toWorld(canvasRect.right, canvasRect.bottom);
    lost = !list.some((it) => {
      const r = itemBounds(it);
      return r.x < b.x && r.x + r.w > a.x && r.y < b.y && r.y + r.h > a.y;
    });
  }
  backPill.hidden = !lost;
}
function zoomAt(factor, sx, sy) {
  const v = vp();
  const nz = clamp(v.zoom * factor, ZOOM_MIN, ZOOM_MAX);
  const k = nz / v.zoom;
  v.x = sx - (sx - v.x) * k;
  v.y = sy - (sy - v.y) * k;
  v.zoom = nz;
  applyViewport();
}
let animRaf = 0;
function animateTo(target) {
  const v = vp();
  const from = { ...v };
  const t0 = performance.now();
  cancelAnimationFrame(animRaf);
  const step = (now) => {
    // O timestamp do rAF pode ser um pouco anterior a t0: sem o clamp, k < 0
    // faz a curva "voltar" e, perto de 5%, o zoom ficava negativo (travava).
    const k = clamp((now - t0) / 240, 0, 1);
    const e = 1 - Math.pow(1 - k, 3);
    v.x = from.x + (target.x - from.x) * e;
    v.y = from.y + (target.y - from.y) * e;
    v.zoom = from.zoom + (target.zoom - from.zoom) * e;
    applyViewport();
    if (k < 1) animRaf = requestAnimationFrame(step);
  };
  animRaf = requestAnimationFrame(step);
}
function zoomTo(z) {
  const v = vp();
  const cx = canvasRect.width / 2;
  const cy = canvasRect.height / 2;
  const k = z / v.zoom;
  animateTo({ zoom: z, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k });
}
function zoomStep(dir) {
  const steps = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8];
  const z = vp().zoom;
  const next = dir > 0 ? steps.find((s) => s > z + 1e-3) ?? 8 : [...steps].reverse().find((s) => s < z - 1e-3) ?? 0.05;
  zoomTo(next);
}
function itemBounds(it) {
  const pad = it.type === 'draw' ? it.width / 2 : it.type === 'arrow' ? Math.max(it.width * 2, 8) : 0;
  return { x: it.x - pad, y: it.y - pad, w: it.w + pad * 2, h: it.h + pad * 2 };
}
function boundsOf(list) {
  if (!list.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const it of list) {
    const b = itemBounds(it);
    x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y);
    x2 = Math.max(x2, b.x + b.w); y2 = Math.max(y2, b.y + b.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
function fitToContent(instant = false) {
  const W = canvasRect.width;
  const H = canvasRect.height;
  const b = boundsOf(items());
  let target;
  if (!b) target = { x: W / 2, y: H / 2, zoom: 1 };
  else {
    const pad = 96;
    const z = clamp(Math.min((W - pad * 2) / Math.max(b.w, 1), (H - pad * 2) / Math.max(b.h, 1)), 0.05, 2);
    target = { zoom: z, x: W / 2 - (b.x + b.w / 2) * z, y: H / 2 - (b.y + b.h / 2) * z };
  }
  if (instant) { Object.assign(vp(), target); applyViewport(); } else animateTo(target);
}

/* ==========================================================================
   Renderização
   ========================================================================== */
const els = new Map();

function render() {
  const live = new Set();
  S.board.items.forEach((it, i) => {
    live.add(it.id);
    let el = els.get(it.id);
    if (!el || el.dataset.type !== it.type) {
      el?.remove();
      el = createEl(it);
      els.set(it.id, el);
      world.appendChild(el);
    }
    updateEl(el, it, i);
  });
  for (const [id, el] of els) if (!live.has(id)) { el.remove(); els.delete(id); dropGif(id); }
  emptyEl.hidden = S.board.items.length > 0;
  renderSelection();
}

function cardHtml(iconName, action) {
  const ic = action
    ? `<button class="card-icon" data-item-action="${action}">${icon(iconName, { filled: true })}</button>`
    : `<div class="card-icon">${icon(iconName)}</div>`;
  return `<div class="card">${ic}<div class="card-meta"><div class="card-title"></div><div class="card-sub"></div></div></div>`;
}

function createEl(it) {
  const el = document.createElement('div');
  el.className = `item item-${it.type}`;
  el.dataset.id = it.id;
  el.dataset.type = it.type;
  switch (it.type) {
    case 'image':
      el.innerHTML = isGif(it)
        ? `<img alt="" draggable="false"><canvas></canvas><span class="badge">${icon('pause', { size: 16, filled: true })}</span>`
        : '<img alt="" draggable="false">';
      break;
    case 'video': {
      el.innerHTML = `<video muted loop playsinline autoplay preload="auto"></video><span class="badge">${icon('video', { size: 16, filled: true })}</span>`;
      const v = el.querySelector('video');
      v.muted = true;
      v.addEventListener('play', () => el.classList.remove('paused'));
      v.addEventListener('pause', () => el.classList.add('paused'));
      break;
    }
    case 'audio': {
      el.innerHTML = `<div class="card"><button class="card-icon" data-item-action="toggle-media">${icon('play', { filled: true })}</button><div class="card-meta"><div class="card-title"></div><div class="progress"><div></div></div></div><audio preload="metadata"></audio></div>`;
      const a = el.querySelector('audio');
      const btn = el.querySelector('.card-icon');
      const bar = el.querySelector('.progress > div');
      a.addEventListener('play', () => (btn.innerHTML = icon('pause', { filled: true })));
      a.addEventListener('pause', () => (btn.innerHTML = icon('play', { filled: true })));
      a.addEventListener('timeupdate', () => (bar.style.width = `${a.duration ? (a.currentTime / a.duration) * 100 : 0}%`));
      break;
    }
    case 'file':
      el.innerHTML = cardHtml('document-text');
      break;
    case 'link':
      el.innerHTML = cardHtml('link');
      break;
    case 'text':
      el.innerHTML = '<div class="body" data-placeholder="Digite algo"></div>';
      break;
    case 'note':
      el.innerHTML = '<div class="paper"><div class="body" data-placeholder="Escreva uma ideia…"></div></div>';
      break;
    case 'shape':
      el.innerHTML = '<div class="shape"></div>';
      break;
    case 'draw':
      el.innerHTML = '<svg><path class="hit"></path><path class="ink"></path></svg>';
      break;
    case 'arrow':
      el.innerHTML = '<svg><line class="hit"></line><line class="ink"></line><path class="head"></path></svg>';
      break;
    case 'swatch':
      el.innerHTML = '<div class="swatch"><div class="chip"></div><div class="hex"></div></div>';
      break;
  }
  return el;
}

function placeEl(el, it) {
  el.style.transform = `translate(${it.x}px, ${it.y}px)`;
  if (it.type === 'text') {
    el.style.width = it.wrap ? `${it.w}px` : 'max-content';
    el.style.height = '';
  } else {
    el.style.width = `${it.w}px`;
    el.style.height = `${it.h}px`;
  }
}

function setSrc(media, url) {
  if (media.dataset.src !== url) {
    media.dataset.src = url;
    media.src = url;
  }
}

function updateEl(el, it, index) {
  placeEl(el, it);
  if (index != null) el.style.zIndex = String(index + 1);
  el.classList.toggle('locked', !!it.locked);
  const editing = S.editingId === it.id;

  switch (it.type) {
    case 'image': {
      const url = assetUrl(it.asset);
      setSrc(el.firstChild, url);
      if (isGif(it) && 'ImageDecoder' in window) {
        let player = gifPlayers.get(it.id);
        if (!player) { player = new GifPlayer(el); gifPlayers.set(it.id, player); }
        if (player.url !== url) player.load(url);
      }
      break;
    }
    case 'video':
      setSrc(el.querySelector('video'), assetUrl(it.asset));
      break;
    case 'audio':
      setSrc(el.querySelector('audio'), assetUrl(it.asset));
      el.querySelector('.card-title').textContent = it.name || 'Áudio';
      scaleCard(el, it);
      break;
    case 'file': {
      const ext = (it.name || '').split('.').pop().toUpperCase();
      el.querySelector('.card-title').textContent = it.name || 'Arquivo';
      el.querySelector('.card-sub').textContent = `${ext} · duplo clique para abrir`;
      scaleCard(el, it);
      break;
    }
    case 'link':
      el.querySelector('.card-title').textContent = it.title || it.url;
      el.querySelector('.card-sub').textContent = it.url;
      scaleCard(el, it);
      break;
    case 'text': {
      const b = el.firstChild;
      if (!editing && b.textContent !== it.text) b.textContent = it.text;
      b.style.fontSize = `${it.size}px`;
      b.style.lineHeight = '1.25';
      b.style.fontFamily = fontCss(it.font);
      b.style.fontWeight = it.bold ? '700' : '400';
      b.style.textAlign = it.align || 'left';
      b.style.setProperty('--c', colorCss(it.color));
      fitText(el, it);
      break;
    }
    case 'note': {
      const paper = el.firstChild;
      const b = paper.firstChild;
      const s = Math.min(it.w, it.h) / 192;
      paper.style.setProperty('--c', it.color);
      paper.style.padding = `${16 * s}px`;
      paper.style.borderRadius = `${8 * s}px`;
      b.style.fontSize = `${16 * s}px`;
      b.style.lineHeight = `${24 * s}px`;
      if (!editing && b.textContent !== it.text) b.textContent = it.text;
      break;
    }
    case 'shape': {
      const sh = el.firstChild;
      sh.className = `shape ${it.kind || 'rect'}`;
      sh.style.setProperty('--c', colorCss(it.color));
      break;
    }
    case 'draw':
      updateDraw(el, it);
      break;
    case 'arrow':
      updateArrow(el, it);
      break;
    case 'swatch': {
      const s = it.w / 128;
      const sw = el.firstChild;
      sw.style.borderRadius = `${16 * s}px`;
      sw.querySelector('.chip').style.setProperty('--c', it.color);
      const hex = sw.querySelector('.hex');
      hex.textContent = it.color;
      hex.style.height = `${40 * s}px`;
      hex.style.lineHeight = `${40 * s}px`;
      hex.style.fontSize = `${13 * s}px`;
      hex.style.padding = `0 ${16 * s}px`;
      break;
    }
  }
}

/** A caixa do texto acompanha o conteúdo: altura sempre; largura no modo automático. */
function fitText(el, it) {
  if (!el.isConnected) return;
  const r = el.getBoundingClientRect();
  const z = vp().zoom;
  const w = r.width / z;
  const h = r.height / z;
  if (!it.wrap && w && Math.abs(w - it.w) > 0.25) it.w = round(w, 10);
  if (h && Math.abs(h - it.h) > 0.25) it.h = round(h, 10);
}

/** Cartões (link/áudio/arquivo) têm layout fixo em 8pt e são escalados. */
function scaleCard(el, it) {
  const base = CARD_BASE[it.type];
  const s = it.h / base;
  const card = el.firstChild;
  card.style.width = `${it.w / s}px`;
  card.style.height = `${base}px`;
  card.style.transformOrigin = '0 0';
  card.style.transform = `scale(${s})`;
}

function smoothPath(pts) {
  const f = (n) => round(n, 100);
  if (pts.length < 3) {
    const a = pts[0];
    const b = pts[1] || [a[0] + 0.01, a[1]];
    return `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`;
  }
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2;
    const my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += `Q${f(pts[i][0])} ${f(pts[i][1])} ${f(mx)} ${f(my)}`;
  }
  const l = pts[pts.length - 1];
  return `${d}L${f(l[0])} ${f(l[1])}`;
}

function updateDraw(el, it) {
  const key = `${it.w}|${it.h}|${it.color}|${it.width}|${it.opacity}|${it.pts.length}`;
  if (el._key === key) return;
  el._key = key;
  const svg = el.firstChild;
  svg.setAttribute('width', Math.max(1, it.w));
  svg.setAttribute('height', Math.max(1, it.h));
  const d = smoothPath(it.pts.map(([nx, ny]) => [nx * it.w, ny * it.h]));
  const [hit, ink] = svg.children;
  hit.setAttribute('d', d);
  hit.setAttribute('stroke-width', it.width + 12);
  ink.setAttribute('d', d);
  ink.setAttribute('stroke-width', it.width);
  ink.style.stroke = colorCss(it.color);
  ink.style.opacity = it.opacity ?? 1;
}

function updateArrow(el, it) {
  const svg = el.firstChild;
  svg.setAttribute('width', Math.max(1, it.w));
  svg.setAttribute('height', Math.max(1, it.h));
  const [[ax, ay], [bx, by]] = it.pts;
  const [hit, line, head] = svg.children;
  const ang = Math.atan2(by - ay, bx - ax);
  const len = Math.hypot(bx - ax, by - ay);
  const hasHead = it.head !== 'none';
  const hl = Math.min(Math.max(12, it.width * 4), len * 0.6);
  const hw = hl * 0.7;
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const ex = hasHead ? bx - cos * hl * 0.8 : bx;
  const ey = hasHead ? by - sin * hl * 0.8 : by;
  for (const [node, x2, y2] of [[hit, bx, by], [line, ex, ey]]) {
    node.setAttribute('x1', ax); node.setAttribute('y1', ay);
    node.setAttribute('x2', x2); node.setAttribute('y2', y2);
  }
  hit.setAttribute('stroke-width', it.width + 16);
  line.setAttribute('stroke-width', it.width);
  line.style.stroke = colorCss(it.color);
  if (hasHead) {
    const lx = bx - cos * hl, ly = by - sin * hl;
    head.setAttribute('d', `M${bx} ${by}L${lx + sin * hw / 2} ${ly - cos * hw / 2}L${lx - sin * hw / 2} ${ly + cos * hw / 2}Z`);
    head.style.fill = colorCss(it.color);
    head.style.stroke = colorCss(it.color);
    head.setAttribute('stroke-width', Math.max(1, it.width / 2));
    head.setAttribute('stroke-linejoin', 'round');
  } else head.removeAttribute('d');
}

/* ==========================================================================
   GIFs pausáveis — decodifica frame a frame (WebCodecs ImageDecoder) num
   canvas. Se o decoder falhar, o <img> nativo continua animando.
   ========================================================================== */
const gifPlayers = new Map();
const isGif = (it) => it.type === 'image' && /\.gif$/i.test(it.asset || '');

class GifPlayer {
  constructor(el) {
    this.el = el;
    this.canvas = el.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.url = null;
    this.dec = null;
    this.ready = false;
    this.paused = false;
    this.frame = 0;
    this.count = 0;
    this.delay = 100;
    this.timer = 0;
    this.gen = 0;
  }
  async load(url) {
    this.url = url;
    const gen = ++this.gen;
    clearTimeout(this.timer);
    try {
      const data = await (await fetch(url)).arrayBuffer();
      const dec = new ImageDecoder({ data, type: 'image/gif' });
      await dec.tracks.ready;
      await dec.completed;
      if (gen !== this.gen) { dec.close(); return; }
      this.dec?.close();
      this.dec = dec;
      this.count = dec.tracks.selectedTrack.frameCount;
      this.frame = 0;
      await this.draw();
      this.ready = true;
      this.el.classList.add('decoded');
      this.schedule();
    } catch {
      this.ready = false;
      this.el.classList.remove('decoded');
    }
  }
  async draw() {
    const { image } = await this.dec.decode({ frameIndex: this.frame });
    if (this.canvas.width !== image.displayWidth || this.canvas.height !== image.displayHeight) {
      this.canvas.width = image.displayWidth;
      this.canvas.height = image.displayHeight;
    }
    this.ctx.drawImage(image, 0, 0);
    const ms = (image.duration ?? 0) / 1000;
    this.delay = ms <= 10 ? 100 : ms; // mesmo clamp que os navegadores usam
    image.close();
  }
  schedule() {
    clearTimeout(this.timer);
    if (this.paused || this.count <= 1 || !this.dec) return;
    const gen = this.gen;
    this.timer = setTimeout(async () => {
      if (this.paused || gen !== this.gen || !this.dec) return;
      this.frame = (this.frame + 1) % this.count;
      try { await this.draw(); } catch { return; }
      this.schedule();
    }, this.delay);
  }
  play() {
    this.paused = false;
    this.el.classList.remove('paused');
    this.schedule();
  }
  pause() {
    this.paused = true;
    clearTimeout(this.timer);
    this.el.classList.add('paused');
  }
  destroy() {
    this.gen++;
    clearTimeout(this.timer);
    this.dec?.close();
    this.dec = null;
  }
}

function dropGif(id) {
  gifPlayers.get(id)?.destroy();
  gifPlayers.delete(id);
}

const mediaOf = (it) => els.get(it.id)?.querySelector('video, audio') || null;

function isPlayable(it) {
  return it.type === 'video' || it.type === 'audio' || (isGif(it) && !!gifPlayers.get(it.id)?.ready);
}
function isPlaying(it) {
  if (isGif(it)) { const p = gifPlayers.get(it.id); return !!p && !p.paused; }
  const m = mediaOf(it);
  return !!m && !m.paused;
}
function togglePlay(it) {
  if (isGif(it)) {
    const p = gifPlayers.get(it.id);
    if (!p?.ready) return;
    p.paused ? p.play() : p.pause();
  } else {
    const m = mediaOf(it);
    if (!m) return;
    m.paused ? m.play().catch(() => {}) : m.pause();
  }
  setTimeout(buildContextBar, 50);
}

/* ==========================================================================
   Seleção + barra de contexto
   ========================================================================== */
function setSelection(ids) {
  S.selection = new Set(ids);
  renderSelection();
  buildContextBar();
}

function selectionBounds() {
  const sel = selectedItems();
  const b = boundsOf(sel);
  if (!b) return null;
  const s = toScreen(b.x, b.y);
  const z = vp().zoom;
  return { x: s.x, y: s.y, w: b.w * z, h: b.h * z };
}

function renderSelection() {
  const sel = selectedItems();
  const z = vp().zoom;
  const single = sel.length === 1 ? sel[0] : null;
  let html = '';
  for (const it of sel) {
    if (it.type === 'arrow' && single && !it.locked) continue;
    const b = itemBounds(it);
    const s = toScreen(b.x, b.y);
    html += `<div class="sel-box${it.locked ? ' locked' : ''}" style="left:${s.x}px;top:${s.y}px;width:${b.w * z}px;height:${b.h * z}px"></div>`;
  }
  if (single && !single.locked && S.editingId !== single.id) {
    if (single.type === 'arrow') {
      single.pts.forEach(([px, py], i) => {
        const s = toScreen(single.x + px, single.y + py);
        html += `<div class="handle" data-handle="p${i}" style="left:${s.x}px;top:${s.y}px"></div>`;
      });
    } else {
      const b = itemBounds(single);
      const a = toScreen(b.x, b.y);
      const c = toScreen(b.x + b.w, b.y + b.h);
      const hs = [['nw', a.x, a.y], ['ne', c.x, a.y], ['sw', a.x, c.y], ['se', c.x, c.y]];
      if (single.type === 'text') hs.push(['w', a.x, (a.y + c.y) / 2], ['e', c.x, (a.y + c.y) / 2]);
      for (const [h, x, y] of hs) {
        html += `<div class="handle" data-handle="${h}" style="left:${x}px;top:${y}px"></div>`;
      }
    }
  }
  if (sel.length > 1) {
    const b = selectionBounds();
    const x1 = b.x - 4, y1 = b.y - 4, x2 = b.x + b.w + 4, y2 = b.y + b.h + 4;
    html += `<div class="sel-box group" style="left:${x1}px;top:${y1}px;width:${x2 - x1}px;height:${y2 - y1}px"></div>`;
    if (!sel.some((i) => i.locked)) {
      for (const [h, x, y] of [['nw', x1, y1], ['ne', x2, y1], ['sw', x1, y2], ['se', x2, y2]]) {
        html += `<div class="handle" data-handle="${h}" style="left:${x}px;top:${y}px"></div>`;
      }
    }
  }
  selLayer.innerHTML = html;
  positionContextBar();
}

function positionContextBar() {
  if (ctxBar.hidden) return;
  const b = selectionBounds();
  if (!b) return;
  const w = ctxBar.offsetWidth;
  const h = ctxBar.offsetHeight;
  const left = clamp(b.x + b.w / 2 - w / 2, 80, window.innerWidth - w - 16);
  let top = b.y - h - 16;
  if (top < 80) top = b.y + b.h + 16;
  top = clamp(top, 80, window.innerHeight - h - 80);
  ctxBar.style.left = `${left}px`;
  ctxBar.style.top = `${top}px`;
}

const btn = (act, ic, title, cls = '', extra = '') =>
  `<button class="icon-btn ${cls}" data-act="${act}" title="${title}" ${extra}>${icon(ic)}</button>`;
const sep = '<span class="divider"></span>';
const colorBtn = (palette, current, title = 'Cor') =>
  `<button class="icon-btn" data-act="color" data-palette="${palette}" title="${title}"><span class="color-dot" style="--c:${colorCss(current)}"></span></button>`;

function buildContextBar() {
  const sel = selectedItems();
  if (!sel.length || S.tool !== 'select') { ctxBar.hidden = true; hidePopover(); return; }
  const first = sel[0];
  const same = sel.every((i) => i.type === first.type) ? first.type : null;
  const single = sel.length === 1 ? first : null;
  let h = '';

  if (same === 'text') {
    const mixed = sel.some((i) => (i.font || 'sans') !== (first.font || 'sans'));
    h += `<button class="text-btn font-btn" data-act="font" title="Fonte" style="font-family:${esc(fontCss(mixed ? 'sans' : first.font))}">${esc(mixed ? 'Várias' : fontName(first.font))}</button>`;
    h += btn('size-down', 'minus', 'Menor');
    h += `<span class="value">${Math.round(first.size)}</span>`;
    h += btn('size-up', 'plus', 'Maior');
    h += btn('bold', 'text-bold', 'Negrito', first.bold ? 'on' : '');
    h += btn('align', first.align === 'center' ? 'textalign-center' : 'textalign-left', 'Alinhamento');
    h += colorBtn('ink', first.color) + sep;
  } else if (same === 'note') {
    h += colorBtn('note', first.color) + sep;
  } else if (same === 'shape') {
    for (const k of SHAPES) {
      h += `<button class="icon-btn ${first.kind === k ? 'on' : ''}" data-act="kind" data-v="${k}" title="${k}"><span class="kind-prev ${k}"></span></button>`;
    }
    h += colorBtn('fill', first.color) + sep;
  } else if (same === 'draw' || same === 'arrow') {
    h += colorBtn('ink', first.color);
    h += `<button class="icon-btn" data-act="width" title="Espessura"><span class="dotw" style="width:${Math.min(first.width + 2, 16)}px;height:${Math.min(first.width + 2, 16)}px"></span></button>`;
    if (same === 'arrow') h += btn('head', 'arrow-right', first.head === 'none' ? 'Mostrar ponta' : 'Remover ponta', first.head === 'none' ? '' : 'on');
    h += sep;
  }

  if (single) {
    const media = mediaOf(single);
    if (isPlayable(single)) {
      const playing = isPlaying(single);
      h += btn('toggle-media', playing ? 'pause' : 'play', playing ? 'Pausar' : 'Reproduzir');
    }
    if (single.type === 'video' || single.type === 'audio') {
      h += btn('mute', media && !media.muted ? 'volume-high' : 'volume-cross', 'Som');
    }
    if (single.type === 'link') h += btn('open-link', 'export', 'Abrir no navegador') + btn('edit-link', 'pen', 'Editar link');
    if (['image', 'video', 'audio', 'file'].includes(single.type)) h += btn('open-file', 'maximize', 'Abrir no app padrão');
    if (single.type === 'swatch') {
      h += `<input type="color" data-act="swatch-color" value="${esc(single.color)}" title="Escolher cor">`;
      h += `<input class="hex-input" data-act="swatch-hex" value="${esc(single.color)}" spellcheck="false" maxlength="7">`;
      h += btn('copy-hex', 'copy', 'Copiar HEX');
    }
    if (h && !h.endsWith(sep)) h += sep;
  }

  if (sel.length > 1) h += btn('align-menu', 'align-left', 'Alinhar e distribuir') + sep;
  if (single && single.asset) h += btn('save-media', 'import', 'Salvar mídia…') + sep;

  const allLocked = sel.every((i) => i.locked);
  h += btn('front', 'square-top-up', 'Trazer para frente (Ctrl ])');
  h += btn('back', 'square-bottom-down', 'Enviar para trás (Ctrl [)');
  h += btn('dup', 'copy', 'Duplicar (Ctrl D)');
  h += btn('lock', allLocked ? 'lock' : 'unlock', allLocked ? 'Desbloquear' : 'Bloquear', allLocked ? 'on' : '');
  h += btn('delete', 'trash4','Excluir (Del)', 'danger');

  ctxBar.innerHTML = h;
  ctxBar.hidden = false;
  positionContextBar();
}

function setProp(prop, value) {
  for (const it of selectedItems()) {
    it[prop] = typeof value === 'function' ? value(it) : value;
  }
  render();
  commit();
  buildContextBar();
}

function onContextAction(b) {
  const act = b.dataset.act;
  const sel = selectedItems();
  const first = sel[0];
  if (!first) return;
  const media = els.get(first.id)?.querySelector('video, audio');
  switch (act) {
    case 'front': bringToFront(); break;
    case 'back': sendToBack(); break;
    case 'dup': duplicateSelection(); break;
    case 'lock': toggleLock(); break;
    case 'delete': deleteSelection(); break;
    case 'color': {
      if (!popoverEl.hidden && popoverEl._anchor === b) { hidePopover(); break; }
      openColorPopover(b, PALETTES[b.dataset.palette], first.color, (c) => setProp('color', c));
      break;
    }
    case 'font':
      if (!popoverEl.hidden && popoverEl._anchor === b) { hidePopover(); break; }
      openFontPopover(b, first.font || 'sans');
      break;
    case 'size-up':
    case 'size-down': {
      const f = act === 'size-up' ? 1.2 : 1 / 1.2;
      for (const it of sel) {
        const ns = clamp(Math.round(it.size * f), 6, 800);
        it.w = round(it.w * (ns / it.size));
        it.size = ns;
      }
      render(); commit(); buildContextBar();
      break;
    }
    case 'bold': setProp('bold', !first.bold); break;
    case 'align': setProp('align', first.align === 'center' ? 'left' : 'center'); break;
    case 'kind': setProp('kind', b.dataset.v); S.shapeKind = b.dataset.v; break;
    case 'width': setProp('width', (it) => PEN_WIDTHS[(PEN_WIDTHS.indexOf(it.width) + 1) % PEN_WIDTHS.length] || 4); break;
    case 'head': setProp('head', first.head === 'none' ? 'arrow' : 'none'); break;
    case 'toggle-media':
      togglePlay(first);
      break;
    case 'mute':
      if (media) { media.muted = !media.muted; buildContextBar(); }
      break;
    case 'open-link': api.invoke('open_url', { url: first.url }).catch((e) => toast(String(e), { error: true })); break;
    case 'edit-link': editLink(first); break;
    case 'open-file': api.invoke('open_asset', { name: first.asset }).catch((e) => toast(String(e), { error: true })); break;
    case 'copy-hex': copyText(first.color).then(() => toast(`${first.color} copiado`)); break;
    case 'align-menu':
      if (!popoverEl.hidden && popoverEl._anchor === b) { hidePopover(); break; }
      openAlignPopover(b);
      break;
    case 'save-media': saveMedia(sel); break;
  }
}

/* --------------------------- seletor de fonte --------------------------- */
let systemFonts = null;
function loadSystemFonts() {
  systemFonts ??= api.invoke('list_fonts').then((l) => l || []).catch(() => []);
  return systemFonts;
}

async function openFontPopover(anchor, current) {
  const row = (font, label) => `<button class="font-row${font === current ? ' on' : ''}" data-font="${esc(font)}" style="font-family:${esc(fontCss(font))}" title="${esc(label)}"><span>${esc(label)}</span>${font === current ? icon('tick-circle', { size: 16, filled: true }) : ''}</button>`;
  const build = (fonts) => `
    <input class="font-search" placeholder="Buscar fonte" spellcheck="false" autocomplete="off">
    <div class="font-list">
      <div class="font-group">Estilos</div>
      ${FONT_PRESETS.map(([f, l]) => row(f, l)).join('')}
      <div class="font-group">Instaladas${fonts ? ` · ${fonts.length}` : ''}</div>
      ${fonts ? fonts.map((f) => row(f, f)).join('') : '<div class="font-empty">Carregando fontes…</div>'}
      <div class="font-empty" data-none hidden>Nenhuma fonte encontrada</div>
    </div>`;
  const pick = (font) => {
    S.textFont = font;
    try { localStorage.setItem('moond-font', font); } catch { /* sem storage */ }
    setProp('font', font);
    hidePopover();
  };
  const wire = () => {
    const input = popoverEl.querySelector('.font-search');
    const rows = [...popoverEl.querySelectorAll('.font-row')];
    const filter = () => {
      const q = input.value.trim().toLowerCase();
      let shown = 0;
      for (const r of rows) {
        const hit = !q || r.title.toLowerCase().includes(q) || r.dataset.font.toLowerCase().includes(q);
        r.hidden = !hit;
        shown += hit;
      }
      popoverEl.querySelectorAll('.font-group').forEach((g) => (g.hidden = !!q));
      popoverEl.querySelector('[data-none]').hidden = shown > 0 || !systemFonts;
    };
    input.oninput = filter;
    input.onkeydown = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); hidePopover(); }
      if (e.key === 'Enter') { e.preventDefault(); const r = rows.find((x) => !x.hidden); if (r) pick(r.dataset.font); }
    };
    input.focus({ preventScroll: true });
    popoverEl.querySelector('.font-row.on')?.scrollIntoView({ block: 'center' });
  };
  openPopover(anchor, build(null), (e) => {
    const r = e.target.closest('[data-font]');
    if (r) pick(r.dataset.font);
  }, 'font-pop');
  wire();
  const fonts = await loadSystemFonts();
  if (popoverEl.hidden || popoverEl._anchor !== anchor) return;
  const q = popoverEl.querySelector('.font-search').value;
  const list = popoverEl.querySelector('.font-list');
  const keep = list.scrollTop;
  popoverEl.innerHTML = build(fonts);
  popoverEl.querySelector('.font-search').value = q;
  wire();
  if (q) popoverEl.querySelector('.font-search').oninput();
  else if (keep) popoverEl.querySelector('.font-list').scrollTop = keep;
}

/* --------------------------- alinhar / distribuir --------------------------- */
const ALIGN_OPTS = [
  ['left', 'align-left', 'Alinhar à esquerda', 'Alt A'],
  ['hcenter', 'align-h-center', 'Centralizar na horizontal', 'Alt H'],
  ['right', 'align-right', 'Alinhar à direita', 'Alt D'],
  ['dist-h', 'align-h-spacing', 'Distribuir na horizontal', 'Alt ⇧ H'],
  ['top', 'align-top', 'Alinhar ao topo', 'Alt W'],
  ['vcenter', 'align-v-center', 'Centralizar na vertical', 'Alt V'],
  ['bottom', 'align-bottom', 'Alinhar embaixo', 'Alt S'],
  ['dist-v', 'align-v-spacing', 'Distribuir na vertical', 'Alt ⇧ V'],
];

function openAlignPopover(anchor) {
  const n = selectedItems().filter((i) => !i.locked).length;
  openPopover(anchor, ALIGN_OPTS.map(([m, ic, title, key]) => {
    const off = m.startsWith('dist') ? n < 3 : n < 2;
    return `<button class="icon-btn" data-align="${m}" title="${title} (${key})"${off ? ' disabled' : ''}>${icon(ic)}</button>`;
  }).join(''), (e) => {
    const b = e.target.closest('[data-align]');
    if (b && !b.disabled) alignSelection(b.dataset.align);
  }, 'align-pop');
}

function alignSelection(mode) {
  const sel = selectedItems();
  const movable = sel.filter((i) => !i.locked);
  if (sel.length < 2 || !movable.length) return;
  const B = boundsOf(sel);
  const move = (it, dx, dy) => { it.x = round(it.x + dx); it.y = round(it.y + dy); };

  if (mode === 'dist-h' || mode === 'dist-v') {
    if (movable.length < 3) return;
    const hz = mode === 'dist-h';
    const list = movable.map((it) => ({ it, b: itemBounds(it) }))
      .sort((p, q) => (hz ? p.b.x + p.b.w / 2 - (q.b.x + q.b.w / 2) : p.b.y + p.b.h / 2 - (q.b.y + q.b.h / 2)));
    const first = list[0].b;
    const last = list[list.length - 1].b;
    const start = hz ? first.x : first.y;
    const end = hz ? last.x + last.w : last.y + last.h;
    const used = list.reduce((acc, p) => acc + (hz ? p.b.w : p.b.h), 0);
    const gap = (end - start - used) / (list.length - 1);
    let cur = start;
    for (const { it, b } of list) {
      if (hz) move(it, cur - b.x, 0); else move(it, 0, cur - b.y);
      cur += (hz ? b.w : b.h) + gap;
    }
  } else {
    for (const it of movable) {
      const b = itemBounds(it);
      switch (mode) {
        case 'left': move(it, B.x - b.x, 0); break;
        case 'hcenter': move(it, B.x + B.w / 2 - (b.x + b.w / 2), 0); break;
        case 'right': move(it, B.x + B.w - (b.x + b.w), 0); break;
        case 'top': move(it, 0, B.y - b.y); break;
        case 'vcenter': move(it, 0, B.y + B.h / 2 - (b.y + b.h / 2)); break;
        case 'bottom': move(it, 0, B.y + B.h - (b.y + b.h)); break;
      }
    }
  }
  render();
  commit();
  positionContextBar();
}

/* --------------------------- salvar mídia --------------------------- */
async function saveMedia(list) {
  const seen = new Set();
  const media = list.filter((it) => it.asset && !seen.has(it.asset) && seen.add(it.asset))
    .map((it) => ({ name: it.asset, fileName: it.name || it.asset }));
  if (!media.length) return;
  try {
    const dest = await api.invoke('export_assets', { items: media });
    if (dest) toast(media.length === 1 ? 'Mídia salva' : `${media.length} mídias salvas`);
  } catch (e) {
    toast(String(e), { error: true });
  }
}

/* ==========================================================================
   Operações de itens
   ========================================================================== */
function addItem(it) {
  S.board.items.push(it);
  render();
  return it;
}
function duplicateSelection(offset = 24 / vp().zoom) {
  const sel = selectedItems();
  if (!sel.length) return [];
  const copies = sel.map((it) => {
    const c = structuredClone(it);
    c.id = uid();
    c.x = round(it.x + offset);
    c.y = round(it.y + offset);
    delete c.locked;
    return c;
  });
  S.board.items.push(...copies);
  render();
  setSelection(copies.map((c) => c.id));
  if (offset) commit();
  return copies;
}
function deleteSelection() {
  if (!S.selection.size) return;
  S.board.items = S.board.items.filter((i) => !S.selection.has(i.id));
  S.selection.clear();
  render();
  buildContextBar();
  commit();
}
function bringToFront() {
  const sel = selectedItems();
  S.board.items = [...S.board.items.filter((i) => !S.selection.has(i.id)), ...sel];
  render(); commit();
}
function sendToBack() {
  const sel = selectedItems();
  S.board.items = [...sel, ...S.board.items.filter((i) => !S.selection.has(i.id))];
  render(); commit();
}
function toggleLock() {
  const sel = selectedItems();
  const lock = !sel.every((i) => i.locked);
  for (const it of sel) { if (lock) it.locked = true; else delete it.locked; }
  render(); commit(); buildContextBar();
}
function nudge(dx, dy) {
  const sel = selectedItems().filter((i) => !i.locked);
  if (!sel.length) return;
  for (const it of sel) { it.x = round(it.x + dx); it.y = round(it.y + dy); }
  render(); commit();
}

/* --------------------------- criação --------------------------- */
const k = () => 1 / vp().zoom;

function createText(p, text = '') {
  setTool('select');
  const s = k();
  const it = addItem({
    id: uid(), type: 'text', x: round(p.x), y: round(p.y - 16 * s), w: round(320 * s), h: round(32 * s),
    text, size: round(24 * s), color: 'ink', font: S.textFont || 'sans', bold: false, align: 'left',
  });
  if (text && it.w > 560 * s) {
    it.wrap = true;
    it.w = round(560 * s);
    render();
  }
  setSelection([it.id]);
  if (text) commit();
  else startEditing(it.id, true);
}
function createNote(p) {
  setTool('select');
  const s = 192 * k();
  const it = addItem({ id: uid(), type: 'note', x: round(p.x - s / 2), y: round(p.y - s / 2), w: round(s), h: round(s), text: '', color: S.noteColor });
  setSelection([it.id]);
  startEditing(it.id, true);
}
function createSwatch(p) {
  setTool('select');
  const s = k();
  const color = SWATCH_SEQ[S.swatchIdx++ % SWATCH_SEQ.length];
  const it = addItem({ id: uid(), type: 'swatch', x: round(p.x - 64 * s), y: round(p.y - 80 * s), w: round(128 * s), h: round(160 * s), color });
  setSelection([it.id]);
  commit();
}
function setArrow(it, a, b) {
  it.x = round(Math.min(a[0], b[0]));
  it.y = round(Math.min(a[1], b[1]));
  it.w = round(Math.max(1, Math.abs(a[0] - b[0])));
  it.h = round(Math.max(1, Math.abs(a[1] - b[1])));
  it.pts = [[round(a[0] - it.x), round(a[1] - it.y)], [round(b[0] - it.x), round(b[1] - it.y)]];
}
const arrowAbs = (it) => it.pts.map(([px, py]) => [it.x + px, it.y + py]);
function snap45(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const len = Math.hypot(dx, dy);
  return [a[0] + Math.cos(ang) * len, a[1] + Math.sin(ang) * len];
}
function normalizeUrl(raw) {
  let u = raw.trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  try { return new URL(u).href; } catch { return null; }
}
function linkTitle(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}
function addLinkItem(url, at = viewCenter()) {
  const s = k();
  const it = addItem({ id: uid(), type: 'link', url, title: linkTitle(url), x: round(at.x - 160 * s), y: round(at.y - 48 * s), w: round(320 * s), h: round(96 * s) });
  setSelection([it.id]);
  commit();
}
async function promptLink() {
  const r = await modal({
    title: 'Adicionar link',
    message: 'Cole o endereço de um site, vídeo ou referência.',
    input: { placeholder: 'https://…' },
    buttons: [{ label: 'Cancelar', value: 'cancel' }, { label: 'Adicionar', value: 'ok', kind: 'primary', default: true }],
  });
  if (r.value !== 'ok') return;
  const url = normalizeUrl(r.text);
  if (!url) return toast('Link inválido', { error: true });
  setTool('select');
  addLinkItem(url);
}
async function editLink(it) {
  const r = await modal({
    title: 'Editar link',
    input: { value: it.url },
    buttons: [{ label: 'Cancelar', value: 'cancel' }, { label: 'Salvar', value: 'ok', kind: 'primary', default: true }],
  });
  if (r.value !== 'ok') return;
  const url = normalizeUrl(r.text);
  if (!url) return toast('Link inválido', { error: true });
  it.url = url;
  it.title = linkTitle(url);
  render(); commit();
}

/* --------------------------- mídia --------------------------- */
function measure(info) {
  if (info.kind === 'audio') return Promise.resolve({ w: 320, h: 96, card: true });
  if (info.kind === 'file') return Promise.resolve({ w: 288, h: 88, card: true });
  const url = assetUrl(info.name);
  return new Promise((resolve) => {
    let settled = false;
    const done = (w, h) => {
      if (settled) return;
      settled = true;
      resolve({ w: w || 320, h: h || 240 });
    };
    setTimeout(() => done(), 5000);
    if (info.kind === 'image') {
      const img = new Image();
      img.onload = () => done(img.naturalWidth, img.naturalHeight);
      img.onerror = () => done();
      img.src = url;
    } else {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.muted = true;
      v.onloadedmetadata = () => done(v.videoWidth, v.videoHeight);
      v.onerror = () => done();
      v.src = url;
    }
  });
}

async function placeAssets(infos, at = viewCenter()) {
  infos = (infos || []).filter(Boolean);
  if (!infos.length) return;
  setTool('select');
  const s = k();
  const max = 480 * s;
  const gap = 24 * s;
  const dims = await Promise.all(infos.map(measure));
  const sized = dims.map((d) => {
    if (d.card) return { w: d.w * s, h: d.h * s };
    const f = Math.min(max / Math.max(d.w, d.h), s);
    return { w: d.w * f, h: d.h * f };
  });
  const cols = Math.ceil(Math.sqrt(infos.length));
  const rows = [];
  for (let i = 0; i < sized.length; i += cols) rows.push(sized.slice(i, i + cols).map((d, j) => ({ ...d, i: i + j })));
  const rowW = rows.map((r) => r.reduce((a, d) => a + d.w, 0) + gap * (r.length - 1));
  const rowH = rows.map((r) => Math.max(...r.map((d) => d.h)));
  const totalH = rowH.reduce((a, b) => a + b, 0) + gap * (rows.length - 1);
  let y = at.y - totalH / 2;
  const created = [];
  rows.forEach((r, ri) => {
    let x = at.x - rowW[ri] / 2;
    for (const d of r) {
      const info = infos[d.i];
      const it = { id: uid(), type: info.kind, asset: info.name, name: info.originalName, x: round(x), y: round(y + (rowH[ri] - d.h) / 2), w: round(d.w), h: round(d.h) };
      S.board.items.push(it);
      created.push(it.id);
      x += d.w + gap;
    }
    y += rowH[ri] + gap;
  });
  render();
  setSelection(created);
  commit();
  toast(created.length === 1 ? 'Adicionado ao quadro' : `${created.length} itens adicionados`);
}

async function addMedia() {
  try {
    const infos = await api.invoke('pick_media');
    await placeAssets(infos);
  } catch (e) {
    toast(String(e), { error: true });
  }
}

const MIME_EXT = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg',
  'image/bmp': 'bmp', 'image/avif': 'avif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a',
};
async function uploadBlob(file) {
  const fromName = /\.([a-z0-9]{1,8})$/i.exec(file.name || '')?.[1];
  const ext = MIME_EXT[file.type] || fromName || 'bin';
  const name = file.name || `Colado.${ext}`;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return await api.invoke('import_bytes', bytes, { headers: { 'x-ext': ext, 'x-name': encodeURIComponent(name) } });
  } catch (e) {
    toast(String(e), { error: true });
    return null;
  }
}

/* --------------------------- borracha --------------------------- */
function distSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(p.x - (a[0] + t * dx), p.y - (a[1] + t * dy));
}
function hitDraw(it, p, r) {
  const tol = r + it.width / 2;
  if (p.x < it.x - tol || p.x > it.x + it.w + tol || p.y < it.y - tol || p.y > it.y + it.h + tol) return false;
  let prev = null;
  for (const [nx, ny] of it.pts) {
    const q = [it.x + nx * it.w, it.y + ny * it.h];
    if (prev ? distSeg(p, prev, q) <= tol : Math.hypot(p.x - q[0], p.y - q[1]) <= tol) return true;
    prev = q;
  }
  return false;
}
function hitArrow(it, p, r) {
  const [a, b] = arrowAbs(it);
  return distSeg(p, a, b) <= r + it.width / 2;
}
function eraseAt(p, d) {
  const r = 10 / vp().zoom;
  const before = S.board.items.length;
  S.board.items = S.board.items.filter((it) => it.locked
    || !((it.type === 'draw' && hitDraw(it, p, r)) || (it.type === 'arrow' && hitArrow(it, p, r))));
  if (S.board.items.length !== before) { d.hit = true; render(); }
}

/* ==========================================================================
   Edição de texto
   ========================================================================== */
function startEditing(id, selectAll = false) {
  const it = byId(id);
  const el = els.get(id);
  if (!it || !el || it.locked || (it.type !== 'text' && it.type !== 'note')) return;
  if (S.editingId && S.editingId !== id) stopEditing();
  S.editingId = id;
  el.classList.add('editing');
  const body = el.querySelector('.body');
  body.contentEditable = 'plaintext-only';
  body.spellcheck = false;
  body.focus({ preventScroll: true });
  const range = document.createRange();
  range.selectNodeContents(body);
  if (!selectAll) range.collapse(false);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  body.oninput = () => {
    if (it.type === 'text') { fitText(el, it); renderSelection(); }
  };
  body.onblur = () => stopEditing();
  body.onkeydown = (e) => {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); body.blur(); }
  };
  renderSelection();
}
function stopEditing() {
  const id = S.editingId;
  if (!id) return;
  S.editingId = null;
  const el = els.get(id);
  const it = byId(id);
  if (el) {
    el.classList.remove('editing');
    const body = el.querySelector('.body');
    body.onblur = body.oninput = body.onkeydown = null;
    if (it) it.text = body.innerText.replace(/\n$/, '');
    body.contentEditable = 'false';
    if (document.activeElement === body) body.blur();
  }
  getSelection()?.removeAllRanges();
  if (it && it.type === 'text' && !it.text.trim()) {
    S.board.items = S.board.items.filter((i) => i !== it);
    S.selection.delete(id);
  }
  render();
  commit();
  buildContextBar();
}

/* ==========================================================================
   Ferramentas
   ========================================================================== */
function setTool(t) {
  if (S.tool === t) { renderToolTray(); return; }
  stopEditing();
  S.tool = t;
  canvas.dataset.tool = t;
  document.querySelectorAll('#toolbar [data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  if (t !== 'select') { S.selection.clear(); renderSelection(); }
  buildContextBar();
  renderToolTray();
}

const swatchBtn = (c, selected, act) =>
  `<button class="swatch-btn ${selected ? 'selected' : ''}" style="--c:${colorCss(c)}" data-tray="${act}" data-v="${c}" title="${c === 'ink' ? 'Automática' : c}"></button>`;

function renderToolTray() {
  const t = S.tool;
  let h = '';
  if (t === 'pen') {
    h += INK.map((c) => swatchBtn(c, S.pen.color === c, 'pen-color')).join('') + sep;
    h += PEN_WIDTHS.map((w) => `<button class="icon-btn ${S.pen.width === w ? 'on' : ''}" data-tray="pen-width" data-v="${w}" title="${w}px"><span class="dotw" style="width:${Math.min(w + 2, 16)}px;height:${Math.min(w + 2, 16)}px"></span></button>`).join('') + sep;
    h += `<button class="icon-btn ${S.pen.marker ? 'on' : ''}" data-tray="marker" title="Marca-texto">${icon('brush')}</button>`;
  } else if (t === 'note') {
    h += `<span class="seg-label">Nota</span>` + NOTE_COLORS.map((c) => swatchBtn(c, S.noteColor === c, 'note-color')).join('');
  } else if (t === 'shape') {
    h += SHAPES.map((s) => `<button class="icon-btn ${S.shapeKind === s ? 'on' : ''}" data-tray="shape-kind" data-v="${s}"><span class="kind-prev ${s}"></span></button>`).join('') + sep;
    h += FILL_COLORS.map((c) => swatchBtn(c, S.shapeColor === c, 'shape-color')).join('');
  } else if (t === 'arrow') {
    h += `<span class="seg-label">Seta</span>` + INK.map((c) => swatchBtn(c, S.arrowColor === c, 'arrow-color')).join('');
  } else if (t === 'eraser') {
    h += `<span class="seg-label">Passe sobre desenhos e setas para apagar</span>`;
  } else if (t === 'text') {
    h += `<span class="seg-label">Clique no quadro para escrever</span>`;
  } else if (t === 'swatch') {
    h += `<span class="seg-label">Clique para adicionar uma amostra de cor</span>`;
  }
  toolTray.innerHTML = h;
  toolTray.hidden = !h;
}

function onTrayAction(b) {
  const v = b.dataset.v;
  switch (b.dataset.tray) {
    case 'pen-color': S.pen.color = v; break;
    case 'pen-width': S.pen.width = +v; break;
    case 'marker': S.pen.marker = !S.pen.marker; break;
    case 'note-color': S.noteColor = v; break;
    case 'shape-kind': S.shapeKind = v; break;
    case 'shape-color': S.shapeColor = v; break;
    case 'arrow-color': S.arrowColor = v; break;
  }
  renderToolTray();
}

/* ==========================================================================
   Ponteiro
   ========================================================================== */
let drag = null;

function itemFromTarget(t) {
  const el = t?.closest?.('.item');
  return el ? byId(el.dataset.id) : null;
}

function onDown(e) {
  hideMenu();
  hidePopover();
  if (S.editingId) {
    const ed = els.get(S.editingId);
    if (ed && ed.contains(e.target)) return;
    stopEditing();
  }
  if (isTyping(document.activeElement)) document.activeElement.blur();
  cancelAnimationFrame(animRaf);
  // Evita que o mousedown padrão roube o foco (ex.: de um texto recém-criado).
  if (e.button === 0 || e.button === 1) e.preventDefault();

  if (e.button === 1 || (e.button === 0 && (S.spaceDown || S.tool === 'hand'))) {
    e.preventDefault();
    const v = vp();
    drag = { mode: 'pan', cx: e.clientX, cy: e.clientY, vx: v.x, vy: v.y };
    canvas.classList.add('panning');
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (e.button !== 0) return;

  const p = toWorld(e.clientX, e.clientY);
  const handle = e.target.closest('[data-handle]');
  const it = itemFromTarget(e.target);

  // Botões dentro de itens (ex.: play do áudio)
  const itemAction = e.target.closest('[data-item-action]');
  if (itemAction && it && S.tool === 'select') {
    const media = els.get(it.id)?.querySelector('video, audio');
    if (media) media.paused ? media.play().catch(() => {}) : media.pause();
    return;
  }

  canvas.setPointerCapture(e.pointerId);

  if (handle) {
    const sel = selectedItems();
    const target = sel[0];
    if (!target) return;
    const h = handle.dataset.handle;
    if (sel.length > 1) {
      const b = boundsOf(sel);
      const anchor = { x: h.includes('w') ? b.x + b.w : b.x, y: h.includes('n') ? b.y + b.h : b.y };
      const orig = sel.map((i) => ({ it: i, x: i.x, y: i.y, w: i.w, h: i.h, size: i.size, pts: i.type === 'arrow' ? arrowAbs(i) : null }));
      drag = { mode: 'group-resize', start: p, anchor, orig, min: MIN_SIZE / Math.max(1, Math.min(...sel.map((i) => Math.max(i.w, i.h)))) };
    } else if (target.type === 'text' && (h === 'e' || h === 'w') && e.detail === 2) {
      // duplo clique na alça lateral: volta à largura automática
      target.wrap = false;
      render();
      commit();
      return;
    } else if (h === 'p0' || h === 'p1') drag = { mode: 'arrow-end', it: target, idx: +h[1] };
    else drag = { mode: 'resize', it: target, handle: h, o: { x: target.x, y: target.y, w: target.w, h: target.h, size: target.size } };
    ctxBar.classList.add('ghost');
    return;
  }

  switch (S.tool) {
    case 'select': {
      if (it) {
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          const next = new Set(S.selection);
          next.has(it.id) ? next.delete(it.id) : next.add(it.id);
          setSelection([...next]);
          if (!next.has(it.id)) return;
        } else if (!S.selection.has(it.id)) setSelection([it.id]);
        let duplicated = false;
        if (e.altKey) { duplicateSelection(0); duplicated = true; }
        const moving = selectedItems().filter((i) => !i.locked);
        drag = { mode: 'move', start: p, orig: moving.map((i) => ({ it: i, x: i.x, y: i.y })), moved: false, duplicated };
      } else {
        if (!(e.shiftKey || e.ctrlKey || e.metaKey)) setSelection([]);
        drag = { mode: 'marquee', start: p, base: new Set(S.selection) };
      }
      break;
    }
    case 'text':
      if (it && it.type === 'text') { setTool('select'); setSelection([it.id]); startEditing(it.id); }
      else createText(p);
      break;
    case 'note': createNote(p); break;
    case 'swatch': createSwatch(p); break;
    case 'shape': drag = { mode: 'shape', start: p, it: null }; break;
    case 'arrow': drag = { mode: 'arrow', start: p, it: null }; break;
    case 'pen': {
      const w = S.pen.marker ? S.pen.width * 3 : S.pen.width;
      draftPath.style.stroke = colorCss(S.pen.color);
      draftPath.style.strokeWidth = w;
      draftPath.style.opacity = S.pen.marker ? 0.4 : 1;
      drag = { mode: 'pen', pts: [[round(p.x), round(p.y)]] };
      draftPath.setAttribute('d', smoothPath(drag.pts));
      break;
    }
    case 'eraser':
      drag = { mode: 'erase', hit: false, last: p };
      eraseAt(p, drag);
      break;
  }
}

function onMove(e) {
  S.lastPointer = { x: e.clientX, y: e.clientY };
  if (!drag) return;
  const v = vp();
  const p = toWorld(e.clientX, e.clientY);
  switch (drag.mode) {
    case 'pan':
      v.x = drag.vx + e.clientX - drag.cx;
      v.y = drag.vy + e.clientY - drag.cy;
      applyViewport();
      break;

    case 'move': {
      let dx = p.x - drag.start.x;
      let dy = p.y - drag.start.y;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) * v.zoom < 3) return;
        drag.moved = true;
        ctxBar.classList.add('ghost');
      }
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      for (const o of drag.orig) {
        o.it.x = round(o.x + dx);
        o.it.y = round(o.y + dy);
        placeEl(els.get(o.it.id), o.it);
      }
      renderSelection();
      break;
    }

    case 'resize': resizeTo(p, e.shiftKey); break;
    case 'group-resize': groupResizeTo(p); break;

    case 'arrow-end': {
      const pts = arrowAbs(drag.it);
      const other = pts[1 - drag.idx];
      pts[drag.idx] = e.shiftKey ? snap45(other, [p.x, p.y]) : [p.x, p.y];
      setArrow(drag.it, pts[0], pts[1]);
      updateEl(els.get(drag.it.id), drag.it);
      renderSelection();
      break;
    }

    case 'marquee': {
      const x = Math.min(drag.start.x, p.x), y = Math.min(drag.start.y, p.y);
      const w = Math.abs(p.x - drag.start.x), h = Math.abs(p.y - drag.start.y);
      const s = toScreen(x, y);
      Object.assign(marqueeEl.style, { left: `${s.x}px`, top: `${s.y}px`, width: `${w * v.zoom}px`, height: `${h * v.zoom}px` });
      marqueeEl.hidden = false;
      const sel = new Set(drag.base);
      for (const it of items()) {
        const b = itemBounds(it);
        if (b.x < x + w && b.x + b.w > x && b.y < y + h && b.y + b.h > y) sel.add(it.id);
      }
      S.selection = sel;
      renderSelection();
      break;
    }

    case 'shape': {
      let w = Math.abs(p.x - drag.start.x);
      let h = Math.abs(p.y - drag.start.y);
      if (!drag.it) {
        if (Math.hypot(w, h) * v.zoom < 4) return;
        drag.it = addItem({ id: uid(), type: 'shape', kind: S.shapeKind, color: S.shapeColor, x: p.x, y: p.y, w: 1, h: 1 });
      }
      if (e.shiftKey) w = h = Math.max(w, h);
      const it = drag.it;
      it.w = round(Math.max(w, 1));
      it.h = round(Math.max(h, 1));
      it.x = round(p.x < drag.start.x ? drag.start.x - it.w : drag.start.x);
      it.y = round(p.y < drag.start.y ? drag.start.y - it.h : drag.start.y);
      updateEl(els.get(it.id), it);
      break;
    }

    case 'arrow': {
      const a = [drag.start.x, drag.start.y];
      const b = e.shiftKey ? snap45(a, [p.x, p.y]) : [p.x, p.y];
      if (!drag.it) {
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) * v.zoom < 4) return;
        drag.it = addItem({ id: uid(), type: 'arrow', color: S.arrowColor, width: 4, head: 'arrow', x: 0, y: 0, w: 1, h: 1, pts: [[0, 0], [1, 1]] });
      }
      setArrow(drag.it, a, b);
      updateEl(els.get(drag.it.id), drag.it);
      break;
    }

    case 'pen': {
      const events = e.getCoalescedEvents?.() ?? [e];
      for (const ev of events.length ? events : [e]) {
        const q = toWorld(ev.clientX, ev.clientY);
        const last = drag.pts[drag.pts.length - 1];
        if (Math.hypot(q.x - last[0], q.y - last[1]) * v.zoom < 1.5) continue;
        drag.pts.push([round(q.x), round(q.y)]);
      }
      draftPath.setAttribute('d', smoothPath(drag.pts));
      break;
    }

    case 'erase': {
      const r = 6 / v.zoom;
      const dist = Math.hypot(p.x - drag.last.x, p.y - drag.last.y);
      const steps = Math.max(1, Math.ceil(dist / r));
      for (let i = 1; i <= steps; i++) {
        eraseAt({ x: drag.last.x + ((p.x - drag.last.x) * i) / steps, y: drag.last.y + ((p.y - drag.last.y) * i) / steps }, drag);
      }
      drag.last = p;
      break;
    }
  }
}

function keepsAspect(it) {
  return ['image', 'video', 'draw', 'text', 'note'].includes(it.type);
}

function resizeTo(p, shift) {
  const { it, handle, o } = drag;
  const west = handle.includes('w');
  const north = handle.includes('n');
  const ax = west ? o.x + o.w : o.x;
  const ay = north ? o.y + o.h : o.y;
  let w = Math.max(MIN_SIZE, west ? ax - p.x : p.x - ax);
  let h = Math.max(MIN_SIZE, north ? ay - p.y : p.y - ay);
  if (it.type === 'text' && (handle === 'e' || handle === 'w')) {
    // alça lateral: largura fixa, o texto quebra linha
    it.wrap = true;
    it.w = round(Math.max(it.size, west ? ax - p.x : p.x - ax));
  } else if (it.type === 'text') {
    const s = w / o.w;
    it.size = clamp(round(o.size * s, 10), 4, 1200);
    it.w = round(o.w * (it.size / o.size));
  } else {
    if (keepsAspect(it) !== shift) {
      const s = Math.max(w / o.w, h / o.h);
      w = o.w * s;
      h = o.h * s;
    }
    it.w = round(w);
    it.h = round(h);
  }
  const el = els.get(it.id);
  updateEl(el, it);
  it.x = round(west ? ax - it.w : ax);
  it.y = round(north ? ay - it.h : ay);
  placeEl(el, it);
  renderSelection();
}

/** Seleção múltipla: escala tudo proporcionalmente a partir do canto oposto. */
function groupResizeTo(p) {
  const { start, anchor: a, orig } = drag;
  const ratio = (v, v0, c) => (Math.abs(v0 - c) < 1e-6 ? 0 : (v - c) / (v0 - c));
  const s = Math.max(drag.min, ratio(p.x, start.x, a.x), ratio(p.y, start.y, a.y));
  const tx = (x) => a.x + (x - a.x) * s;
  const ty = (y) => a.y + (y - a.y) * s;
  for (const o of orig) {
    const it = o.it;
    if (o.pts) {
      setArrow(it, [tx(o.pts[0][0]), ty(o.pts[0][1])], [tx(o.pts[1][0]), ty(o.pts[1][1])]);
    } else {
      it.x = round(tx(o.x));
      it.y = round(ty(o.y));
      it.w = round(Math.max(1, o.w * s));
      it.h = round(Math.max(1, o.h * s));
      if (it.type === 'text') it.size = clamp(round(o.size * s, 10), 4, 1200);
    }
    const el = els.get(it.id);
    updateEl(el, it);
  }
  renderSelection();
}

function onUp() {
  if (!drag) return;
  const d = drag;
  drag = null;
  canvas.classList.remove('panning');
  ctxBar.classList.remove('ghost');
  switch (d.mode) {
    case 'move':
      if (d.moved || d.duplicated) commit();
      positionContextBar();
      break;
    case 'resize':
    case 'group-resize':
    case 'arrow-end':
      commit();
      buildContextBar();
      break;
    case 'marquee':
      marqueeEl.hidden = true;
      buildContextBar();
      break;
    case 'shape': {
      let it = d.it;
      if (!it) {
        const s = 160 * k();
        it = addItem({ id: uid(), type: 'shape', kind: S.shapeKind, color: S.shapeColor, x: round(d.start.x - s / 2), y: round(d.start.y - s / 2), w: round(s), h: round(s) });
      }
      setTool('select');
      setSelection([it.id]);
      commit();
      break;
    }
    case 'arrow': {
      let it = d.it;
      if (!it) {
        it = addItem({ id: uid(), type: 'arrow', color: S.arrowColor, width: 4, head: 'arrow', x: 0, y: 0, w: 1, h: 1, pts: [[0, 0], [1, 1]] });
        setArrow(it, [d.start.x, d.start.y], [d.start.x + 160 * k(), d.start.y]);
        render();
      }
      setTool('select');
      setSelection([it.id]);
      commit();
      break;
    }
    case 'pen':
      finishStroke(d.pts);
      break;
    case 'erase':
      if (d.hit) commit();
      break;
  }
}

function finishStroke(pts) {
  draftPath.removeAttribute('d');
  if (pts.length === 1) pts.push([pts[0][0] + 0.5, pts[0][1] + 0.5]);
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const [x, y] of pts) { x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y); }
  const w = Math.max(1, x2 - x1);
  const h = Math.max(1, y2 - y1);
  addItem({
    id: uid(), type: 'draw', x: round(x1), y: round(y1), w: round(w), h: round(h),
    pts: pts.map(([x, y]) => [round((x - x1) / w, 10000), round((y - y1) / h, 10000)]),
    color: S.pen.color,
    width: S.pen.marker ? S.pen.width * 3 : S.pen.width,
    opacity: S.pen.marker ? 0.4 : 1,
  });
  commit();
}

function onWheel(e) {
  e.preventDefault();
  cancelAnimationFrame(animRaf);
  const sx = e.clientX - canvasRect.left;
  const sy = e.clientY - canvasRect.top;
  const d = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
  // Roda de mouse "clássica" (degraus inteiros grandes) dá zoom; trackpad faz pan.
  const wd = e.wheelDeltaY;
  const mouseWheel = e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && wd && wd % 120 === 0);
  if (e.ctrlKey || e.metaKey || mouseWheel) {
    const rate = Math.abs(d) < 50 ? 0.01 : 0.0025;
    zoomAt(Math.exp(-clamp(d, -200, 200) * rate), sx, sy);
  } else {
    const v = vp();
    v.x -= e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
    v.y -= e.shiftKey && !e.deltaX ? 0 : e.deltaY;
    applyViewport();
  }
}

function onDblClick(e) {
  if (S.tool !== 'select') return;
  const target = document.elementFromPoint(e.clientX, e.clientY);
  const it = itemFromTarget(target);
  if (!it) {
    if (target === canvas || target?.closest?.('.selection-layer')) createText(toWorld(e.clientX, e.clientY));
    return;
  }
  switch (it.type) {
    case 'text':
    case 'note':
      startEditing(it.id);
      break;
    case 'link':
      api.invoke('open_url', { url: it.url }).catch((err) => toast(String(err), { error: true }));
      break;
    case 'file':
      api.invoke('open_asset', { name: it.asset }).catch((err) => toast(String(err), { error: true }));
      break;
    case 'image':
    case 'video':
    case 'audio':
      if (isPlayable(it)) togglePlay(it);
      break;
  }
}

/* ==========================================================================
   Área de transferência
   ========================================================================== */
function pastePoint() {
  const p = S.lastPointer;
  if (p && p.x > canvasRect.left && p.y > canvasRect.top && p.x < canvasRect.right && p.y < canvasRect.bottom) return toWorld(p.x, p.y);
  return viewCenter();
}
function pasteItems(list, at) {
  if (!Array.isArray(list) || !list.length) return;
  const b = boundsOf(list);
  const dx = at.x - (b.x + b.w / 2);
  const dy = at.y - (b.y + b.h / 2);
  const copies = list.map((it) => ({ ...it, id: uid(), x: round(it.x + dx), y: round(it.y + dy) }));
  S.board.items.push(...copies);
  render();
  setTool('select');
  setSelection(copies.map((c) => c.id));
  commit();
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

function onCopy(e, cut = false) {
  if (isTyping(e.target) || isTyping(document.activeElement) || !S.selection.size || S.modalOpen) return;
  e.preventDefault();
  e.clipboardData.setData('text/plain', CLIP_MARK + JSON.stringify(selectedItems()));
  if (cut) deleteSelection();
  else toast(S.selection.size === 1 ? 'Copiado' : `${S.selection.size} itens copiados`);
}

async function onPaste(e) {
  if (isTyping(e.target) || isTyping(document.activeElement) || S.modalOpen) return;
  const dt = e.clipboardData;
  if (!dt) return;
  e.preventDefault();
  const at = pastePoint();
  const files = [...dt.files];
  if (files.length) {
    const infos = [];
    for (const f of files) infos.push(await uploadBlob(f));
    await placeAssets(infos, at);
    return;
  }
  const text = dt.getData('text/plain');
  if (text.startsWith(CLIP_MARK)) {
    try { pasteItems(JSON.parse(text.slice(CLIP_MARK.length)), at); } catch { /* ignora */ }
    return;
  }
  const t = text.trim();
  if (!t) return;
  if (/^https?:\/\/\S+$/i.test(t)) { setTool('select'); addLinkItem(t, at); }
  else createText(at, text);
}

/* ==========================================================================
   Arquivos: novo / abrir / salvar
   ========================================================================== */
function normalizeBoard(b) {
  const base = emptyBoard();
  const board = { ...base, ...(b || {}) };
  board.items = Array.isArray(board.items) ? board.items.filter((i) => i && i.id && i.type) : [];
  const v = board.viewport || {};
  board.viewport = { x: +v.x || 0, y: +v.y || 0, zoom: clamp(+v.zoom || 1, 0.05, 8) };
  return board;
}

function loadBoard(board, assetsDir, filePath, dirty = false) {
  stopEditing();
  for (const el of els.values()) el.remove();
  els.clear();
  for (const id of [...gifPlayers.keys()]) dropGif(id);
  S.board = normalizeBoard(board);
  setAssets(assetsDir);
  S.filePath = filePath || null;
  S.selection.clear();
  titleInput.value = S.board.title;
  setTool('select');
  render();
  resetHistory();
  if (!board?.viewport) fitToContent(true);
  else applyViewport();
  buildContextBar();
  S.dirty = dirty;
  updateTitle();
  if (dirty) markDirty();
  refreshRecents();
}

async function confirmDiscard() {
  stopEditing();
  if (!S.dirty) return true;
  const r = await modal({
    title: 'Salvar alterações?',
    message: `“${S.board.title || 'Sem título'}” tem alterações não salvas. Se você não salvar, elas serão perdidas.`,
    buttons: [
      { label: 'Não salvar', value: 'discard' },
      { spacer: true },
      { label: 'Cancelar', value: 'cancel' },
      { label: 'Salvar', value: 'save', kind: 'primary', default: true },
    ],
  });
  if (r.value === 'save') return save();
  return r.value === 'discard';
}

let saving = false;
async function save(as = false) {
  stopEditing();
  if (saving) return false;
  if (!api.isNative) { toast('Salvar requer o app MOONdboard', { error: true }); return false; }
  let path = S.filePath;
  if (!path || as) {
    path = await api.invoke('pick_save', { suggested: S.board.title || 'Sem título' });
    if (!path) return false;
  }
  if (!S.board.title || S.board.title === 'Sem título') {
    S.board.title = fileStem(path);
    titleInput.value = S.board.title;
  }
  saving = true;
  toast('Salvando…', { sticky: true });
  try {
    await api.invoke('save_board', { path, board: JSON.stringify(S.board) });
    S.filePath = path;
    markClean();
    toast('Quadro salvo');
    refreshRecents();
    return true;
  } catch (e) {
    toast(String(e), { error: true });
    return false;
  } finally {
    saving = false;
  }
}

async function openBoard(path) {
  if (!(await confirmDiscard())) return;
  if (!path) {
    path = await api.invoke('pick_open');
    if (!path) return;
  }
  toast('Abrindo…', { sticky: true });
  try {
    const res = await api.invoke('open_board', { path });
    loadBoard(JSON.parse(res.board), res.assetsDir, res.path);
    toast('Quadro aberto');
  } catch (e) {
    toast(String(e), { error: true });
  }
}

async function newBoard() {
  if (!(await confirmDiscard())) return;
  try {
    const s = await api.invoke('new_board');
    const b = emptyBoard();
    b.viewport = { x: canvasRect.width / 2, y: canvasRect.height / 2, zoom: 1 };
    loadBoard(b, s?.assetsDir ?? '', null);
    titleInput.focus();
    titleInput.select();
  } catch (e) {
    toast(String(e), { error: true });
  }
}

/* --------------------------- recentes --------------------------- */
const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
function timeAgo(secs) {
  const diff = secs - Date.now() / 1000;
  const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [u, s] of units) if (Math.abs(diff) >= s) return rtf.format(Math.round(diff / s), u);
  return 'agora';
}
async function refreshRecents() {
  try { S.recents = (await api.invoke('recent_boards')) || []; } catch { S.recents = []; }
  const list = S.recents.slice(0, 4);
  emptyRecent.innerHTML = list.length
    ? `<h2>Recentes</h2><div class="recent-list">${list.map((r) => `<button class="recent-row" data-path="${esc(r.path)}">${icon('folder', { size: 16, filled: true })}<span class="name">${esc(r.title)}</span><span class="when">${esc(timeAgo(r.openedAt))}</span></button>`).join('')}</div>`
    : '';
}

/* ==========================================================================
   Menus, popover, modal, toast
   ========================================================================== */
let menuActions = [];
function showMenu(anchor, entries) {
  menuActions = [];
  menuEl.innerHTML = entries.map((en) => {
    if (en === 'sep') return '<div class="menu-sep"></div>';
    if (en.title) return `<div class="menu-title">${esc(en.title)}</div>`;
    menuActions.push(en.action);
    return `<button class="menu-item ${en.danger ? 'danger' : ''}" data-mi="${menuActions.length - 1}">${en.icon ? icon(en.icon, { size: 16 }) : ''}<span class="label">${esc(en.label)}</span>${en.shortcut ? `<span class="shortcut">${esc(en.shortcut)}</span>` : ''}</button>`;
  }).join('');
  menuEl.hidden = false;
  const r = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, bottom: anchor.y, top: anchor.y };
  const w = menuEl.offsetWidth;
  const h = menuEl.offsetHeight;
  let top = anchor instanceof Element ? r.bottom + 8 : r.top;
  if (top + h > window.innerHeight - 16) top = Math.max(16, (anchor instanceof Element ? r.top - 8 : r.top) - h);
  menuEl.style.left = `${clamp(r.left, 16, window.innerWidth - w - 16)}px`;
  menuEl.style.top = `${top}px`;
}
function hideMenu() { menuEl.hidden = true; }

function mainMenu(anchor) {
  const recents = S.recents.slice(0, 5).map((r) => ({ label: r.title, icon: 'folder', action: () => openBoard(r.path) }));
  showMenu(anchor, [
    { label: 'Novo quadro', icon: 'file-plus', shortcut: 'Ctrl N', action: newBoard },
    { label: 'Abrir…', icon: 'folder4', shortcut: 'Ctrl O', action: () => openBoard() },
    { label: 'Salvar', icon: 'save', shortcut: 'Ctrl S', action: () => save() },
    { label: 'Salvar como…', icon: 'export', shortcut: 'Ctrl ⇧ S', action: () => save(true) },
    ...(recents.length ? ['sep', { title: 'Recentes' }, ...recents] : []),
    'sep',
    { label: 'Adicionar mídia…', icon: 'gallery-add', shortcut: 'I', action: addMedia },
    { label: 'Ajustar à tela', icon: 'maximize', shortcut: 'Ctrl 1', action: () => fitToContent() },
    { label: 'Voltar à origem (0,0)', icon: 'gps', shortcut: 'Ctrl 0', action: goToOrigin },
    { label: 'Atalhos de teclado', icon: 'keyboard', shortcut: '?', action: showShortcuts },
  ]);
}

function itemMenu() {
  const sel = selectedItems();
  const locked = sel.every((i) => i.locked);
  const single = sel.length === 1 ? sel[0] : null;
  const playing = single && isPlayable(single) ? isPlaying(single) : null;
  const mediaCount = new Set(sel.filter((i) => i.asset).map((i) => i.asset)).size;
  return [
    ...(playing !== null ? [{ label: playing ? 'Pausar' : 'Reproduzir', icon: playing ? 'pause' : 'play', shortcut: '2× clique', action: () => togglePlay(single) }] : []),
    ...(single && (single.type === 'text' || single.type === 'note') ? [{ label: 'Editar texto', icon: 'pen', shortcut: 'Enter', action: () => startEditing(single.id) }] : []),
    ...(single?.type === 'link' ? [{ label: 'Abrir link', icon: 'export', action: () => api.invoke('open_url', { url: single.url }) }] : []),
    ...(single?.asset ? [{ label: 'Abrir no app padrão', icon: 'maximize', action: () => api.invoke('open_asset', { name: single.asset }) }] : []),
    ...(mediaCount ? [{ label: mediaCount > 1 ? `Salvar ${mediaCount} mídias…` : 'Salvar mídia como…', icon: 'import', action: () => saveMedia(sel) }] : []),
    ...(sel.length > 1 ? [{ label: 'Alinhar e distribuir…', icon: 'align-left', action: () => { const b = ctxBar.querySelector('[data-act="align-menu"]'); if (b) openAlignPopover(b); } }] : []),
    { label: 'Duplicar', icon: 'copy', shortcut: 'Ctrl D', action: () => duplicateSelection() },
    { label: 'Trazer para frente', icon: 'square-top-up', shortcut: 'Ctrl ]', action: bringToFront },
    { label: 'Enviar para trás', icon: 'square-bottom-down', shortcut: 'Ctrl [', action: sendToBack },
    { label: locked ? 'Desbloquear' : 'Bloquear', icon: locked ? 'unlock' : 'lock', action: toggleLock },
    'sep',
    { label: 'Excluir', icon: 'trash4',shortcut: 'Del', danger: true, action: deleteSelection },
  ];
}
function canvasMenu(p) {
  return [
    { label: 'Adicionar mídia…', icon: 'gallery-add', shortcut: 'I', action: addMedia },
    { label: 'Texto aqui', icon: 'text', shortcut: 'T', action: () => createText(p) },
    { label: 'Nota aqui', icon: 'stickynote', shortcut: 'N', action: () => createNote(p) },
    { label: 'Link…', icon: 'link', shortcut: 'L', action: promptLink },
    'sep',
    { label: 'Selecionar tudo', icon: 'cursor', shortcut: 'Ctrl A', action: () => setSelection(items().map((i) => i.id)) },
    { label: 'Ajustar à tela', icon: 'maximize', shortcut: 'Ctrl 1', action: () => fitToContent() },
    { label: 'Voltar à origem (0,0)', icon: 'gps', shortcut: 'Ctrl 0', action: goToOrigin },
  ];
}

function openColorPopover(anchor, palette, current, onPick) {
  const html = palette.map((c) => `<button class="swatch-btn ${c === current ? 'selected' : ''}" style="--c:${colorCss(c)}" data-c="${c}" title="${c === 'ink' ? 'Automática' : c}"></button>`).join('');
  openPopover(anchor, html, (e) => {
    const b = e.target.closest('[data-c]');
    if (b) { onPick(b.dataset.c); hidePopover(); }
  });
}
function openPopover(anchor, html, onClick, cls = '') {
  popoverEl._anchor = anchor;
  popoverEl.className = `popover panel ${cls}`.trim();
  popoverEl.innerHTML = html;
  popoverEl.hidden = false;
  popoverEl.onclick = onClick;
  const r = anchor.getBoundingClientRect();
  const w = popoverEl.offsetWidth;
  const h = popoverEl.offsetHeight;
  let top = r.bottom + 8;
  if (top + h > window.innerHeight - 16) top = r.top - h - 8;
  popoverEl.style.left = `${clamp(r.left + r.width / 2 - w / 2, 16, window.innerWidth - w - 16)}px`;
  popoverEl.style.top = `${top}px`;
}
function hidePopover() { popoverEl.hidden = true; popoverEl._anchor = null; }

function modal({ title, message = '', html = '', input = null, buttons }) {
  return new Promise((resolve) => {
    S.modalOpen = true;
    hideMenu();
    hidePopover();
    modalEl.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
      <h2>${esc(title)}</h2>${message ? `<p>${esc(message)}</p>` : ''}${html}
      ${input ? `<input class="field" value="${esc(input.value || '')}" placeholder="${esc(input.placeholder || '')}" spellcheck="false">` : ''}
      <div class="actions">${buttons.map((b, i) => (b.spacer ? '<span class="spacer"></span>' : `<button class="btn ${b.kind ? `btn-${b.kind}` : ''}" data-i="${i}">${esc(b.label)}</button>`)).join('')}</div>
    </div>`;
    modalEl.hidden = false;
    const field = modalEl.querySelector('.field');
    const finish = (value) => {
      S.modalOpen = false;
      document.removeEventListener('keydown', onKey, true);
      const text = field ? field.value : '';
      modalEl.hidden = true;
      modalEl.innerHTML = '';
      resolve({ value, text });
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish('cancel'); }
      else if (e.key === 'Enter') {
        e.preventDefault(); e.stopPropagation();
        const def = buttons.find((b) => b.default) || buttons[buttons.length - 1];
        finish(def.value);
      }
    };
    document.addEventListener('keydown', onKey, true);
    modalEl.onclick = (e) => {
      const b = e.target.closest('[data-i]');
      if (b) finish(buttons[+b.dataset.i].value);
      else if (e.target === modalEl) finish('cancel');
    };
    if (field) { field.focus(); field.select(); } else modalEl.querySelector('.btn-primary')?.focus();
  });
}

function showShortcuts() {
  const k2 = (...keys) => keys.map((x) => `<kbd>${x}</kbd>`).join('');
  const rows = [
    ['Selecionar', k2('V')], ['Mover tela', `${k2('H')} ou ${k2('Espaço')}`], ['Texto', k2('T')], ['Nota', k2('N')],
    ['Desenhar', k2('P')], ['Borracha', k2('E')], ['Forma', k2('R')], ['Seta', k2('A')], ['Amostra de cor', k2('C')],
    ['Adicionar mídia', k2('I')], ['Link', k2('L')], ['Colar print / imagem', k2('Ctrl', 'V')],
    ['Duplicar', k2('Ctrl', 'D')], ['Desfazer / refazer', `${k2('Ctrl', 'Z')} ${k2('Ctrl', '⇧', 'Z')}`],
    ['Salvar / salvar como', `${k2('Ctrl', 'S')} ${k2('Ctrl', '⇧', 'S')}`], ['Abrir / novo', `${k2('Ctrl', 'O')} ${k2('Ctrl', 'N')}`],
    ['Zoom', `${k2('Ctrl', '+')} ${k2('Ctrl', '−')}`], ['Ajustar à tela', k2('Ctrl', '1')],
    ['Voltar à origem (0,0)', `${k2('Ctrl', '0')} ${k2('Home')}`],
    ['Alinhar ← ↔ →', `${k2('Alt', 'A')} ${k2('Alt', 'H')} ${k2('Alt', 'D')}`],
    ['Alinhar ↑ ↕ ↓', `${k2('Alt', 'W')} ${k2('Alt', 'V')} ${k2('Alt', 'S')}`],
    ['Distribuir', `${k2('Alt', '⇧', 'H')} ${k2('Alt', '⇧', 'V')}`],
    ['Duplicar arrastando', `${k2('Alt')} + arrastar`], ['Manter / soltar proporção', `${k2('⇧')} + redimensionar`],
  ];
  modal({
    title: 'Atalhos de teclado',
    html: `<div class="shortcut-grid">${rows.map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('')}</div>`,
    buttons: [{ label: 'Fechar', value: 'ok', kind: 'primary', default: true }],
  });
}

let toastTimer = 0;
function toast(msg, { error = false, sticky = false } = {}) {
  toastEl.innerHTML = `${icon(error ? 'close-circle' : 'tick-circle', { size: 16, filled: true })}<span>${esc(msg)}</span>`;
  toastEl.className = `toast${error ? ' error' : ''}`;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => (toastEl.hidden = true), error ? 4000 : 1800);
}

/* ==========================================================================
   Tema
   ========================================================================== */
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  $('#theme-icon').innerHTML = icon(t === 'dark' ? 'sun' : 'moon');
  try { localStorage.setItem('moond-theme', t); } catch { /* sem storage */ }
}
function initTheme() {
  let t = null;
  try { t = localStorage.getItem('moond-theme'); } catch { /* sem storage */ }
  try { S.textFont = localStorage.getItem('moond-font') || null; } catch { /* sem storage */ }
  setTheme(t || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
}

/* ==========================================================================
   Comandos e teclado
   ========================================================================== */
function runCmd(cmd, el) {
  switch (cmd) {
    case 'menu': menuEl.hidden ? mainMenu(el) : hideMenu(); break;
    case 'undo': undo(); break;
    case 'redo': redo(); break;
    case 'theme': setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); break;
    case 'open': openBoard(); break;
    case 'save': save(); break;
    case 'add-media': addMedia(); break;
    case 'add-link': promptLink(); break;
    case 'zoom-in': zoomStep(1); break;
    case 'zoom-out': zoomStep(-1); break;
    case 'zoom-reset': zoomTo(1); break;
    case 'zoom-fit': fitToContent(); break;
    case 'zoom-origin': goToOrigin(); break;
  }
}

const TOOL_KEYS = { v: 'select', h: 'hand', t: 'text', n: 'note', p: 'pen', e: 'eraser', r: 'shape', a: 'arrow', c: 'swatch' };

function onKeyDown(e) {
  if (S.modalOpen) return;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (isTyping(e.target)) {
    if (mod && key === 's') { e.preventDefault(); e.target.blur(); save(e.shiftKey); }
    if (e.target === titleInput && (e.key === 'Enter' || e.key === 'Escape')) titleInput.blur();
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    if (!S.spaceDown) { S.spaceDown = true; canvas.classList.add('space'); }
    return;
  }
  if (mod) {
    switch (key) {
      case 'z': e.shiftKey ? redo() : undo(); break;
      case 'y': redo(); break;
      case 's': save(e.shiftKey); break;
      case 'o': openBoard(); break;
      case 'n': newBoard(); break;
      case 'd': duplicateSelection(); break;
      case 'a': setTool('select'); setSelection(items().map((i) => i.id)); break;
      case '0': goToOrigin(); break;
      case '1': fitToContent(); break;
      case '=': case '+': zoomStep(1); break;
      case '-': zoomStep(-1); break;
      case ']': bringToFront(); break;
      case '[': sendToBack(); break;
      default: return; // Ctrl C / X / V seguem para os eventos de clipboard
    }
    e.preventDefault();
    return;
  }
  if (e.altKey) {
    const ALT_ALIGN = { a: 'left', h: e.shiftKey ? 'dist-h' : 'hcenter', d: 'right', w: 'top', v: e.shiftKey ? 'dist-v' : 'vcenter', s: 'bottom' };
    const m = ALT_ALIGN[key];
    if (m && S.selection.size > 1) { e.preventDefault(); alignSelection(m); }
    return;
  }
  switch (e.key) {
    case 'Home':
      goToOrigin();
      break;
    case 'Delete':
    case 'Backspace':
      deleteSelection();
      break;
    case 'Escape':
      hideMenu();
      hidePopover();
      if (S.selection.size) setSelection([]);
      else setTool('select');
      break;
    case 'Enter': {
      const sel = selectedItems();
      if (sel.length === 1) startEditing(sel[0].id);
      break;
    }
    case 'ArrowLeft': nudge(e.shiftKey ? -8 : -1, 0); break;
    case 'ArrowRight': nudge(e.shiftKey ? 8 : 1, 0); break;
    case 'ArrowUp': nudge(0, e.shiftKey ? -8 : -1); break;
    case 'ArrowDown': nudge(0, e.shiftKey ? 8 : 1); break;
    case '?': showShortcuts(); break;
    case 'i': case 'I': addMedia(); break;
    case 'l': case 'L': promptLink(); break;
    default:
      if (TOOL_KEYS[key]) setTool(TOOL_KEYS[key]);
      else return;
  }
  e.preventDefault();
}

/* ==========================================================================
   Inicialização
   ========================================================================== */
function bindEvents() {
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('dblclick', onDblClick);
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (S.tool !== 'select') return;
    const it = itemFromTarget(e.target);
    if (it && !S.selection.has(it.id)) setSelection([it.id]);
    const p = toWorld(e.clientX, e.clientY);
    showMenu({ x: e.clientX, y: e.clientY }, it ? itemMenu() : canvasMenu(p));
  });
  document.addEventListener('contextmenu', (e) => { if (!isTyping(e.target)) e.preventDefault(); });

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') { S.spaceDown = false; canvas.classList.remove('space'); }
  });
  window.addEventListener('blur', () => { S.spaceDown = false; canvas.classList.remove('space'); });
  window.addEventListener('resize', () => { canvasRect = canvas.getBoundingClientRect(); renderSelection(); });

  document.addEventListener('copy', (e) => onCopy(e));
  document.addEventListener('cut', (e) => onCopy(e, true));
  document.addEventListener('paste', onPaste);

  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-cmd]');
    if (c) return runCmd(c.dataset.cmd, c);
    const t = e.target.closest('#toolbar [data-tool]');
    if (t) return setTool(t.dataset.tool);
    const r = e.target.closest('[data-path]');
    if (r) return openBoard(r.dataset.path);
  });
  // Fecha menus ao clicar fora
  document.addEventListener('pointerdown', (e) => {
    if (!menuEl.hidden && !menuEl.contains(e.target) && !e.target.closest('[data-cmd="menu"]')) hideMenu();
    if (!popoverEl.hidden && !popoverEl.contains(e.target) && !e.target.closest('[data-act="color"], [data-act="align-menu"], [data-act="font"]')) hidePopover();
  }, true);

  menuEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mi]');
    if (!b) return;
    const fn = menuActions[+b.dataset.mi];
    hideMenu();
    fn?.();
  });

  // Barra de contexto / bandeja: não roubar o foco do texto em edição
  for (const bar of [ctxBar, toolTray, popoverEl]) {
    bar.addEventListener('pointerdown', (e) => { if (!isTyping(e.target)) e.preventDefault(); });
  }
  ctxBar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b && b.tagName === 'BUTTON') onContextAction(b);
  });
  ctxBar.addEventListener('input', (e) => {
    const it = selectedItems()[0];
    if (!it) return;
    if (e.target.dataset.act === 'swatch-color') {
      it.color = e.target.value.toUpperCase();
      render();
      const hex = ctxBar.querySelector('.hex-input');
      if (hex) hex.value = it.color;
    }
  });
  ctxBar.addEventListener('change', (e) => {
    const it = selectedItems()[0];
    if (!it) return;
    if (e.target.dataset.act === 'swatch-hex') {
      let v = e.target.value.trim();
      if (!v.startsWith('#')) v = `#${v}`;
      if (/^#[0-9a-f]{3}$/i.test(v)) v = `#${[...v.slice(1)].map((c) => c + c).join('')}`;
      if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) { it.color = v.toUpperCase(); render(); }
      else e.target.value = it.color;
    }
    commit();
    buildContextBar();
  });
  ctxBar.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList.contains('hex-input')) e.target.blur(); });
  toolTray.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tray]');
    if (b) onTrayAction(b);
  });

  titleInput.addEventListener('input', () => {
    S.board.title = titleInput.value;
    markDirty();
  });
  titleInput.addEventListener('blur', () => {
    if (!titleInput.value.trim()) { titleInput.value = 'Sem título'; S.board.title = 'Sem título'; updateTitle(); }
  });

  // Arrastar e soltar arquivos do Explorer
  api.onFileDrop(async (p) => {
    if (p.type === 'enter' || p.type === 'over') { dropOverlay.hidden = false; return; }
    dropOverlay.hidden = true;
    if (p.type !== 'drop') return;
    const paths = p.paths || [];
    const board = paths.find((x) => /\.moond$/i.test(x));
    if (board) return openBoard(board);
    const dpr = window.devicePixelRatio || 1;
    const at = p.position ? toWorld(canvasRect.left + p.position.x / dpr, canvasRect.top + p.position.y / dpr) : viewCenter();
    try {
      const infos = await api.invoke('import_files', { paths });
      await placeAssets(infos, at);
    } catch (e) {
      toast(String(e), { error: true });
    }
  });

  // Fechar a janela com alterações pendentes
  const win = api.currentWindow();
  win?.onCloseRequested(async (e) => {
    if (!S.dirty) return;
    e.preventDefault();
    if (await confirmDiscard()) {
      S.dirty = false;
      await api.invoke('clear_autosave').catch(() => {});
      await win.destroy();
    }
  });
}

/* Controles da janela integrados (a janela não tem barra de título do sistema). */
function initWindowChrome() {
  const win = api.currentWindow();
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-win]');
    if (!b || !win) return;
    if (b.dataset.win === 'close') win.close();
    else if (b.dataset.win === 'minimize') win.minimize();
    else win.toggleMaximize();
  });
  // Arrastar pela barra superior; duplo clique maximiza/restaura.
  document.addEventListener('mousedown', (e) => {
    if (!win || e.button !== 0) return;
    const zone = e.target.closest('[data-drag]');
    if (!zone || e.target.closest('button, input, [data-win]')) return;
    e.preventDefault();
    if (e.detail === 2) win.toggleMaximize();
    else win.startDragging();
  });
  window.addEventListener('focus', () => document.documentElement.classList.remove('inactive'));
  window.addEventListener('blur', () => document.documentElement.classList.add('inactive'));
}

async function offerRecovery(raw) {
  let payload = null;
  try { payload = JSON.parse(raw); } catch { /* inválido */ }
  const r = await modal({
    title: 'Recuperar trabalho não salvo?',
    message: `O MOONdboard foi fechado com alterações não salvas${payload?.board?.title ? ` em “${payload.board.title}”` : ''}. Deseja recuperá-las?`,
    buttons: [{ label: 'Descartar', value: 'discard' }, { spacer: true }, { label: 'Recuperar', value: 'recover', kind: 'primary', default: true }],
  });
  const accept = r.value === 'recover' && !!payload;
  const s = await api.invoke('resolve_recovery', { accept });
  if (accept && s) loadBoard(payload.board, s.assetsDir, payload.filePath, true);
}

async function init() {
  hydrateIcons();
  initTheme();
  canvasRect = canvas.getBoundingClientRect();
  S.board.viewport = { x: canvasRect.width / 2, y: canvasRect.height / 2, zoom: 1 };
  bindEvents();
  initWindowChrome();
  setTimeout(loadSystemFonts, 1200); // pré-carrega a lista de fontes
  try {
    const s = await api.invoke('get_session');
    setAssets(s?.assetsDir);
  } catch (e) {
    toast(String(e), { error: true });
  }
  S.tool = '';
  setTool('select');
  render();
  applyViewport();
  resetHistory();
  updateTitle();
  refreshRecents();

  const rec = await api.invoke('get_recovery').catch(() => null);
  if (rec) await offerRecovery(rec);
  const launch = await api.invoke('take_launch_file').catch(() => null);
  if (launch) openBoard(launch);
}

init();
