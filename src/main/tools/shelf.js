'use strict';
/**
 * Ferramenta Prateleira: um lugar para soltar arquivos, textos e links enquanto você
 * navega até o destino, e depois arrastar tudo de lá para onde quiser.
 * - itens guardados em prateleira.json (gravação atômica + .bak); arquivos são referências ao original
 * - imagens/arquivos sem caminho (vindos do navegador, colados) são gravados em userData/prateleira/
 * - também dá para soltar direto no ícone do canivete (main.js chama addDropped + openBesideIcon)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, BrowserWindow, screen, clipboard, shell, nativeImage } = require('electron');
const jsonFile = require('../json-file');
const L = require('../../shared/shelf-logic');

const PRELOAD = path.join(__dirname, '..', 'preload.js');
const RENDERER = path.join(__dirname, '..', '..', 'renderer');
const SIZE = { width: 290, height: 360 };
const MAX_ITEMS = 300;
const MAX_BLOB = 300 * 1024 * 1024;

const DEFAULT_SETTINGS = { theme: 'dark', afterDrag: 'keep', iconDrop: true, place: 'icon', opacity: 1 };

let win = null;
let data = null;
let saveTimer = null;
let launcherInfo = null; // () => { cx, cy } do ícone, fornecido pelo main.js
const iconCache = new Map();

const file = () => path.join(app.getPath('userData'), 'prateleira.json');
const ownedDir = () => path.join(app.getPath('userData'), 'prateleira');
const alive = (w) => w && !w.isDestroyed();

function load() {
  if (data) return data;
  data = jsonFile.read(file(), null) || {};
  if (!Array.isArray(data.items)) data.items = [];
  data.settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  return data;
}

function save(now = false) {
  clearTimeout(saveTimer);
  const doit = () => {
    try {
      jsonFile.write(file(), data);
    } catch (e) {
      console.error('Prateleira: falha ao salvar', e);
    }
  };
  if (now) doit();
  else saveTimer = setTimeout(doit, 300);
}

function exists(p) {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

function state() {
  const d = load();
  return {
    items: d.items.map((it) => ({ ...it, missing: it.path ? !exists(it.path) : false })),
    settings: d.settings
  };
}

function push(flashIds) {
  if (alive(win)) win.webContents.send('shelf:state', state(), flashIds || null);
}

/* ---------------- adicionar ---------------- */

function newItem(fields) {
  return { id: crypto.randomUUID(), addedAt: new Date().toISOString(), ...fields };
}

function addItem(d, it, added) {
  if (L.isDuplicate(d.items, it)) {
    const old = d.items.find((x) => (it.path && x.path && L.samePath(x.path, it.path)) || (it.text != null && x.kind === it.kind && x.text === it.text));
    if (old) added.push(old.id); // pisca o que já estava lá
    return;
  }
  const item = newItem(it);
  d.items.unshift(item); // o mais novo fica em cima
  added.push(item.id);
}

function fromPath(p) {
  const st = fs.statSync(p);
  return { kind: st.isDirectory() ? 'folder' : 'file', path: p, name: L.baseName(p), size: st.isDirectory() ? 0 : st.size };
}

/** Grava bytes (imagem do navegador, print colado) num arquivo próprio da prateleira. */
function saveBlob(name, bytes) {
  const buf = Buffer.from(bytes);
  if (!buf.length || buf.length > MAX_BLOB) return null;
  const dir = path.join(ownedDir(), crypto.randomUUID().slice(0, 8));
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, L.safeFileName(name, 'arquivo'));
  fs.writeFileSync(p, buf);
  return { kind: 'file', path: p, name: path.basename(p), size: buf.length, owned: true };
}

/**
 * Recebe o que foi solto (na prateleira ou no ícone): { paths:[], texts:[], blobs:[{name, bytes}] }.
 * Arquivos têm prioridade; texto só entra se não veio arquivo junto (o navegador manda os dois).
 */
function addDropped(payload = {}) {
  const d = load();
  const added = [];
  const paths = Array.isArray(payload.paths) ? payload.paths.filter((p) => typeof p === 'string' && p) : [];
  const blobs = Array.isArray(payload.blobs) ? payload.blobs : [];
  for (const p of paths) {
    try {
      addItem(d, fromPath(p), added);
    } catch {
      /* caminho que sumiu no meio do caminho */
    }
  }
  for (const b of blobs) {
    try {
      const it = b && b.bytes && saveBlob(b.name, b.bytes);
      if (it) addItem(d, it, added);
    } catch (e) {
      console.error('Prateleira: não gravou arquivo solto', e);
    }
  }
  if (!paths.length && !blobs.length) {
    for (const t of Array.isArray(payload.texts) ? payload.texts : []) {
      const c = L.classifyText(t);
      if (c) addItem(d, c, added);
    }
  }
  trim(d);
  save();
  push(added);
  return { added: added.length, state: state() };
}

/** Lista de arquivos copiados no Explorer (formato do Windows "FileNameW": UTF-16, separados por \0). */
function clipboardFiles() {
  if (process.platform !== 'win32') return [];
  try {
    const buf = clipboard.readBuffer('FileNameW');
    if (!buf || !buf.length) return [];
    return buf.toString('ucs2').split('\0').filter((s) => s && exists(s));
  } catch {
    return [];
  }
}

/** Ctrl+V na prateleira: arquivos copiados, imagem (print) ou texto. */
function paste() {
  const files = clipboardFiles();
  if (files.length) return addDropped({ paths: files });
  const img = clipboard.readImage();
  if (img && !img.isEmpty()) {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
    return addDropped({ blobs: [{ name: `imagem-${stamp}.png`, bytes: img.toPNG() }] });
  }
  const text = clipboard.readText();
  if (text && text.trim()) return addDropped({ texts: [text] });
  return { added: 0, state: state() };
}

function trim(d) {
  while (d.items.length > MAX_ITEMS) removeOwned(d.items.pop());
}

/* ---------------- tirar ---------------- */

function removeOwned(it) {
  if (!it || !it.owned || !it.path) return;
  try {
    const dir = path.dirname(it.path);
    if (path.dirname(dir) === ownedDir()) fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* fica para trás, sem problema */
  }
}

function remove(ids) {
  const set = new Set([].concat(ids || []));
  const d = load();
  for (const it of d.items) if (set.has(it.id)) removeOwned(it);
  d.items = d.items.filter((it) => !set.has(it.id));
  save();
  push();
  return state();
}

function clear() {
  const d = load();
  d.items.forEach(removeOwned);
  d.items = [];
  save(true);
  push();
  return state();
}

/** Tira da lista os arquivos que não existem mais. */
function clearMissing() {
  const d = load();
  d.items = d.items.filter((it) => !it.path || exists(it.path));
  save();
  push();
  return state();
}

/* ---------------- arrastar para fora ---------------- */

function dragIcon(p) {
  try {
    const img = nativeImage.createFromPath(p);
    if (!img.isEmpty()) return img.resize({ width: 64 });
  } catch {
    /* não é imagem */
  }
  const tray = app.isPackaged ? path.join(process.resourcesPath, 'tray.png') : path.join(__dirname, '..', '..', '..', 'build', 'tray.png');
  return nativeImage.createFromPath(tray);
}

/** Chamado no "dragstart" da tela: o Windows cuida do resto (soltar no Explorer, e-mail, WhatsApp...). */
function dragOut(sender, ids) {
  const d = load();
  const set = new Set([].concat(ids || []));
  const items = d.items.filter((it) => set.has(it.id) && it.path && exists(it.path));
  if (!items.length) return;
  const files = items.map((it) => it.path);
  sender.startDrag({ file: files[0], files, icon: dragIcon(files[0]) });
  afterDragOut(items.map((it) => it.id));
}

/** Depois de arrastar para fora (arquivo ou texto): tira da prateleira se a pessoa escolheu assim. */
function afterDragOut(ids) {
  if (load().settings.afterDrag !== 'remove') return state();
  return remove(ids);
}

/* ---------------- ações por item ---------------- */

const byId = (id) => load().items.find((it) => it.id === id);

function openItem(id) {
  const it = byId(id);
  if (!it) return false;
  if (it.kind === 'link' && /^https?:\/\//i.test(it.text)) shell.openExternal(it.text);
  else if (it.path && exists(it.path)) shell.openPath(it.path);
  else return false;
  return true;
}

function reveal(id) {
  const it = byId(id);
  if (!it || !it.path || !exists(it.path)) return false;
  shell.showItemInFolder(it.path);
  return true;
}

function copy(id) {
  const it = byId(id);
  if (!it) return false;
  if (it.text != null) clipboard.writeText(it.text);
  else if (it.path) {
    const img = /\.(png|jpe?g|gif|bmp|webp)$/i.test(it.path) ? nativeImage.createFromPath(it.path) : null;
    if (img && !img.isEmpty()) clipboard.write({ image: img, text: it.path });
    else clipboard.writeText(it.path);
  }
  return true;
}

/** Miniatura (fotos) ou ícone do Windows para o tipo de arquivo, como data URL. */
async function icon(id) {
  const it = byId(id);
  if (!it || !it.path || !exists(it.path)) return null;
  if (iconCache.has(it.path)) return iconCache.get(it.path);
  let url = null;
  try {
    if (it.kind === 'file' && /\.(png|jpe?g|gif|bmp|webp|ico)$/i.test(it.path)) {
      const img = nativeImage.createFromPath(it.path);
      if (!img.isEmpty()) url = img.resize({ height: 72 }).toDataURL();
    }
    if (!url && process.platform !== 'linux') {
      const th = await nativeImage.createThumbnailFromPath(it.path, { width: 72, height: 72 }).catch(() => null);
      if (th && !th.isEmpty()) url = th.toDataURL();
    }
    if (!url) {
      const ic = await app.getFileIcon(it.path, { size: 'normal' });
      if (ic && !ic.isEmpty()) url = ic.toDataURL();
    }
  } catch {
    url = null;
  }
  iconCache.set(it.path, url);
  return url;
}

/* ---------------- janela ---------------- */

function isOpen() {
  return alive(win) && win.isVisible();
}

function setLauncherInfo(fn) {
  launcherInfo = fn;
}

function visibleBounds(b) {
  if (!b) return null;
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return b.x >= a.x - 40 && b.y >= a.y - 10 && b.x < a.x + a.width - 60 && b.y < a.y + a.height - 40;
  })
    ? b
    : null;
}

function placeBounds(nearIcon) {
  const d = load();
  const saved = d.bounds ? { width: d.bounds.width, height: d.bounds.height } : SIZE;
  if ((nearIcon || d.settings.place === 'icon') && launcherInfo) {
    const c = launcherInfo();
    const area = screen.getDisplayNearestPoint({ x: Math.round(c.cx), y: Math.round(c.cy) }).workArea;
    return L.besideIcon(c, area, saved);
  }
  const vb = visibleBounds(d.bounds);
  if (vb) return vb;
  const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  return { ...SIZE, x: Math.round(a.x + a.width / 2 - SIZE.width / 2), y: Math.round(a.y + a.height / 2 - SIZE.height / 2) };
}

/**
 * Abre a prateleira. Pelo raio do sol: na frente, com foco. Ao soltar no ícone (quiet): aparece
 * sem roubar o foco, para a pessoa continuar navegando até o destino.
 */
function open({ quiet = false, nearIcon = false } = {}) {
  load();
  if (alive(win)) {
    if (nearIcon && !win.isVisible()) win.setBounds(placeBounds(true));
    if (quiet) win.showInactive();
    else {
      win.show();
      win.focus();
    }
    push();
    return;
  }
  win = new BrowserWindow({
    ...placeBounds(nearIcon),
    minWidth: 220,
    minHeight: 200,
    frame: false,
    resizable: true,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#1d1f24',
    show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setOpacity(data.settings.opacity || 1);
  win.loadFile(path.join(RENDERER, 'shelf', 'index.html'));
  win.once('ready-to-show', () => {
    if (quiet) win.showInactive();
    else win.show();
    push();
  });
  const remember = () => {
    if (!alive(win)) return;
    data.bounds = win.getBounds();
    save();
  };
  win.on('moved', remember);
  win.on('resized', remember);
  win.on('closed', () => {
    win = null;
    save(true);
  });
}

/** Soltou no ícone do canivete: guarda e mostra a prateleira ao lado dele. */
function dropOnIcon(payload) {
  const res = addDropped(payload);
  if (res.added || isOpen()) open({ quiet: true, nearIcon: !isOpen() });
  return res;
}

function close() {
  if (alive(win)) win.close();
}

function updateSettings(patch = {}) {
  const st = load().settings;
  if (['dark', 'light'].includes(patch.theme)) st.theme = patch.theme;
  if (['keep', 'remove'].includes(patch.afterDrag)) st.afterDrag = patch.afterDrag;
  if (typeof patch.iconDrop === 'boolean') st.iconDrop = patch.iconDrop;
  if (['icon', 'last'].includes(patch.place)) st.place = patch.place;
  if (typeof patch.opacity === 'number') {
    st.opacity = Math.min(1, Math.max(0.4, patch.opacity));
    if (alive(win)) win.setOpacity(st.opacity);
  }
  save();
  push();
  return state();
}

const iconDropEnabled = () => load().settings.iconDrop !== false;

function reassertTop() {
  if (alive(win) && win.isVisible()) win.setAlwaysOnTop(true, 'screen-saver');
}

function flush() {
  if (data) save(true);
}

module.exports = {
  open, close, isOpen, state, addDropped, dropOnIcon, paste, remove, clear, clearMissing, dragOut, afterDragOut,
  openItem, reveal, copy, icon, updateSettings, setLauncherInfo, iconDropEnabled, reassertTop, flush
};
