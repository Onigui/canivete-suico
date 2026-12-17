'use strict';
/**
 * Marcar uma área da tela e ler o texto dela (OCR). Usado pelo "pegar da tela" do Preenchedor.
 * Reaproveita a sobreposição da Sentinela/Tradutor (modo "pick") e a captura e o OCR do Tradutor.
 */
const path = require('path');
const { BrowserWindow, screen } = require('electron');
const watcher = require('./window-watcher');
const S = require('../shared/sentinel-logic');
const P = require('../shared/postit-logic');

const PRELOAD = path.join(__dirname, 'preload.js');
const RENDERER = path.join(__dirname, '..', 'renderer');
let overlays = [];
let pending = null; // { resolve }
const alive = (w) => w && !w.isDestroyed();

function close() {
  for (const w of overlays) if (alive(w)) w.destroy();
  overlays = [];
  watcher.release('screen-pick');
}

/** Abre a marcação em todos os monitores. Resolve com a área { x, y, width, height } ou null (Esc). */
function pickRegion(hint) {
  if (pending) finish(null);
  watcher.acquire('screen-pick');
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
      query: { x: String(b.x), y: String(b.y), w: String(b.width), h: String(b.height), mode: 'pick', hint: hint || '' }
    });
    const under = cursor.x >= b.x && cursor.y >= b.y && cursor.x < b.x + b.width && cursor.y < b.y + b.height;
    w.once('ready-to-show', () => {
      w.showInactive();
      if (under) w.focus();
    });
    overlays.push(w);
  }
  return new Promise((resolve) => (pending = { resolve }));
}

function finish(region) {
  const p = pending;
  pending = null;
  close();
  if (p) p.resolve(region);
}

function windowAt(point) {
  const w = S.windowAt(point, (watcher.windows || []).filter((x) => x.pid !== process.pid));
  return w ? { ...w.bounds, label: P.friendlyProcess(w.process) } : null;
}

/** Foto da área + texto lido (português e inglês). */
async function readRegion(region) {
  const shot = await require('./tools/translator').capture(region);
  const r = await require('./ocr').recognize(shot.png, ['por', 'eng']);
  // linhas na ordem de leitura, juntas como texto
  const text = r.lines.length ? r.lines.map((l) => l.text).join('\n') : r.text;
  return { text, lines: r.lines.map((l) => l.text) };
}

/** Marca e lê. Resolve com { text, lines } ou null se cancelou. */
async function pickText(hint) {
  const region = await pickRegion(hint);
  if (!region || region.width < 4 || region.height < 4) return null;
  await new Promise((r) => setTimeout(r, 120)); // a sobreposição sumir antes da foto
  return readRegion(region);
}

module.exports = { pickRegion, pickText, readRegion, finish, windowAt, isPicking: () => !!pending };
