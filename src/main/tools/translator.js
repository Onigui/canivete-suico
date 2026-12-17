'use strict';
/**
 * Ferramenta Tradutor no lugar: marca uma área de qualquer programa, lê o texto (OCR local, grátis)
 * e mostra a tradução POR CIMA do texto original, no mesmo lugar.
 */
const path = require('path');
const crypto = require('crypto');
const { BrowserWindow, screen, desktopCapturer, clipboard, globalShortcut, net } = require('electron');
const store = require('../store');
const watcher = require('../window-watcher');
const ocr = require('../ocr');
const T = require('../../shared/translate-logic');
const S = require('../../shared/sentinel-logic');
const P = require('../../shared/postit-logic');

const PRELOAD = path.join(__dirname, '..', 'preload.js');
const RENDERER = path.join(__dirname, '..', '..', 'renderer');
const TAG_H = 28;
const TAG_MIN_W = 330;
const SHORTCUT = 'Control+Alt+T';

const DEFAULTS = { to: 'pt', from: 'auto', style: 'inplace', shortcut: true, autoCopy: false };

let overlays = [];
let selecting = false;
const results = new Map(); // id → { win, region, data }
let settingsWin = null;
let translateImpl = null; // substituível nos testes (o ambiente de testes não tem internet)

const alive = (w) => w && !w.isDestroyed();
const cfg = () => ({ ...DEFAULTS, ...(store.get().translator || {}) });

function isOpen() {
  return results.size > 0;
}

/* ---------------- marcar a área ---------------- */

function start() {
  cancelSelect();
  selecting = true;
  watcher.acquire('translate-select');
  const cursor = screen.getCursorScreenPoint();
  for (const d of screen.getAllDisplays()) {
    const b = d.bounds;
    const w = new BrowserWindow({
      ...b,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      fullscreenable: false,
      backgroundColor: '#00000000',
      show: false,
      webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false }
    });
    w.setAlwaysOnTop(true, 'screen-saver');
    w.setBounds(b);
    w.loadFile(path.join(RENDERER, 'sentinel-select', 'index.html'), {
      query: { x: String(b.x), y: String(b.y), w: String(b.width), h: String(b.height), mode: 'translate' }
    });
    const under = cursor.x >= b.x && cursor.y >= b.y && cursor.x < b.x + b.width && cursor.y < b.y + b.height;
    w.once('ready-to-show', () => {
      w.showInactive();
      if (under) w.focus();
    });
    overlays.push(w);
  }
}

function cancelSelect() {
  for (const w of overlays) if (alive(w)) w.destroy();
  overlays = [];
  if (selecting) watcher.release('translate-select');
  selecting = false;
}

function windowAt(point) {
  const w = S.windowAt(point, (watcher.windows || []).filter((x) => x.pid !== process.pid));
  return w ? { ...w.bounds, label: P.friendlyProcess(w.process) } : null;
}

/* ---------------- capturar a área ---------------- */

/** Foto da área (pixels reais do monitor), ampliada para o texto pequeno de tela ficar legível para o OCR. */
async function capture(region) {
  const display = screen.getDisplayMatching(region);
  const sf = display.scaleFactor || 1;
  const b = display.bounds;
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: Math.round(b.width * sf), height: Math.round(b.height * sf) }
  });
  const src = sources.find((x) => String(x.display_id) === String(display.id)) || sources[0];
  if (!src) throw new Error('não consegui capturar a tela');
  const full = src.thumbnail;
  const fs = full.getSize();
  const k0 = fs.width / b.width; // pixels reais por DIP (às vezes a miniatura vem menor que o pedido)
  const crop = {
    x: Math.max(0, Math.round((region.x - b.x) * k0)),
    y: Math.max(0, Math.round((region.y - b.y) * k0)),
    width: Math.round(region.width * k0),
    height: Math.round(region.height * k0)
  };
  crop.width = Math.min(crop.width, fs.width - crop.x);
  crop.height = Math.min(crop.height, fs.height - crop.y);
  let img = full.crop(crop);
  const up = Math.max(1, Math.min(4, 3 / k0)); // ~3x o tamanho em DIP
  if (up > 1.05) img = img.resize({ width: Math.round(crop.width * up), quality: 'best' });
  const size = img.getSize();
  return { image: img, png: img.toPNG(), toDip: region.width / size.width, size };
}

/** Pixels da borda de um retângulo (para descobrir a cor de fundo do texto original). */
function borderPixels(bitmap, size, box) {
  const out = [];
  const pad = 4;
  const x0 = Math.max(0, Math.round(box.x0 - pad));
  const y0 = Math.max(0, Math.round(box.y0 - pad));
  const x1 = Math.min(size.width - 1, Math.round(box.x1 + pad));
  const y1 = Math.min(size.height - 1, Math.round(box.y1 + pad));
  const at = (x, y) => {
    const i = (y * size.width + x) * 4;
    out.push([bitmap[i + 2], bitmap[i + 1], bitmap[i]]); // BGRA → RGB
  };
  const stepX = Math.max(1, Math.floor((x1 - x0) / 40));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 10));
  for (let x = x0; x <= x1; x += stepX) {
    at(x, y0);
    at(x, y1);
  }
  for (let y = y0; y <= y1; y += stepY) {
    at(x0, y);
    at(x1, y);
  }
  return out;
}

/* ---------------- traduzir ---------------- */

async function fetchJson(url, timeoutMs = 9000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await net.fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

/** Tradução gratuita: Google Tradutor (público, sem chave); se falhar, MyMemory. */
async function translateText(text, from, to) {
  if (translateImpl) return translateImpl(text, from, to);
  const q = encodeURIComponent(text);
  try {
    const g = await fetchJson(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=${from}&tl=${to}&dt=t&q=${q}`);
    return T.parseGoogle(g);
  } catch (e1) {
    const src = from === 'auto' ? 'en' : from;
    const m = await fetchJson(`https://api.mymemory.translated.net/get?q=${q}&langpair=${src}|${to}`);
    return T.parseMyMemory(m);
  }
}

async function translateBlocks(blocks, from, to) {
  let detected = null;
  const out = [];
  for (let i = 0; i < blocks.length; i += 4) {
    const chunk = blocks.slice(i, i + 4);
    const done = await Promise.all(
      chunk.map(async (b) => {
        if (!T.isTranslatable(b.text)) return { ...b, translated: b.text };
        const r = await translateText(b.text, from, to);
        if (r.detected && !detected) detected = r.detected;
        return { ...b, translated: r.text };
      })
    );
    out.push(...done);
  }
  return { blocks: out, detected };
}

/* ---------------- resultado na tela ---------------- */

function resultBounds(region) {
  const area = screen.getDisplayMatching(region).workArea;
  const below = region.y - TAG_H < area.y;
  return {
    tagPos: below ? 'below' : 'above',
    bounds: {
      x: region.x,
      y: below ? region.y : region.y - TAG_H,
      width: Math.max(region.width, TAG_MIN_W),
      height: region.height + TAG_H
    }
  };
}

function send(r) {
  if (!alive(r.win)) return;
  const c = cfg();
  const from = r.data.detected || c.from;
  r.win.webContents.send('translate:state', {
    id: r.id,
    ...r.data,
    settings: c,
    fromName: T.LANGS[from] || (from && from !== 'auto' ? from.toUpperCase() : ''),
    toName: T.LANGS[c.to]
  });
}

async function finishSelect(rect) {
  cancelSelect();
  const region = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.max(16, Math.round(rect.width)), height: Math.max(12, Math.round(rect.height)) };
  await new Promise((r) => setTimeout(r, 220)); // a camada escura de marcar some de verdade antes da foto
  let shot;
  try {
    shot = await capture(region);
  } catch (e) {
    shot = null;
  }
  const id = crypto.randomUUID();
  const { bounds, tagPos } = resultBounds(region);
  const win = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  const r = { id, win, region, shot, data: { phase: shot ? 'reading' : 'error', message: shot ? '' : 'não consegui capturar a tela', tagPos, region, blocks: [] } };
  results.set(id, r);
  win.loadFile(path.join(RENDERER, 'translator', 'index.html'), { query: { id } });
  win.once('ready-to-show', () => {
    win.show();
    send(r);
  });
  win.on('closed', () => results.delete(id));
  if (shot) run(r);
  return id;
}

/** Lê o texto e traduz; atualiza a janela a cada etapa. */
async function run(r) {
  const c = cfg();
  try {
    r.data.phase = 'reading';
    send(r);
    const { lines } = await ocr.recognize(r.shot.png, T.ocrLangsFor(c.from));
    const groups = T.groupParagraphs(lines);
    if (!groups.length) {
      r.data.phase = 'empty';
      r.data.message = 'não encontrei texto nesta área';
      return send(r);
    }
    r.data.phase = 'translating';
    send(r);
    const { blocks, detected } = await translateBlocks(groups, c.from, c.to);
    const bitmap = r.shot.image.toBitmap();
    const k = r.shot.toDip;
    r.data.blocks = blocks.map((b) => {
      const colors = T.blockColors(borderPixels(bitmap, r.shot.size, b.bbox));
      return {
        x: b.bbox.x0 * k,
        y: b.bbox.y0 * k,
        w: (b.bbox.x1 - b.bbox.x0) * k,
        h: (b.bbox.y1 - b.bbox.y0) * k,
        lineHeight: b.lineHeight * k,
        lineCount: b.lineCount,
        original: b.text,
        text: b.translated,
        bg: colors.bg,
        fg: colors.fg
      };
    });
    r.data.detected = detected || (c.from !== 'auto' ? c.from : null);
    r.data.phase = 'done';
    r.data.message = '';
    send(r);
    if (c.autoCopy) clipboard.writeText(fullText(r));
  } catch (e) {
    r.data.phase = 'error';
    r.data.message = /fetch|network|ENOTFOUND|abort|HTTP/i.test(String(e && e.message))
      ? 'sem internet ou tradutor indisponível agora'
      : 'não consegui traduzir esta área';
    send(r);
    console.error('Tradutor:', e);
  }
}

function fullText(r) {
  return (r.data.blocks || []).map((b) => b.text).join('\n\n');
}

function copy(id, which = 'translation') {
  const r = results.get(id);
  if (!r) return false;
  const text = which === 'original' ? (r.data.blocks || []).map((b) => b.original).join('\n\n') : fullText(r);
  clipboard.writeText(text);
  return true;
}

/** Traduz a mesma área de novo (o conteúdo da tela pode ter mudado). */
async function retranslate(id) {
  const r = results.get(id);
  if (!r) return;
  if (alive(r.win)) r.win.hide();
  await new Promise((x) => setTimeout(x, 200));
  try {
    r.shot = await capture(r.region);
  } catch {
    r.shot = null;
  }
  if (alive(r.win)) r.win.show();
  if (r.shot) run(r);
}

function closeResult(id) {
  const r = results.get(id);
  if (r && alive(r.win)) r.win.destroy();
  results.delete(id);
}

function closeAll() {
  for (const id of [...results.keys()]) closeResult(id);
}

/* ---------------- configurações ---------------- */

function update(patch) {
  const c = cfg();
  const next = { ...c };
  if (T.LANGS[patch.to] && patch.to !== 'auto') next.to = patch.to;
  if (T.LANGS[patch.from]) next.from = patch.from;
  if (patch.style === 'inplace' || patch.style === 'card') next.style = patch.style;
  if (typeof patch.shortcut === 'boolean') next.shortcut = patch.shortcut;
  if (typeof patch.autoCopy === 'boolean') next.autoCopy = patch.autoCopy;
  store.update({ translator: next });
  applyShortcut();
  for (const r of results.values()) send(r); // estilo muda na hora
  return { settings: next, langs: T.LANGS, shortcutLabel: 'Ctrl+Alt+T', shortcutOk: shortcutOk };
}

let shortcutOk = true;
function applyShortcut() {
  try {
    if (globalShortcut.isRegistered(SHORTCUT)) globalShortcut.unregister(SHORTCUT);
    shortcutOk = true;
    if (cfg().shortcut) shortcutOk = globalShortcut.register(SHORTCUT, () => start());
  } catch {
    shortcutOk = false;
  }
}

function openSettings() {
  if (alive(settingsWin)) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 380,
    height: 560,
    title: 'Tradutor — Configurações',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    alwaysOnTop: true,
    backgroundColor: '#1d1f24',
    show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  settingsWin.setMenu(null);
  settingsWin.setAlwaysOnTop(true, 'screen-saver');
  settingsWin.loadFile(path.join(RENDERER, 'translator-settings', 'index.html'));
  settingsWin.once('ready-to-show', () => settingsWin.show());
  settingsWin.on('closed', () => {
    settingsWin = null;
  });
}

function closeSettings() {
  if (alive(settingsWin)) settingsWin.close();
}

function getSettings() {
  return { settings: cfg(), langs: T.LANGS, shortcutLabel: 'Ctrl+Alt+T', shortcutOk };
}

/** A janela pede o estado quando termina de carregar (não depende do momento do aviso). */
function hello(id) {
  const r = results.get(id);
  if (r) send(r);
}

function reassertTop() {
  for (const r of results.values()) if (alive(r.win) && r.win.isVisible()) r.win.setAlwaysOnTop(true, 'screen-saver');
}

function init() {
  applyShortcut();
}

module.exports = {
  capture,
  init,
  open: start,
  close: closeAll,
  isOpen,
  start,
  cancelSelect,
  finishSelect,
  windowAt,
  copy,
  retranslate,
  closeResult,
  update,
  getSettings,
  openSettings,
  closeSettings,
  reassertTop,
  hello,
  _setTranslateImpl: (fn) => (translateImpl = fn),
  _results: () => results
};
