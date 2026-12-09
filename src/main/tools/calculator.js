'use strict';
/**
 * Ferramenta Calculadora de rascunho: um bloco onde cada linha faz a conta sozinha.
 * Várias folhas, salvas com segurança em calculos.json (gravação atômica + cópia .bak).
 */
const path = require('path');
const crypto = require('crypto');
const { app, BrowserWindow, screen, clipboard } = require('electron');
const jsonFile = require('../json-file');

const PRELOAD = path.join(__dirname, '..', 'preload.js');
const RENDERER = path.join(__dirname, '..', '..', 'renderer');

const EXAMPLE = [
  '# Contas da casa (exemplo: pode apagar e escrever o seu)',
  'aluguel 1.200',
  'luz 180',
  'internet 99,90',
  'total',
  '',
  '# Porcentagem e dinheiro',
  'R$ 350 - 15%',
  '15% de 200',
  'R$ 1.200 em 10x',
  'R$ 1.200 em 10x 2% a.m.',
  '',
  '# Horas e datas',
  '8h30 até 17h45',
  '9h15 * 22',
  'hoje + 45 dias',
  '25/12 - hoje',
  '',
  '# Valores com nome',
  'salario = 3.500',
  'salario - 1.200 - 180'
].join('\n');

const DEFAULT_SETTINGS = { theme: 'dark', fontSize: 15, decimals: 'auto', opacity: 1 };

let win = null;
let data = null;
let saveTimer = null;

const file = () => path.join(app.getPath('userData'), 'calculos.json');
const alive = (w) => w && !w.isDestroyed();

function load() {
  if (data) return data;
  data = jsonFile.read(file(), null);
  if (!data || !Array.isArray(data.sheets) || !data.sheets.length) {
    const first = { id: crypto.randomUUID(), name: 'Folha 1', text: EXAMPLE, updatedAt: new Date().toISOString() };
    data = { sheets: [first], current: first.id, settings: { ...DEFAULT_SETTINGS }, bounds: null };
  }
  data.settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  if (!data.sheets.some((s) => s.id === data.current)) data.current = data.sheets[0].id;
  return data;
}

function save(now = false) {
  clearTimeout(saveTimer);
  const doit = () => {
    try {
      jsonFile.write(file(), data);
    } catch (e) {
      console.error('Calculadora: falha ao salvar', e);
    }
  };
  if (now) doit();
  else saveTimer = setTimeout(doit, 400);
}

function state() {
  const d = load();
  return { sheets: d.sheets, current: d.current, settings: d.settings };
}

function push() {
  if (alive(win)) win.webContents.send('calc:state', state());
}

function isOpen() {
  return alive(win) && win.isVisible();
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

function open() {
  load();
  if (alive(win)) {
    win.show();
    win.focus();
    return;
  }
  const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const b = visibleBounds(data.bounds) || { width: 460, height: 420, x: Math.round(a.x + a.width / 2 - 230), y: Math.round(a.y + a.height / 2 - 210) };
  win = new BrowserWindow({
    ...b,
    minWidth: 320,
    minHeight: 220,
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
  win.loadFile(path.join(RENDERER, 'calculator', 'index.html'));
  win.once('ready-to-show', () => {
    win.show();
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

function close() {
  if (alive(win)) win.close();
}

function setText(id, text) {
  const s = load().sheets.find((x) => x.id === id);
  if (!s) return;
  s.text = String(text).slice(0, 200000);
  s.updatedAt = new Date().toISOString();
  save();
}

function newSheet() {
  const d = load();
  let n = d.sheets.length + 1;
  while (d.sheets.some((s) => s.name === `Folha ${n}`)) n++;
  const s = { id: crypto.randomUUID(), name: `Folha ${n}`, text: '', updatedAt: new Date().toISOString() };
  d.sheets.push(s);
  d.current = s.id;
  save();
  push();
  return state();
}

function select(id) {
  const d = load();
  if (d.sheets.some((s) => s.id === id)) d.current = id;
  save();
  push();
  return state();
}

function rename(id, name) {
  const s = load().sheets.find((x) => x.id === id);
  if (s && String(name).trim()) s.name = String(name).trim().slice(0, 40);
  save();
  push();
  return state();
}

function removeSheet(id) {
  const d = load();
  if (d.sheets.length <= 1) {
    // última folha: só esvazia
    d.sheets[0].text = '';
  } else {
    d.sheets = d.sheets.filter((s) => s.id !== id);
    if (d.current === id) d.current = d.sheets[0].id;
  }
  save(true);
  push();
  return state();
}

function updateSettings(patch) {
  const st = load().settings;
  if (['dark', 'light', 'paper'].includes(patch.theme)) st.theme = patch.theme;
  if (typeof patch.fontSize === 'number') st.fontSize = Math.min(28, Math.max(11, Math.round(patch.fontSize)));
  if (patch.decimals === 'auto' || patch.decimals === 2) st.decimals = patch.decimals;
  if (typeof patch.opacity === 'number') {
    st.opacity = Math.min(1, Math.max(0.4, patch.opacity));
    if (alive(win)) win.setOpacity(st.opacity);
  }
  save();
  push();
  return state();
}

function copy(text) {
  clipboard.writeText(String(text || ''));
  return true;
}

function reassertTop() {
  if (alive(win) && win.isVisible()) win.setAlwaysOnTop(true, 'screen-saver');
}

function flush() {
  if (data) save(true);
}

module.exports = { open, close, isOpen, state, setText, newSheet, select, rename, removeSheet, updateSettings, copy, reassertTop, flush, EXAMPLE };
