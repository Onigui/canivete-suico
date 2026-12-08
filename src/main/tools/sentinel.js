'use strict';
/**
 * Ferramenta Sentinela de tela: vigia uma área de qualquer programa e avisa quando ela mudar
 * (ou quando parar de mudar). A área pode acompanhar uma janela: aí a captura é da própria janela,
 * que continua funcionando mesmo com outra janela por cima.
 */
const path = require('path');
const crypto = require('crypto');
const { BrowserWindow, screen, desktopCapturer, Notification } = require('electron');
const store = require('../store');
const watcher = require('../window-watcher');
const P = require('../../shared/postit-logic');
const S = require('../../shared/sentinel-logic');

const PRELOAD = path.join(__dirname, '..', 'preload.js');
const RENDERER = path.join(__dirname, '..', '..', 'renderer');
const BORDER = 3; // moldura em volta da área (fica FORA da área, para não ser capturada)
const TAG_H = 26; // etiqueta com nome, situação e botões
const MIN_SIZE = 12;
const TAG_MIN_W = 250; // a etiqueta precisa caber mesmo em áreas pequenas

const DEFAULTS = {
  mode: 'change', // change | still
  sensitivity: 'media', // alta | media | baixa
  interval: 2, // segundos entre verificações
  stillSeconds: 10,
  afterAlert: 'pause', // pause | continue
  sound: true,
  notify: true
};

const sentinels = new Map(); // id → sentinela
let overlays = [];
let selecting = null; // { replaceId }
let settingsWin = null;
let settingsId = null;
let drag = null;
let counter = 0;

const alive = (w) => w && !w.isDestroyed();
const defaults = () => ({ ...DEFAULTS, ...(store.get().sentinelDefaults || {}) });
const otherWindows = () => (watcher.windows || []).filter((w) => w.pid !== process.pid);

function isOpen() {
  return sentinels.size > 0;
}

/* ---------------- marcar a área ---------------- */

function startSelect(replaceId = null) {
  cancelSelect();
  selecting = { replaceId };
  watcher.acquire('sentinel-select'); // para destacar a janela sob o mouse
  const cursor = screen.getCursorScreenPoint();
  for (const d of screen.getAllDisplays()) {
    const b = d.bounds;
    const w = new BrowserWindow({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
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
    w.setBounds(b); // garante o tamanho certo em monitores com escala diferente
    w.loadFile(path.join(RENDERER, 'sentinel-select', 'index.html'), {
      query: { x: String(b.x), y: String(b.y), w: String(b.width), h: String(b.height) }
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
  if (selecting) watcher.release('sentinel-select');
  selecting = null;
}

/** Janela mais à frente (de outro programa) sob o ponto, para o destaque e o "clique na janela". */
function windowAt(point) {
  const w = S.windowAt(point, otherWindows());
  return w ? { ...w.bounds, label: P.friendlyProcess(w.process) } : null;
}

function finishSelect(rect) {
  const replaceId = selecting && selecting.replaceId;
  cancelSelect();
  const r = {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.max(MIN_SIZE, Math.round(rect.width)),
    height: Math.max(MIN_SIZE, Math.round(rect.height))
  };
  if (replaceId && sentinels.has(replaceId)) {
    const s = sentinels.get(replaceId);
    s.region = r;
    attachToWindow(s, s.followWindow !== false);
    s.status = 'watching';
    layout(s);
    sendConfig(s, { reset: true });
    refreshSettings(s);
    return s;
  }
  return create(r);
}

/* ---------------- criar / posicionar ---------------- */

function create(region) {
  const id = crypto.randomUUID();
  counter++;
  const s = {
    id,
    name: `Sentinela ${counter}`,
    region,
    pin: null,
    followWindow: true,
    settings: defaults(),
    status: 'watching', // watching | paused | alerted | waiting | closed
    alertedAt: null,
    covered: false,
    win: null,
    sourceKey: null
  };
  sentinels.set(id, s);
  attachToWindow(s, true);
  if (s.pin) s.name = `Sentinela · ${P.friendlyProcess(s.pin.process)}`;
  createWindow(s);
  return s;
}

/** Acompanhar a janela onde a área foi marcada (se a área estiver dentro de uma janela). */
function attachToWindow(s, follow) {
  s.followWindow = follow;
  watcher.release('sentinel:' + s.id);
  s.pin = null;
  if (!follow) return;
  const center = { x: s.region.x + s.region.width / 2, y: s.region.y + s.region.height / 2 };
  const w = S.windowAt(center, otherWindows());
  if (!w) return;
  // só se a área estiver (quase) toda dentro da janela
  const b = w.bounds;
  const inside = s.region.x >= b.x - 4 && s.region.y >= b.y - 4 && s.region.x + s.region.width <= b.x + b.width + 4 && s.region.y + s.region.height <= b.y + b.height + 4;
  if (!inside) return;
  s.pin = { hwnd: w.hwnd, process: w.process, title: w.title, offsetX: s.region.x - b.x, offsetY: s.region.y - b.y, bounds: { ...b } };
  watcher.acquire('sentinel:' + s.id);
}

function frameBounds(s) {
  const r = s.region;
  const area = screen.getDisplayMatching(r).workArea;
  const below = r.y - BORDER - TAG_H < area.y; // sem espaço em cima: etiqueta embaixo
  s.tagPos = below ? 'below' : 'above';
  return {
    x: r.x - BORDER,
    y: below ? r.y - BORDER : r.y - BORDER - TAG_H,
    width: Math.max(r.width + BORDER * 2, TAG_MIN_W),
    height: r.height + BORDER * 2 + TAG_H
  };
}

function createWindow(s) {
  const b = frameBounds(s);
  const win = new BrowserWindow({
    ...b,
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
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false // continua vigiando mesmo escondida
    }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true }); // só a etiqueta recebe o mouse
  win.loadFile(path.join(RENDERER, 'sentinel', 'index.html'), { query: { id: s.id } });
  win.once('ready-to-show', () => {
    win.showInactive();
    sendConfig(s, { reset: true });
  });
  win.on('closed', () => {
    if (sentinels.get(s.id) === s) remove(s.id);
  });
  s.win = win;
}

function layout(s) {
  if (!alive(s.win)) return;
  const b = frameBounds(s);
  const cur = s.win.getBounds();
  if (cur.x !== b.x || cur.y !== b.y || cur.width !== b.width || cur.height !== b.height) s.win.setBounds(b);
  const hide = s.status === 'waiting' || s.covered;
  if (hide && s.win.isVisible()) s.win.hide();
  if (!hide && !s.win.isVisible()) s.win.showInactive();
}

/** Área um pouco menor que a marcada: a borda nunca entra na comparação. */
function inner(r) {
  const k = Math.min(3, Math.floor(Math.min(r.width, r.height) / 4));
  return { x: r.x + k, y: r.y + k, width: r.width - 2 * k, height: r.height - 2 * k };
}

/** De onde capturar: a própria janela (se acompanha uma) ou a tela inteira do monitor. */
async function captureSource(s) {
  if (s.pin && !s.windowCaptureFailed) {
    return { sourceId: `window:${s.pin.hwnd}:0`, crop: S.cropRatios(inner(s.region), s.pin.bounds), kind: 'window' };
  }
  const display = screen.getDisplayMatching(s.region);
  let sourceId = null;
  try {
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
    const src = sources.find((x) => String(x.display_id) === String(display.id)) || (sources.length === 1 ? sources[0] : null);
    sourceId = src ? src.id : null;
  } catch {
    sourceId = null;
  }
  return { sourceId, crop: S.cropRatios(inner(s.region), display.bounds), kind: 'screen' };
}

function view(s) {
  return {
    id: s.id,
    name: s.name,
    settings: s.settings,
    status: s.status,
    alertedAt: s.alertedAt,
    tagPos: s.tagPos,
    region: s.region,
    followWindow: s.followWindow,
    pinLabel: s.pin ? P.friendlyProcess(s.pin.process) : null,
    pinTitle: s.pin ? s.pin.title : null
  };
}

async function sendConfig(s, { reset = false } = {}) {
  if (!alive(s.win)) return;
  const src = await captureSource(s);
  const key = src.sourceId + '|' + JSON.stringify(src.crop);
  if (key !== s.sourceKey) reset = true; // área ou janela mudou: nova referência
  s.sourceKey = key;
  s.win.webContents.send('sentinel:config', { ...view(s), ...src, reset });
}

/* ---------------- acompanhar a janela ---------------- */

watcher.on('snapshot', ({ windows }) => {
  for (const s of sentinels.values()) {
    if (!s.pin) continue;
    const w = windows.find((x) => x.hwnd === s.pin.hwnd);
    if (!w) {
      if (s.status !== 'closed') windowClosed(s);
      continue;
    }
    const was = s.status;
    if (w.minimized) {
      if (s.status === 'watching') s.status = 'waiting';
    } else if (s.status === 'waiting') s.status = 'watching';
    const moved = w.bounds.x !== s.pin.bounds.x || w.bounds.y !== s.pin.bounds.y;
    const resized = w.bounds.width !== s.pin.bounds.width || w.bounds.height !== s.pin.bounds.height;
    if (!w.minimized && (moved || resized)) {
      s.pin.bounds = { ...w.bounds };
      s.region = { ...s.region, x: w.bounds.x + s.pin.offsetX, y: w.bounds.y + s.pin.offsetY };
    }
    // moldura some quando outra janela cobre a área (a captura da janela continua funcionando)
    s.covered = !w.minimized && P.isCovered(s.region, w, windows.filter((x) => x.pid !== process.pid));
    if (!drag || drag.id !== s.id) layout(s);
    if (resized || was !== s.status) sendConfig(s, { reset: resized || was === 'waiting' });
  }
});

function windowClosed(s) {
  const wasWatching = s.status === 'watching' || s.status === 'waiting';
  s.status = 'closed';
  s.covered = false;
  layout(s);
  sendConfig(s);
  refreshSettings(s);
  if (wasWatching) notify(s, 'A janela vigiada foi fechada.');
}

/* ---------------- aviso ---------------- */

function notify(s, body) {
  if (!s.settings.notify || !Notification.isSupported()) return;
  const n = new Notification({ title: `👁 ${s.name}`, body, silent: true }); // o som é o da própria sentinela
  n.on('click', () => {
    if (alive(s.win)) {
      s.covered = false;
      layout(s);
      s.win.webContents.send('sentinel:flash');
    }
  });
  n.show();
}

function onAlert(id, info = {}) {
  const s = sentinels.get(id);
  if (!s || s.status !== 'watching') return;
  s.alertedAt = new Date().toISOString();
  const what = s.settings.mode === 'still' ? 'A área parou de mudar.' : 'A área mudou.';
  if (s.settings.afterAlert === 'pause') s.status = 'alerted';
  s.covered = false; // mostra a moldura piscando mesmo se estava coberta
  layout(s);
  sendConfig(s, { reset: s.settings.afterAlert !== 'pause' });
  notify(s, `${what} ${info.changed ? `(${Math.round(info.changed * 1000) / 10}% diferente)` : ''}`.trim());
  refreshSettings(s);
}

/** O mouse em cima da área atrapalha a comparação (a seta aparece na captura): pula essa verificação. */
function canSample(id) {
  const s = sentinels.get(id);
  if (!s) return { ok: false };
  if (s.status !== 'watching') return { ok: false, reason: s.status };
  const c = screen.getCursorScreenPoint();
  const r = s.region;
  const inside = c.x >= r.x - 8 && c.y >= r.y - 8 && c.x <= r.x + r.width + 8 && c.y <= r.y + r.height + 8;
  return inside ? { ok: false, reason: 'cursor' } : { ok: true };
}

/* ---------------- ações ---------------- */

function toggle(id) {
  const s = sentinels.get(id);
  if (!s) return null;
  if (s.status === 'watching' || s.status === 'waiting') s.status = 'paused';
  else if (s.status !== 'closed') {
    s.status = 'watching';
    s.alertedAt = null;
  }
  layout(s);
  sendConfig(s, { reset: true });
  refreshSettings(s);
  return view(s);
}

function remove(id) {
  const s = sentinels.get(id);
  if (!s) return;
  sentinels.delete(id);
  watcher.release('sentinel:' + id);
  if (alive(s.win)) s.win.destroy();
  if (settingsId === id) closeSettings();
}

function closeAll() {
  for (const id of [...sentinels.keys()]) remove(id);
}

function update(id, patch) {
  const s = sentinels.get(id);
  if (!s) return null;
  if (typeof patch.name === 'string') s.name = patch.name.trim().slice(0, 60) || s.name;
  const st = s.settings;
  if (patch.mode === 'change' || patch.mode === 'still') st.mode = patch.mode;
  if (['alta', 'media', 'baixa'].includes(patch.sensitivity)) st.sensitivity = patch.sensitivity;
  if ([1, 2, 5, 10, 30, 60].includes(patch.interval)) st.interval = patch.interval;
  if (typeof patch.stillSeconds === 'number') st.stillSeconds = Math.min(600, Math.max(3, Math.round(patch.stillSeconds)));
  if (patch.afterAlert === 'pause' || patch.afterAlert === 'continue') st.afterAlert = patch.afterAlert;
  if (typeof patch.sound === 'boolean') st.sound = patch.sound;
  if (typeof patch.notify === 'boolean') st.notify = patch.notify;
  if (typeof patch.followWindow === 'boolean' && patch.followWindow !== s.followWindow) {
    attachToWindow(s, patch.followWindow);
    if (s.status === 'closed' || s.status === 'waiting') s.status = 'watching';
  }
  // novas sentinelas já nascem com as últimas opções escolhidas
  store.update({ sentinelDefaults: { ...st } });
  layout(s);
  sendConfig(s, { reset: true });
  refreshSettings(s);
  return view(s);
}

/* ---------------- arrastar pela etiqueta ---------------- */

function dragStart(id) {
  const s = sentinels.get(id);
  if (!s || !alive(s.win)) return;
  const c = screen.getCursorScreenPoint();
  drag = { id, cx: c.x, cy: c.y, rx: s.region.x, ry: s.region.y, moved: false };
  drag.timer = setInterval(dragMove, 16);
}
function dragMove() {
  if (!drag) return;
  const s = sentinels.get(drag.id);
  if (!s) return dragEnd();
  const c = screen.getCursorScreenPoint();
  const dx = c.x - drag.cx;
  const dy = c.y - drag.cy;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return;
  drag.moved = true;
  s.region = { ...s.region, x: drag.rx + dx, y: drag.ry + dy };
  layout(s);
}
function dragEnd() {
  if (!drag) return;
  clearInterval(drag.timer);
  dragMove();
  const s = sentinels.get(drag.id);
  const moved = drag.moved;
  drag = null;
  if (!s || !moved) return;
  if (s.pin) {
    s.pin.offsetX = s.region.x - s.pin.bounds.x;
    s.pin.offsetY = s.region.y - s.pin.bounds.y;
  }
  sendConfig(s, { reset: true });
}

/* ---------------- configurações ---------------- */

function openSettings(id) {
  const s = sentinels.get(id);
  if (!s) return;
  if (alive(settingsWin)) {
    if (settingsId === id) {
      settingsWin.show();
      settingsWin.focus();
      return;
    }
    settingsWin.destroy();
  }
  settingsId = id;
  const fb = alive(s.win) ? s.win.getBounds() : s.region;
  const area = screen.getDisplayMatching(fb).workArea;
  let x = fb.x + fb.width + 12;
  if (x + 400 > area.x + area.width) x = Math.max(area.x, fb.x - 412);
  const y = Math.min(Math.max(area.y, fb.y), area.y + area.height - 600);
  settingsWin = new BrowserWindow({
    width: 400,
    height: 600,
    x,
    y,
    title: 'Sentinela — Configurações',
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
  settingsWin.loadFile(path.join(RENDERER, 'sentinel-settings', 'index.html'), { query: { id } });
  settingsWin.once('ready-to-show', () => settingsWin.show());
  settingsWin.on('closed', () => {
    settingsWin = null;
    settingsId = null;
  });
}

function refreshSettings(s) {
  if (alive(settingsWin) && settingsId === s.id) settingsWin.webContents.send('sentinel:state', view(s));
}

function closeSettings() {
  if (alive(settingsWin)) settingsWin.close();
}

function setHover(id, v) {
  const s = sentinels.get(id);
  if (s && alive(s.win)) s.win.setIgnoreMouseEvents(!v, { forward: true });
}

/** Captura da janela não funcionou neste PC: passa a capturar a tela (a área continua acompanhando a janela). */
function captureFailed(id) {
  const s = sentinels.get(id);
  if (!s || !s.pin || s.windowCaptureFailed) return;
  s.windowCaptureFailed = true;
  sendConfig(s, { reset: true });
}

function get(id) {
  const s = sentinels.get(id);
  return s ? view(s) : null;
}

function reassertTop() {
  for (const s of sentinels.values()) if (alive(s.win) && s.win.isVisible()) s.win.setAlwaysOnTop(true, 'screen-saver');
}

module.exports = {
  open: () => startSelect(),
  close: closeAll,
  isOpen,
  startSelect,
  cancelSelect,
  finishSelect,
  windowAt,
  canSample,
  onAlert,
  captureFailed,
  toggle,
  remove,
  update,
  get,
  dragStart,
  dragEnd,
  setHover,
  openSettings,
  closeSettings,
  reassertTop,
  _all: () => sentinels
};
