'use strict';
/**
 * Ferramenta Post-it: notas sempre por cima, que podem ser fixadas num programa/janela/site/arquivo
 * (só aparecem quando ele está em uso e acompanham a janela) ou aparecer num horário.
 */
const path = require('path');
const crypto = require('crypto');
const { BrowserWindow, screen, shell } = require('electron');
const store = require('../store');
const watcher = require('../window-watcher');
const P = require('../../shared/postit-logic');

const PRELOAD = path.join(__dirname, '..', 'preload.js');
const RENDERER = path.join(__dirname, '..', '..', 'renderer');
const MIN_W = 160;
const MIN_H = 110;
const MAX_W = 1000;
const MAX_H = 1000;
const PICK_TIMEOUT_MS = 20000;

const windows = new Map(); // id → BrowserWindow
let settingsWin = null;
let settingsNoteId = null;
let lastExternal = null; // última janela em primeiro plano que não é do canivete
let openWindows = []; // todas as janelas abertas (de outros programas)
const targets = new Map(); // id da nota → janela que ela está acompanhando agora
const lastHwnd = new Map(); // id da nota → última janela acompanhada (estabilidade)
let resize = null;
const picking = new Map(); // id → timeout

/* ---------------- dados ---------------- */

function notes() {
  return store.get().postits;
}
function find(id) {
  return notes().find((n) => n.id === id);
}
function save() {
  store.save();
}
function isOpen() {
  return [...windows.values()].some((w) => !w.isDestroyed() && w.isVisible());
}

/* ---------------- visibilidade ---------------- */

function pinActive(note) {
  return !!targets.get(note.id);
}

/** Recalcula qual janela cada nota fixada acompanha. */
function updateTarget(note) {
  const t = note.pin ? P.chooseTarget(note.pin, openWindows, lastExternal, lastHwnd.get(note.id)) : null;
  if (t) {
    targets.set(note.id, t);
    lastHwnd.set(note.id, t.hwnd);
  } else targets.delete(note.id);
  return t;
}

function shouldShow(note) {
  if (note.hidden) return false;
  if (picking.has(note.id)) return true;
  if (note.pin) return pinActive(note);
  return true;
}

function targetPosition(note) {
  const t = targets.get(note.id);
  if (!note.pin || !t) return { x: note.x, y: note.y };
  const b = t.bounds;
  return { x: Math.round(b.x + note.pin.offsetX), y: Math.round(b.y + note.pin.offsetY) };
}

function createWindow(note) {
  const win = new BrowserWindow({
    x: note.x,
    y: note.y,
    width: note.width,
    height: note.height,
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
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(RENDERER, 'postit', 'index.html'), { query: { id: note.id } });
  win.on('moved', () => onMoved(note.id));
  win.on('closed', () => windows.delete(note.id));
  windows.set(note.id, win);
  return win;
}

/** Aplica o estado de uma nota à sua janela (mostrar, esconder, posicionar). */
function sync(note, { focus = false } = {}) {
  let win = windows.get(note.id);
  if (!shouldShow(note)) {
    if (win && !win.isDestroyed()) {
      if (note.hidden) win.destroy(); // guardada: libera memória
      else win.hide(); // fixada, programa fora de uso: só esconde
    }
    return;
  }
  if (!win || win.isDestroyed()) {
    win = createWindow(note);
    win.once('ready-to-show', () => {
      if (!shouldShow(note)) return;
      place(note, win);
      focus ? win.show() : win.showInactive();
    });
    return;
  }
  place(note, win);
  if (!win.isVisible()) win.showInactive();
  if (focus) win.focus();
  win.setAlwaysOnTop(true, 'screen-saver');
}

function place(note, win) {
  const pos = targetPosition(note);
  const b = win.getBounds();
  if (b.x !== pos.x || b.y !== pos.y || b.width !== note.width || b.height !== note.height) {
    win.setBounds({ x: pos.x, y: pos.y, width: note.width, height: note.height });
  }
}

function syncAll() {
  for (const n of notes()) sync(n);
  updateWatcher();
}

/** Liga o vigia só se houver nota fixada (ou escolhendo janela). */
function updateWatcher() {
  for (const n of notes()) {
    if (n.pin && !n.hidden) watcher.acquire('pin:' + n.id);
    else watcher.release('pin:' + n.id);
  }
}

function sendState(note) {
  const win = windows.get(note.id);
  if (win && !win.isDestroyed()) win.webContents.send('postit:state', noteView(note));
  if (settingsWin && !settingsWin.isDestroyed() && settingsNoteId === note.id) {
    settingsWin.webContents.send('postit:state', noteView(note));
  }
}

function noteView(note) {
  const next = note.schedule ? P.nextOccurrence(note.schedule) : null;
  return {
    ...note,
    picking: picking.has(note.id),
    pinLabel: note.pin ? (note.pin.mode === 'title' && note.pin.match ? `${P.friendlyProcess(note.pin.process)}: ${note.pin.match}` : P.friendlyProcess(note.pin.process)) : null,
    nextAt: next ? next.toISOString() : null
  };
}

/* ---------------- janela em primeiro plano ---------------- */

watcher.on('foreground', (fg) => {
  if (fg.pid === process.pid) return; // clicou numa nota/janela do próprio canivete: não muda nada
  lastExternal = fg;
  // escolhendo janela para fixar?
  for (const [id] of picking) {
    if (P.isPickable(fg, process.pid)) finishPick(id, fg);
  }
});

// Foto de todas as janelas abertas: cada nota fixada aparece se a janela dela estiver aberta
// (em qualquer monitor) e some só quando ela é minimizada ou fechada.
watcher.on('snapshot', ({ windows }) => {
  openWindows = windows.filter((w) => w.pid !== process.pid);
  for (const n of notes()) {
    if (!n.pin) continue;
    updateTarget(n);
    sync(n);
  }
});

/* ---------------- ações ---------------- */

function cascadePosition(width, height) {
  const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const k = notes().filter((n) => !n.hidden && !n.pin).length % 6;
  return {
    x: Math.round(a.x + a.width / 2 - width / 2 + k * 28),
    y: Math.round(a.y + a.height / 3 - height / 2 + k * 28)
  };
}

function create(from) {
  const d = store.get().postitDefaults;
  const base = from || d;
  const width = base.width || d.width;
  const height = base.height || d.height;
  let pos = cascadePosition(width, height);
  if (from) pos = { x: from.x + 28, y: from.y + 28 };
  const note = {
    id: crypto.randomUUID(),
    text: '',
    color: base.color || d.color,
    width,
    height,
    fontSize: base.fontSize || d.fontSize,
    font: base.font || d.font,
    opacity: base.opacity || d.opacity,
    x: pos.x,
    y: pos.y,
    hidden: false,
    pin: null,
    schedule: null,
    createdAt: new Date().toISOString()
  };
  notes().push(note);
  save();
  sync(note, { focus: true });
  return note;
}

/** Clique no raio do sol: mostra as notas guardadas; se nenhuma aparecer, cria uma nova. */
function open() {
  let shown = 0;
  for (const n of notes()) {
    n.hidden = false;
    if (shouldShow(n)) shown++;
  }
  save();
  syncAll();
  if (shown === 0) create();
}

function close() {
  for (const n of notes()) n.hidden = true;
  save();
  syncAll();
}

function hide(id) {
  const n = find(id);
  if (!n) return;
  n.hidden = true;
  cancelPick(id);
  save();
  sync(n);
  updateWatcher();
  if (settingsNoteId === id) closeSettings();
}

function remove(id) {
  const list = notes();
  const i = list.findIndex((n) => n.id === id);
  if (i < 0) return;
  cancelPick(id);
  watcher.release('pin:' + id);
  targets.delete(id);
  lastHwnd.delete(id);
  const win = windows.get(id);
  if (win && !win.isDestroyed()) win.destroy();
  list.splice(i, 1);
  save();
  if (settingsNoteId === id) closeSettings();
}

function setText(id, text) {
  const n = find(id);
  if (!n) return;
  n.text = String(text).slice(0, 20000);
  save();
}

function update(id, patch) {
  const n = find(id);
  if (!n) return null;
  if (typeof patch.color === 'string' && /^#[0-9a-f]{6}$/i.test(patch.color)) n.color = patch.color;
  if (typeof patch.fontSize === 'number') n.fontSize = Math.min(48, Math.max(10, Math.round(patch.fontSize)));
  if (['Segoe Print', 'Segoe UI', 'Consolas', 'Comic Sans MS', 'Georgia'].includes(patch.font)) n.font = patch.font;
  if (typeof patch.opacity === 'number') n.opacity = Math.min(1, Math.max(0.35, patch.opacity));
  if (typeof patch.width === 'number') n.width = Math.min(MAX_W, Math.max(MIN_W, Math.round(patch.width)));
  if (typeof patch.height === 'number') n.height = Math.min(MAX_H, Math.max(MIN_H, Math.round(patch.height)));
  if (patch.pinMode === 'program' || patch.pinMode === 'title') {
    if (n.pin) n.pin.mode = patch.pinMode;
  }
  if (typeof patch.pinMatch === 'string' && n.pin) n.pin.match = patch.pinMatch.slice(0, 200);
  if (n.pin && ('pinMode' in patch || 'pinMatch' in patch)) updateTarget(n);
  if ('schedule' in patch) {
    const s = patch.schedule;
    if (!s) {
      if (n.schedule) n.hidden = false; // removeu o lembrete: a nota volta a aparecer
      n.schedule = null;
    }
    else if (P.parseTime(s.time) && ['once', 'daily', 'weekdays'].includes(s.repeat)) {
      // "lastFired = agora" evita disparar na hora por uma ocorrência que já passou hoje
      n.schedule = { time: s.time, repeat: s.repeat, date: s.repeat === 'once' ? s.date || null : null, lastFired: new Date().toISOString() };
      n.hidden = true; // fica guardada até o horário
    }
  }
  if (patch.saveAsDefault) {
    store.update({ postitDefaults: { color: n.color, width: n.width, height: n.height, fontSize: n.fontSize, font: n.font, opacity: n.opacity } });
  }
  save();
  sync(n);
  updateWatcher();
  sendState(n);
  return noteView(n);
}

function onMoved(id) {
  const n = find(id);
  const win = windows.get(id);
  if (!n || !win || win.isDestroyed()) return;
  const b = win.getBounds();
  const t = targets.get(id);
  if (n.pin && t) {
    n.pin.offsetX = b.x - t.bounds.x;
    n.pin.offsetY = b.y - t.bounds.y;
  } else {
    n.x = b.x;
    n.y = b.y;
  }
  save();
}

/* ---------------- tamanho (alça no canto) ---------------- */

function resizeStart(id) {
  const win = windows.get(id);
  if (!win) return;
  const b = win.getBounds();
  const c = screen.getCursorScreenPoint();
  resize = { id, w: b.width, h: b.height, cx: c.x, cy: c.y };
  resize.timer = setInterval(resizeMove, 16);
}
function resizeMove() {
  if (!resize) return;
  const n = find(resize.id);
  const win = windows.get(resize.id);
  if (!n || !win || win.isDestroyed()) return resizeEnd();
  const c = screen.getCursorScreenPoint();
  n.width = Math.min(MAX_W, Math.max(MIN_W, resize.w + c.x - resize.cx));
  n.height = Math.min(MAX_H, Math.max(MIN_H, resize.h + c.y - resize.cy));
  const b = win.getBounds();
  win.setBounds({ x: b.x, y: b.y, width: n.width, height: n.height });
}
function resizeEnd() {
  if (!resize) return;
  clearInterval(resize.timer);
  resizeMove();
  const n = find(resize.id);
  resize = null;
  save();
  if (n) sendState(n);
}

/* ---------------- fixar em programa/janela ---------------- */

function startPick(id) {
  const n = find(id);
  if (!n) return;
  cancelPick(id);
  picking.set(id, setTimeout(() => cancelPick(id), PICK_TIMEOUT_MS));
  watcher.acquire('pick:' + id);
  sendState(n);
}

function cancelPick(id) {
  const t = picking.get(id);
  if (!t) return;
  clearTimeout(t);
  picking.delete(id);
  watcher.release('pick:' + id);
  const n = find(id);
  if (n) sendState(n);
}

function finishPick(id, fg) {
  const n = find(id);
  clearTimeout(picking.get(id));
  picking.delete(id);
  watcher.release('pick:' + id);
  if (!n) return;
  // coloca a nota no canto superior direito da janela escolhida
  const b = fg.bounds;
  n.pin = {
    process: fg.process,
    // apps da Microsoft Store compartilham o mesmo processo: aí o título é o que identifica o app
    mode: fg.process === 'applicationframehost' ? 'title' : 'program',
    match: fg.process === 'applicationframehost' ? fg.title : P.suggestTitleMatch(fg.title),
    sampleTitle: fg.title,
    offsetX: Math.max(8, b.width - n.width - 24),
    offsetY: 56
  };
  n.hidden = false;
  save();
  lastExternal = fg;
  targets.set(id, fg);
  lastHwnd.set(id, fg.hwnd);
  updateWatcher();
  sync(n);
  sendState(n);
}

function unpin(id) {
  const n = find(id);
  if (!n) return null;
  const win = windows.get(id);
  if (win && !win.isDestroyed() && win.isVisible()) {
    const b = win.getBounds();
    n.x = b.x;
    n.y = b.y;
  }
  n.pin = null;
  targets.delete(id);
  lastHwnd.delete(id);
  save();
  updateWatcher();
  sync(n);
  sendState(n);
  return noteView(n);
}

/* ---------------- lembrete por horário ---------------- */

function tickSchedules() {
  const now = new Date();
  for (const n of notes()) {
    if (!n.schedule || !P.isDue(n.schedule, now)) continue;
    n.schedule.lastFired = now.toISOString();
    n.hidden = false;
    save();
    sync(n, { focus: false });
    updateWatcher();
    shell.beep();
    setTimeout(() => {
      const win = windows.get(n.id);
      if (win && !win.isDestroyed()) win.webContents.send('postit:flash');
    }, 600);
  }
}

/* ---------------- configurações ---------------- */

function openSettings(id) {
  const n = find(id);
  if (!n) return;
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (settingsNoteId === id) {
      settingsWin.show();
      settingsWin.focus();
      return;
    }
    settingsWin.destroy();
  }
  settingsNoteId = id;
  const noteWin = windows.get(id);
  let x;
  let y;
  if (noteWin && !noteWin.isDestroyed()) {
    const b = noteWin.getBounds();
    const area = screen.getDisplayMatching(b).workArea;
    x = b.x + b.width + 12;
    if (x + 420 > area.x + area.width) x = Math.max(area.x, b.x - 432);
    y = Math.min(Math.max(area.y, b.y), area.y + area.height - 600);
  }
  settingsWin = new BrowserWindow({
    width: 420,
    height: 600,
    x,
    y,
    title: 'Post-it — Configurações',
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
  settingsWin.loadFile(path.join(RENDERER, 'postit-settings', 'index.html'), { query: { id } });
  settingsWin.once('ready-to-show', () => settingsWin.show());
  settingsWin.on('closed', () => {
    settingsWin = null;
    settingsNoteId = null;
  });
}

function closeSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
}

function get(id) {
  const n = find(id);
  return n ? noteView(n) : null;
}

function reassertTop() {
  for (const w of windows.values()) if (!w.isDestroyed() && w.isVisible()) w.setAlwaysOnTop(true, 'screen-saver');
}

/** Chamado ao iniciar o app: restaura notas visíveis e liga o lembrete. */
function init() {
  for (const n of notes()) sync(n);
  updateWatcher();
  setInterval(tickSchedules, 15000);
  setTimeout(tickSchedules, 3000);
}

module.exports = {
  init,
  open,
  close,
  isOpen,
  create: (fromId) => create(fromId ? find(fromId) : null),
  hide,
  remove,
  get,
  setText,
  update,
  resizeStart,
  resizeEnd,
  startPick,
  cancelPick,
  unpin,
  openSettings,
  closeSettings,
  reassertTop
};
