'use strict';
/**
 * Ferramenta Post-it: notas sempre por cima, que podem ser fixadas num programa, site, página,
 * pasta ou janela (aparecem enquanto ela estiver aberta e acompanham a janela) ou aparecer num horário.
 *
 * Ciclo de vida de uma nota (campo status):
 *   screen → na tela   |   stored → guardada na Central   |   trash → na Lixeira (30 dias)
 * O ✕ guarda (não apaga). Excluir manda para a Lixeira, com "Desfazer". Apagar de vez só na Lixeira.
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { app, BrowserWindow, screen, shell, dialog } = require('electron');
const store = require('../store');
const ns = require('../notes-store');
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
let centralWin = null;
let lastExternal = null; // última janela em primeiro plano que não é do canivete
let openWindows = []; // todas as janelas abertas (de outros programas)
const targets = new Map(); // id da nota → janela que ela está acompanhando agora
const lastHwnd = new Map(); // id da nota → última janela acompanhada (estabilidade)
let resize = null;
const picking = new Map(); // id → timeout
const covered = new Set(); // notas fixadas cuja janela está coberta por outra janela
const dragging = new Map(); // id → timer: enquanto o usuário arrasta, o programa não mexe na nota

/* ---------------- dados ---------------- */

const notes = () => ns.all();
const find = (id) => ns.find(id);
const alive = (w) => w && !w.isDestroyed();

function changed(note, { touch = true } = {}) {
  if (note && touch) ns.touch(note);
  ns.save();
  if (note) sendState(note);
  refreshCentral();
}

function isOpen() {
  return [...windows.values()].some((w) => alive(w) && w.isVisible());
}

/* ---------------- visibilidade ---------------- */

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
  if (note.status !== 'screen') return false;
  if (picking.has(note.id) || dragging.has(note.id)) return true;
  if (note.pin) return !!targets.get(note.id) && !covered.has(note.id);
  return true;
}

/** Atualiza se a janela da nota fixada está coberta por outra janela na frente dela. */
function updateCovered(note) {
  const t = targets.get(note.id);
  if (!t || !note.pin) {
    covered.delete(note.id);
    return;
  }
  const rect = { x: t.bounds.x + note.pin.offsetX, y: t.bounds.y + note.pin.offsetY, width: note.width, height: note.height };
  if (P.isCovered(rect, t, openWindows)) covered.add(note.id);
  else covered.delete(note.id);
}

/** Arrastar começou: o programa para de reposicionar a nota até o usuário soltar. */
function markDragging(id) {
  clearTimeout(dragging.get(id));
  dragging.set(id, setTimeout(() => dragging.delete(id), 1500)); // segurança caso o "soltou" se perca
}

function targetPosition(note) {
  const t = targets.get(note.id);
  if (!note.pin || !t) return { x: note.x, y: note.y };
  return { x: Math.round(t.bounds.x + note.pin.offsetX), y: Math.round(t.bounds.y + note.pin.offsetY) };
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
  win.webContents.on('context-menu', (_e, params) => contextMenu(win, params));
  win.on('will-move', () => markDragging(note.id));
  win.on('move', () => {
    if (dragging.has(note.id)) markDragging(note.id); // arraste longo: continua protegido
  });
  win.on('moved', () => onMoved(note.id));
  win.on('closed', () => windows.delete(note.id));
  windows.set(note.id, win);
  return win;
}

/** Aplica o estado de uma nota à sua janela (mostrar, esconder, posicionar). */
function sync(note, { focus = false } = {}) {
  let win = windows.get(note.id);
  if (dragging.has(note.id) && alive(win)) return; // não briga com o arraste do usuário
  if (!shouldShow(note)) {
    if (alive(win)) {
      if (note.status !== 'screen') win.destroy(); // guardada/lixeira: libera memória
      else win.hide(); // fixada, janela minimizada/fechada: só esconde
    }
    return;
  }
  if (!alive(win)) {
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

/** Liga o vigia de janelas só se houver nota fixada na tela (ou escolhendo janela). */
function updateWatcher() {
  for (const n of notes()) {
    if (n.pin && n.status === 'screen') watcher.acquire('pin:' + n.id);
    else watcher.release('pin:' + n.id);
  }
}

function syncAll() {
  for (const n of notes()) {
    if (n.pin) updateTarget(n);
    sync(n);
  }
  updateWatcher();
}

function pinLabel(pin) {
  if (!pin) return null;
  const app = P.friendlyProcess(pin.process);
  switch (pin.mode) {
    case 'address': {
      const a = String(pin.address || '');
      if (pin.kind === 'folder') return `Pasta · ${a.split('\\').pop() || a}`;
      const short = P.normalizeAddress(a);
      return `${app} · ${short.length > 30 ? short.slice(0, 29) + '…' : short}`;
    }
    case 'title':
      return pin.match ? `${app}: ${pin.match}` : app;
    default:
      return app;
  }
}

function noteView(note) {
  const next = note.schedule ? P.nextOccurrence(note.schedule) : null;
  return {
    ...note,
    picking: picking.has(note.id),
    pinLabel: pinLabel(note.pin),
    highlightAuto: P.pickHighlight(note.color, note.lastHighlight),
    nextAt: next ? next.toISOString() : null
  };
}

function sendState(note) {
  const win = windows.get(note.id);
  if (alive(win)) win.webContents.send('postit:state', noteView(note));
  if (alive(settingsWin) && settingsNoteId === note.id) settingsWin.webContents.send('postit:state', noteView(note));
}

/* ---------------- janelas abertas ---------------- */

watcher.on('foreground', (fg) => {
  if (fg.pid === process.pid) return; // clicou numa nota/janela do próprio canivete: não muda nada
  lastExternal = fg;
  for (const [id] of picking) {
    if (P.isPickable(fg, process.pid)) finishPick(id, fg);
  }
});

// Foto de todas as janelas abertas: cada nota fixada aparece se a janela dela estiver aberta
// (em qualquer monitor) e some só quando ela é minimizada ou fechada.
watcher.on('snapshot', ({ windows: list }) => {
  openWindows = list.filter((w) => w.pid !== process.pid);
  for (const n of notes()) {
    if (!n.pin || n.status !== 'screen') continue;
    updateTarget(n);
    updateCovered(n);
    sync(n);
  }
});

/* ---------------- criar / guardar / mostrar ---------------- */

function cascadePosition(width, height) {
  const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const k = notes().filter((n) => n.status === 'screen' && !n.pin).length % 6;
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
  if (from && from.status === 'screen' && !from.pin) pos = { x: from.x + 28, y: from.y + 28 };
  const now = new Date().toISOString();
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
    status: 'screen',
    pin: null,
    schedule: null,
    createdAt: now,
    updatedAt: now
  };
  ns.add(note);
  sync(note, { focus: true });
  refreshCentral();
  return note;
}

/** Clique no raio do sol: cria uma nota nova. */
function open() {
  create();
}

/** Mostrar na tela (vindo da Central). */
function show(id) {
  const n = find(id);
  if (!n || n.status === 'trash') return;
  n.status = 'screen';
  // se a posição salva ficou fora das telas (monitor desligado), traz para perto do cursor
  if (!n.pin && !screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return n.x >= a.x - 40 && n.y >= a.y - 20 && n.x < a.x + a.width - 40 && n.y < a.y + a.height - 40;
  })) {
    Object.assign(n, cascadePosition(n.width, n.height));
  }
  if (n.pin) updateTarget(n);
  sync(n, { focus: !n.pin });
  updateWatcher();
  changed(n, { touch: false });
}

/** Nota que nunca foi usada: nada escrito e nenhuma configuração mudada. */
function isUntouched(n) {
  return !String(n.text || '').trim() && !n.customized && !n.pin && !n.schedule;
}

/** Apaga de vez uma nota vazia e nunca usada (fechar não deve encher a Central de notas vazias). */
function discardIfUntouched(n) {
  if (!isUntouched(n)) return false;
  cancelPick(n.id);
  watcher.release('pin:' + n.id);
  targets.delete(n.id);
  const win = windows.get(n.id);
  if (alive(win)) win.destroy();
  ns.discard(n.id);
  if (settingsNoteId === n.id) closeSettings();
  refreshCentral();
  return true;
}

/** ✕: guarda na Central (sai da tela e não volta sozinha). Nota vazia e nunca usada é descartada. */
function hide(id) {
  const n = find(id);
  if (!n || n.status === 'trash') return;
  if (discardIfUntouched(n)) return;
  n.status = 'stored';
  cancelPick(id);
  sync(n);
  updateWatcher();
  changed(n, { touch: false });
  if (settingsNoteId === id) closeSettings();
}

function close() {
  for (const n of [...notes()]) {
    if (n.status !== 'screen') continue;
    if (!discardIfUntouched(n)) n.status = 'stored';
  }
  syncAll();
  changed(null);
}

/** Excluir: vai para a Lixeira (dá para desfazer). */
function trash(id) {
  const n = find(id);
  if (!n) return null;
  cancelPick(id);
  watcher.release('pin:' + id);
  targets.delete(id);
  ns.moveToTrash(id);
  sync(n);
  updateWatcher();
  refreshCentral();
  return noteView(n);
}

function restore(id) {
  const n = ns.restoreFromTrash(id);
  if (!n) return null;
  if (n.pin) updateTarget(n);
  sync(n);
  updateWatcher();
  sendState(n);
  refreshCentral();
  return noteView(n);
}

function destroyForever(id) {
  const ok = ns.destroy(id);
  refreshCentral();
  return ok;
}

function emptyTrash() {
  const k = ns.emptyTrash();
  refreshCentral();
  return k;
}

/** Conteúdo da nota: { html (formatação), text (texto puro, para busca e prévia) } ou só texto. */
function setText(id, content) {
  const n = find(id);
  if (!n) return;
  const c = typeof content === 'string' ? { text: content, html: null } : content || {};
  const t = String(c.text || '').slice(0, 20000);
  const h = c.html == null ? null : String(c.html).slice(0, 200000);
  if (t === n.text && h === (n.html == null ? null : n.html)) return;
  n.text = t;
  n.html = h;
  changed(n);
}

/** Clique direito: correção ortográfica + editar + formatar. */
/** Quadradinho colorido para os itens do menu (ícone de 14×14 gerado na hora). */
const swatchCache = new Map();
function swatch(hex) {
  if (swatchCache.has(hex)) return swatchCache.get(hex);
  const { nativeImage } = require('electron');
  const size = 14;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const border = x === 0 || y === 0 || x === size - 1 || y === size - 1;
      buf[i] = border ? 60 : b; // BGRA
      buf[i + 1] = border ? 60 : g;
      buf[i + 2] = border ? 60 : r;
      buf[i + 3] = 255;
    }
  }
  const img = nativeImage.createFromBitmap(buf, { width: size, height: size });
  swatchCache.set(hex, img);
  return img;
}

function contextMenu(win, params) {
  const { Menu } = require('electron');
  const wc = win.webContents;
  const noteId = [...windows.entries()].find(([, w]) => w === win)?.[0];
  const note = () => find(noteId) || { color: '#fff59d' };
  const items = [];
  if (params.misspelledWord) {
    const sugs = (params.dictionarySuggestions || []).slice(0, 6);
    if (sugs.length) for (const sug of sugs) items.push({ label: sug, click: () => wc.replaceMisspelling(sug) });
    else items.push({ label: 'Nenhuma sugestão', enabled: false });
    items.push({
      label: `Adicionar "${params.misspelledWord}" ao dicionário`,
      click: () => wc.session.addWordToSpellCheckerDictionary(params.misspelledWord)
    });
    items.push({ type: 'separator' });
  }
  if (params.isEditable) {
    const f = params.editFlags || {};
    const fmt = (cmd) => () => wc.send('postit:format', cmd);
    const has = !!params.selectionText;
    items.push(
      { label: 'Recortar', role: 'cut', enabled: f.canCut },
      { label: 'Copiar', role: 'copy', enabled: f.canCopy },
      { label: 'Colar', role: 'paste', enabled: f.canPaste },
      { label: 'Selecionar tudo', role: 'selectAll' },
      { type: 'separator' },
      { label: 'Negrito', accelerator: 'Ctrl+B', registerAccelerator: false, enabled: has, click: fmt('bold') },
      { label: 'Itálico', accelerator: 'Ctrl+I', registerAccelerator: false, enabled: has, click: fmt('italic') },
      { label: 'Sublinhado', accelerator: 'Ctrl+U', registerAccelerator: false, enabled: has, click: fmt('underline') },
      { label: 'Riscado', accelerator: 'Ctrl+Shift+X', registerAccelerator: false, enabled: has, click: fmt('strikeThrough') },
      {
        label: 'Marca-texto',
        enabled: has,
        submenu: [
          ...P.HIGHLIGHTS.map((h) => ({
            label: h.label,
            icon: swatch(h.color),
            accelerator: P.pickHighlight(note().color, note().lastHighlight) === h.color ? 'Ctrl+Shift+H' : undefined,
            registerAccelerator: false,
            click: () => wc.send('postit:format', 'highlight', h.color)
          })),
          { type: 'separator' },
          { label: 'Remover marca-texto', click: fmt('unhighlight') }
        ]
      },
      { label: 'Lista', accelerator: 'Ctrl+Shift+L', registerAccelerator: false, click: fmt('list') },
      { type: 'separator' },
      { label: 'Limpar formatação', enabled: has, click: fmt('clear') }
    );
  } else if (params.selectionText) {
    items.push({ label: 'Copiar', role: 'copy' });
  }
  if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
}

const PIN_MODES = ['program', 'title', 'address'];

// campos que contam como "configuração mudada" (a nota deixa de ser descartável ao fechar)
const CUSTOM_FIELDS = ['color', 'fontSize', 'font', 'opacity', 'width', 'height', 'pinMode', 'pinMatch', 'pinAddress', 'schedule', 'saveAsDefault'];

function update(id, patch) {
  const n = find(id);
  if (!n) return null;
  if (CUSTOM_FIELDS.some((k) => k in patch)) n.customized = true;
  if (typeof patch.color === 'string' && /^#[0-9a-f]{6}$/i.test(patch.color)) n.color = patch.color;
  if (typeof patch.fontSize === 'number') n.fontSize = Math.min(48, Math.max(10, Math.round(patch.fontSize)));
  if (['Segoe Print', 'Segoe UI', 'Consolas', 'Comic Sans MS', 'Georgia'].includes(patch.font)) n.font = patch.font;
  if (typeof patch.opacity === 'number') n.opacity = Math.min(1, Math.max(0.35, patch.opacity));
  if (typeof patch.width === 'number') n.width = Math.min(MAX_W, Math.max(MIN_W, Math.round(patch.width)));
  if (typeof patch.height === 'number') n.height = Math.min(MAX_H, Math.max(MIN_H, Math.round(patch.height)));
  if (n.pin && PIN_MODES.includes(patch.pinMode)) n.pin.mode = patch.pinMode;
  if (n.pin && typeof patch.pinMatch === 'string') n.pin.match = patch.pinMatch.slice(0, 200);
  if (n.pin && typeof patch.pinAddress === 'string') n.pin.address = patch.pinAddress.trim().slice(0, 500);
  if (n.pin && ('pinMode' in patch || 'pinMatch' in patch || 'pinAddress' in patch)) {
    updateTarget(n);
    updateCovered(n);
  }
  if ('schedule' in patch) {
    const s = patch.schedule;
    if (!s) {
      if (n.schedule && n.status === 'stored') n.status = 'screen'; // removeu o lembrete: a nota volta
      n.schedule = null;
    } else if (P.parseTime(s.time) && ['once', 'daily', 'weekdays'].includes(s.repeat)) {
      // "lastFired = agora" evita disparar na hora por uma ocorrência que já passou hoje
      n.schedule = { time: s.time, repeat: s.repeat, date: s.repeat === 'once' ? s.date || null : null, lastFired: new Date().toISOString() };
      n.status = 'stored'; // fica guardada até o horário
    }
  }
  if (typeof patch.lastHighlight === 'string' && P.HIGHLIGHTS.some((h) => h.color === patch.lastHighlight)) {
    n.lastHighlight = patch.lastHighlight;
  }
  if (patch.saveAsDefault) {
    store.update({ postitDefaults: { color: n.color, width: n.width, height: n.height, fontSize: n.fontSize, font: n.font, opacity: n.opacity } });
  }
  sync(n);
  updateWatcher();
  changed(n);
  return noteView(n);
}

function onMoved(id) {
  clearTimeout(dragging.get(id));
  dragging.delete(id);
  const n = find(id);
  const win = windows.get(id);
  if (!n || !alive(win)) return;
  const b = win.getBounds();
  const t = targets.get(id);
  if (n.pin && t) {
    n.pin.offsetX = b.x - t.bounds.x;
    n.pin.offsetY = b.y - t.bounds.y;
    updateCovered(n);
  } else {
    n.x = b.x;
    n.y = b.y;
  }
  changed(n, { touch: false });
}

/* ---------------- tamanho (alça no canto) ---------------- */

function resizeStart(id) {
  const win = windows.get(id);
  if (!alive(win)) return;
  const b = win.getBounds();
  const c = screen.getCursorScreenPoint();
  resize = { id, w: b.width, h: b.height, cx: c.x, cy: c.y };
  resize.timer = setInterval(resizeMove, 16);
}
function resizeMove() {
  if (!resize) return;
  const n = find(resize.id);
  const win = windows.get(resize.id);
  if (!n || !alive(win)) return resizeEnd();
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
  if (n) {
    n.customized = true;
    changed(n, { touch: false });
  }
}

/* ---------------- fixar em programa / site / pasta ---------------- */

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
  // a foto completa tem o endereço/pasta lido; usa ela se já tiver essa janela
  const full = openWindows.find((w) => w.hwnd === fg.hwnd) || fg;
  n.pin = P.buildPin(full, n.width);
  n.status = 'screen';
  lastExternal = fg;
  targets.set(id, full);
  lastHwnd.set(id, full.hwnd);
  updateWatcher();
  sync(n);
  changed(n);
}

function unpin(id) {
  const n = find(id);
  if (!n) return null;
  const win = windows.get(id);
  if (alive(win) && win.isVisible()) {
    const b = win.getBounds();
    n.x = b.x;
    n.y = b.y;
  }
  n.pin = null;
  targets.delete(id);
  lastHwnd.delete(id);
  updateWatcher();
  sync(n);
  changed(n);
  return noteView(n);
}

/* ---------------- lembrete por horário ---------------- */

function tickSchedules() {
  const now = new Date();
  for (const n of notes()) {
    if (n.status === 'trash' || !n.schedule || !P.isDue(n.schedule, now)) continue;
    n.schedule.lastFired = now.toISOString();
    n.status = 'screen';
    if (n.pin) updateTarget(n);
    sync(n);
    updateWatcher();
    changed(n, { touch: false });
    shell.beep();
    setTimeout(() => {
      const win = windows.get(n.id);
      if (alive(win)) win.webContents.send('postit:flash');
    }, 600);
  }
}

/* ---------------- configurações da nota ---------------- */

function openSettings(id) {
  const n = find(id);
  if (!n) return;
  if (alive(settingsWin)) {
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
  if (alive(noteWin) && noteWin.isVisible()) {
    const b = noteWin.getBounds();
    const area = screen.getDisplayMatching(b).workArea;
    x = b.x + b.width + 12;
    if (x + 420 > area.x + area.width) x = Math.max(area.x, b.x - 432);
    y = Math.min(Math.max(area.y, b.y), area.y + area.height - 640);
  }
  settingsWin = new BrowserWindow({
    width: 420,
    height: 640,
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
  if (alive(settingsWin)) settingsWin.close();
}

/* ---------------- Central de notas ---------------- */

function openCentral() {
  if (alive(centralWin)) {
    centralWin.show();
    centralWin.focus();
    return;
  }
  const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  centralWin = new BrowserWindow({
    width: 760,
    height: 620,
    x: Math.round(a.x + (a.width - 760) / 2),
    y: Math.round(a.y + (a.height - 620) / 2),
    minWidth: 560,
    minHeight: 420,
    title: 'Post-it — Central de notas',
    autoHideMenuBar: true,
    alwaysOnTop: true,
    backgroundColor: '#1d1f24',
    show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  centralWin.setMenu(null);
  centralWin.setAlwaysOnTop(true, 'floating');
  centralWin.loadFile(path.join(RENDERER, 'postit-central', 'index.html'));
  centralWin.once('ready-to-show', () => centralWin.show());
  centralWin.on('closed', () => {
    centralWin = null;
  });
}

function centralState() {
  const list = notes()
    .map(noteView)
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return { notes: list, backups: ns.listBackups(), trashDays: ns.TRASH_DAYS, dataDir: app.getPath('userData') };
}

let centralTimer = null;
function refreshCentral() {
  if (!alive(centralWin)) return;
  clearTimeout(centralTimer);
  centralTimer = setTimeout(() => {
    if (alive(centralWin)) centralWin.webContents.send('postit:central-refresh', centralState());
  }, 120);
}

async function exportNotes() {
  const parent = alive(centralWin) ? centralWin : undefined;
  const { canceled, filePath } = await dialog.showSaveDialog(parent, {
    title: 'Exportar notas',
    defaultPath: path.join(app.getPath('documents'), `notas-canivete-${new Date().toISOString().slice(0, 10)}.json`),
    filters: [{ name: 'Notas do Canivete', extensions: ['json'] }]
  });
  if (canceled || !filePath) return { ok: false };
  const count = ns.exportTo(filePath);
  return { ok: true, count, filePath };
}

async function importNotes() {
  const parent = alive(centralWin) ? centralWin : undefined;
  const { canceled, filePaths } = await dialog.showOpenDialog(parent, {
    title: 'Importar notas',
    properties: ['openFile'],
    filters: [{ name: 'Notas do Canivete', extensions: ['json'] }]
  });
  if (canceled || !filePaths.length) return { ok: false };
  try {
    const count = ns.importFrom(filePaths[0], () => crypto.randomUUID());
    refreshCentral();
    return { ok: true, count };
  } catch (e) {
    return { ok: false, error: 'Arquivo inválido: não parece uma exportação de notas.' };
  }
}

function restoreBackup(name) {
  // tira da tela o que estiver aberto e recarrega tudo do backup
  for (const w of windows.values()) if (alive(w)) w.destroy();
  windows.clear();
  targets.clear();
  const count = ns.restoreBackup(name);
  syncAll();
  refreshCentral();
  return count;
}

/* ---------------- geral ---------------- */

function get(id) {
  const n = find(id);
  return n ? noteView(n) : null;
}

function reassertTop() {
  for (const [id, w] of windows) if (alive(w) && w.isVisible() && !dragging.has(id)) w.setAlwaysOnTop(true, 'screen-saver');
}

/** Chamado ao iniciar o app: abre as notas com segurança, restaura as da tela e liga o lembrete. */
function init() {
  const legacy = store.get().postits;
  const source = ns.init(app.getPath('userData'), legacy);
  // migração da v0.2.x concluída: as notas agora vivem em notas.json
  if (Array.isArray(legacy) && legacy.length && fs.existsSync(path.join(app.getPath('userData'), 'notas.json'))) {
    store.update({ postits: [] });
  }
  if (source.startsWith('backup:')) {
    dialog.showMessageBox({
      type: 'warning',
      title: 'Post-it',
      message: 'As notas foram recuperadas de um backup.',
      detail: `O arquivo de notas estava danificado e foi restaurado a partir de ${source.slice(7)}. Uma cópia do arquivo danificado foi guardada na pasta de dados.`
    });
  }
  syncAll();
  setInterval(tickSchedules, 15000);
  setTimeout(tickSchedules, 3000);
  // backup diário e limpeza da lixeira também com o programa aberto por dias
  setInterval(() => {
    ns.dailyBackup();
    if (ns.purgeTrash()) refreshCentral();
  }, 60 * 60 * 1000);
}

function flush() {
  ns.flush();
}

module.exports = {
  init,
  flush,
  open,
  close,
  isOpen,
  create: (fromId) => create(fromId ? find(fromId) : null),
  show,
  hide,
  trash,
  restore,
  destroyForever,
  emptyTrash,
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
  openCentral,
  centralState,
  exportNotes,
  importNotes,
  restoreBackup,
  reassertTop
};
