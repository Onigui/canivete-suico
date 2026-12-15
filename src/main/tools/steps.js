'use strict';
/**
 * Ferramenta Gravador de passo a passo: grava cliques e atalhos com um print de cada um e monta um
 * guia numerado, editável, que exporta em PDF ou HTML.
 * - no Windows, um processo PowerShell com C# (native/recorder.cs) instala os ganchos de mouse/teclado
 *   e tira o print no instante do clique; o texto digitado NÃO é gravado, só que houve digitação
 * - guias em userData/guias/<id>/ (guide.json + passo-NNN.png)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { app, BrowserWindow, screen, globalShortcut, dialog, shell, nativeImage } = require('electron');
const jsonFile = require('../json-file');
const S = require('../../shared/steps-logic');

const PRELOAD = path.join(__dirname, '..', 'preload.js');
const RENDERER = path.join(__dirname, '..', '..', 'renderer');
const CS_FILE = path.join(__dirname, '..', 'native', 'recorder.cs');
const PAUSE_KEY = 'Ctrl+Alt+G';
const DEFAULT_SETTINGS = { keys: true, mode: 'window', marker: '#e5393b', countdown: true };

let editor = null;
let bar = null;
let proc = null;
let settings = null;
// gravação atual
let rec = null; // { id, dir, steps, status: 'countdown'|'recording'|'paused', startedAt, pausedMs, pauseStart, error }

const guidesDir = () => path.join(app.getPath('userData'), 'guias');
const settingsFile = () => path.join(app.getPath('userData'), 'gravador.json');
const alive = (w) => w && !w.isDestroyed();

function getSettings() {
  if (!settings) settings = { ...DEFAULT_SETTINGS, ...(jsonFile.read(settingsFile(), null) || {}) };
  return settings;
}

/* ---------------- guias salvos ---------------- */

function guidePath(id) {
  if (!/^[a-z0-9-]{6,40}$/i.test(String(id))) throw new Error('guia inválido');
  return path.join(guidesDir(), id);
}

function readGuide(id) {
  try {
    return jsonFile.read(path.join(guidePath(id), 'guide.json'), null);
  } catch {
    return null;
  }
}

function writeGuide(g) {
  fs.mkdirSync(guidePath(g.id), { recursive: true });
  jsonFile.write(path.join(guidePath(g.id), 'guide.json'), g);
}

function listGuides() {
  let ids = [];
  try {
    ids = fs.readdirSync(guidesDir());
  } catch {
    return [];
  }
  return ids
    .map((id) => readGuide(id))
    .filter((g) => g && g.id)
    .map((g) => ({ id: g.id, title: g.title, createdAt: g.createdAt, count: g.steps.length, first: g.steps[0] ? g.steps[0].file : null }))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

/** Guarda título, textos, observações, ordem e recorte. Apaga as imagens dos passos tirados. */
function saveGuide(patch) {
  const g = readGuide(patch && patch.id);
  if (!g) return null;
  if (typeof patch.title === 'string') g.title = patch.title.slice(0, 200) || g.title;
  if (['screen', 'window', 'zoom'].includes(patch.mode)) g.mode = patch.mode;
  if (Array.isArray(patch.steps)) {
    const bySeq = new Map(g.steps.map((s) => [s.seq, s]));
    const next = [];
    for (const p of patch.steps) {
      const s = bySeq.get(p.seq);
      if (!s) continue;
      if (typeof p.text === 'string') s.text = p.text.slice(0, 500);
      if (typeof p.note === 'string') s.note = p.note.slice(0, 2000);
      next.push(s);
      bySeq.delete(p.seq);
    }
    for (const gone of bySeq.values()) unlinkInside(g.id, gone.file);
    g.steps = next;
  }
  g.updatedAt = new Date().toISOString();
  writeGuide(g);
  return g;
}

function unlinkInside(id, file) {
  try {
    const dir = guidePath(id);
    if (file && path.dirname(path.resolve(file)) === path.resolve(dir)) fs.unlinkSync(file);
  } catch {
    /* já não existe */
  }
}

function deleteGuide(id) {
  try {
    fs.rmSync(guidePath(id), { recursive: true, force: true });
  } catch {
    /* nada */
  }
  return listGuides();
}

/** Imagem do passo como data URL (só arquivos de dentro da pasta do guia). */
function image(id, file) {
  try {
    const dir = path.resolve(guidePath(id));
    if (path.dirname(path.resolve(file)) !== dir) return null;
    const img = nativeImage.createFromPath(file);
    return img.isEmpty() ? null : img.toDataURL();
  } catch {
    return null;
  }
}

/* ---------------- gravar ---------------- */

function elapsed() {
  if (!rec || !rec.startedAt) return 0;
  const pausedNow = rec.status === 'paused' && rec.pauseStart ? Date.now() - rec.pauseStart : 0;
  return Date.now() - rec.startedAt - rec.pausedMs - pausedNow;
}

function recState() {
  if (!rec) return { status: 'idle' };
  return { status: rec.status, count: rec.steps.length, elapsed: elapsed(), error: rec.error || null, last: rec.steps.length ? S.describe(rec.steps[rec.steps.length - 1]) : '' };
}

function pushState() {
  const st = recState();
  if (alive(bar)) bar.webContents.send('steps:rec', st);
  if (alive(editor)) editor.webContents.send('steps:rec', st);
}

function openBar() {
  if (alive(bar)) return bar;
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const W = 450;
  bar = new BrowserWindow({
    x: Math.round(d.x + d.width / 2 - W / 2),
    y: d.y + 8,
    width: W,
    height: 48,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    transparent: true,
    backgroundColor: '#00000000',
    show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  bar.setAlwaysOnTop(true, 'screen-saver');
  bar.setContentProtection(true); // a própria barra não aparece nos prints
  bar.loadFile(path.join(RENDERER, 'steps-bar', 'index.html'));
  bar.once('ready-to-show', () => {
    bar.showInactive();
    pushState();
  });
  bar.on('closed', () => {
    bar = null;
    if (rec) discard();
  });
  return bar;
}

/** Começa um guia novo: contagem de 3 s na barra (se ligada) e depois liga os ganchos. */
function start() {
  if (rec) {
    if (alive(bar)) bar.showInactive();
    return recState();
  }
  const id = new Date().toISOString().slice(0, 10) + '-' + crypto.randomUUID().slice(0, 8);
  rec = { id, dir: guidePath(id), steps: [], status: 'countdown', startedAt: 0, pausedMs: 0, pauseStart: 0, createdAt: new Date().toISOString() };
  fs.mkdirSync(rec.dir, { recursive: true });
  if (alive(editor)) editor.hide();
  openBar();
  const go = () => {
    if (!rec || rec.status !== 'countdown') return;
    rec.status = 'recording';
    rec.startedAt = Date.now();
    startHelper();
    try {
      globalShortcut.register('CommandOrControl+Alt+G', togglePause);
    } catch {
      /* atalho ocupado: fica só o botão */
    }
    pushState();
  };
  if (getSettings().countdown) setTimeout(go, 3000);
  else setTimeout(go, 50);
  pushState();
  return recState();
}

function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

function startHelper() {
  if (process.platform !== 'win32') return; // em outros sistemas só os testes injetam eventos
  const script = [
    "$ErrorActionPreference = 'Stop'",
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    `Add-Type -Path ${psQuote(CS_FILE)} -ReferencedAssemblies System.Drawing, UIAutomationClient, UIAutomationTypes, WindowsBase`,
    `[CvRec]::Run(${psQuote(rec.dir)}, ${process.pid})`
  ].join('\n');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  let buf = '';
  let errBuf = '';
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { windowsHide: true });
  proc = p;
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('{')) continue;
      try {
        onEvent(JSON.parse(line));
      } catch (e) {
        console.error('Gravador: linha inválida', line, e);
      }
    }
  });
  p.stderr.setEncoding('utf8');
  p.stderr.on('data', (c) => {
    errBuf += c;
  });
  p.on('exit', (code) => {
    if (proc === p) proc = null;
    p.emit('gone');
    if (rec && (rec.status === 'recording' || rec.status === 'paused') && code !== 0) {
      rec.error = 'O gravador do Windows parou. ' + (errBuf.trim().split('\n')[0] || `(código ${code})`);
      console.error('Gravador:', errBuf);
      pushState();
    }
  });
}

function send(cmd) {
  try {
    if (proc && proc.stdin.writable) proc.stdin.write(cmd + '\n');
  } catch {
    /* processo já saiu */
  }
}

/** Evento do gravador (do Windows ou injetado nos testes). */
function onEvent(ev) {
  if (!rec) {
    if (ev && ev.file) unlinkInside(path.basename(path.dirname(ev.file)), ev.file);
    return;
  }
  if (ev.t === 'error') {
    rec.error = 'Não deu para ligar o gravador do Windows (' + (ev.msg || '') + ').';
    pushState();
    return;
  }
  if (ev.t === 'warn') {
    console.warn('Gravador:', ev.msg);
    return;
  }
  if (rec.status !== 'recording') {
    if (ev.file) unlinkInside(rec.id, ev.file);
    return;
  }
  const r = S.addEvent(rec.steps, ev, { keys: getSettings().keys, ignoreKeys: [PAUSE_KEY] });
  rec.steps = r.steps;
  if (r.drop) unlinkInside(rec.id, r.drop);
  pushState();
}

function togglePause() {
  if (!rec) return recState();
  if (rec.status === 'recording') {
    rec.status = 'paused';
    rec.pauseStart = Date.now();
    send('pause');
  } else if (rec.status === 'paused') {
    rec.pausedMs += Date.now() - rec.pauseStart;
    rec.pauseStart = 0;
    rec.status = 'recording';
    send('resume');
  }
  pushState();
  return recState();
}

/** Para o processo do Windows esperando ele terminar de gravar as últimas imagens. */
function stopHelper() {
  return new Promise((resolve) => {
    const p = proc;
    if (!p) return resolve();
    const t = setTimeout(() => {
      try {
        p.kill();
      } catch {
        /* já saiu */
      }
      resolve();
    }, 4000);
    p.once('gone', () => {
      clearTimeout(t);
      resolve();
    });
    send('quit');
  });
}

function endShortcut() {
  try {
    globalShortcut.unregister('CommandOrControl+Alt+G');
  } catch {
    /* nada */
  }
}

/** Concluir: salva o guia e abre o editor nele. */
async function finish() {
  if (!rec || rec.finishing) return null;
  rec.finishing = true;
  if (rec.status === 'paused') rec.pausedMs += Date.now() - rec.pauseStart;
  const ms = elapsed();
  rec.status = 'recording'; // deixa entrar os últimos passos que ainda estão sendo gravados
  await stopHelper();
  endShortcut();
  const r = rec;
  rec = null;
  if (alive(bar)) bar.destroy();
  bar = null;
  if (!r.steps.length) {
    fs.rmSync(r.dir, { recursive: true, force: true });
    open();
    return null;
  }
  const g = {
    id: r.id,
    title: S.defaultTitle(new Date(r.createdAt)),
    createdAt: r.createdAt,
    durationMs: ms,
    mode: getSettings().mode,
    steps: r.steps.map((s) => ({ ...s, text: S.describe(s) }))
  };
  writeGuide(g);
  open(g.id);
  return g;
}

/** Descartar: apaga tudo que foi gravado agora. */
async function discard() {
  if (!rec) return;
  const r = rec;
  rec = null;
  await stopHelper();
  endShortcut();
  fs.rmSync(r.dir, { recursive: true, force: true });
  if (alive(bar)) bar.destroy();
  bar = null;
  pushState();
}

function snap() {
  if (rec && rec.status === 'recording') send('snap');
}

function barAction(a) {
  if (a === 'pause' || a === 'resume') return togglePause();
  if (a === 'snap') snap();
  if (a === 'finish') finish();
  if (a === 'discard') discard();
  return recState();
}

/* ---------------- exportar ---------------- */

async function exportGuide(id, kind, html) {
  const g = readGuide(id);
  if (!g || typeof html !== 'string') return { ok: false };
  const safe = (g.title || 'guia').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 80);
  const ext = kind === 'pdf' ? 'pdf' : 'html';
  const res = await dialog.showSaveDialog(alive(editor) ? editor : undefined, {
    title: kind === 'pdf' ? 'Salvar guia em PDF' : 'Salvar guia (página da web)',
    defaultPath: path.join(app.getPath('documents'), `${safe}.${ext}`),
    filters: [kind === 'pdf' ? { name: 'PDF', extensions: ['pdf'] } : { name: 'Página da web', extensions: ['html'] }]
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  await writeExport(kind, html, res.filePath);
  return { ok: true, path: res.filePath };
}

async function writeExport(kind, html, file) {
  if (kind !== 'pdf') {
    fs.writeFileSync(file, html, 'utf8');
    return;
  }
  const tmp = path.join(os.tmpdir(), `canivete-guia-${process.pid}-${Date.now()}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await w.loadFile(tmp);
    const pdf = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 } });
    fs.writeFileSync(file, pdf);
  } finally {
    w.destroy();
    fs.rmSync(tmp, { force: true });
  }
}

/* ---------------- janela do editor ---------------- */

function open(guideId) {
  if (rec) {
    if (alive(bar)) bar.showInactive();
    return;
  }
  if (alive(editor)) {
    editor.show();
    editor.focus();
    editor.webContents.send('steps:show', guideId || null);
    return;
  }
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const W = Math.min(980, d.width - 40);
  const H = Math.min(760, d.height - 40);
  editor = new BrowserWindow({
    x: Math.round(d.x + (d.width - W) / 2),
    y: Math.round(d.y + (d.height - H) / 2),
    width: W,
    height: H,
    minWidth: 560,
    minHeight: 420,
    frame: false,
    skipTaskbar: false,
    alwaysOnTop: true,
    backgroundColor: '#1d1f24',
    title: 'Gravador de passo a passo',
    show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  editor.setAlwaysOnTop(true, 'floating');
  editor.loadFile(path.join(RENDERER, 'steps', 'index.html'), guideId ? { query: { guia: guideId } } : undefined);
  editor.once('ready-to-show', () => editor.show());
  editor.on('closed', () => {
    editor = null;
  });
}

function setPinned(on) {
  if (alive(editor)) editor.setAlwaysOnTop(!!on, 'floating');
  return !!on;
}

function close() {
  if (alive(editor)) editor.close();
}

function updateSettings(patch = {}) {
  const st = getSettings();
  if (typeof patch.keys === 'boolean') st.keys = patch.keys;
  if (typeof patch.countdown === 'boolean') st.countdown = patch.countdown;
  if (['screen', 'window', 'zoom'].includes(patch.mode)) st.mode = patch.mode;
  if (typeof patch.marker === 'string' && /^#[0-9a-f]{6}$/i.test(patch.marker)) st.marker = patch.marker;
  jsonFile.write(settingsFile(), st);
  return st;
}

function reassertTop() {
  if (alive(bar) && bar.isVisible()) bar.setAlwaysOnTop(true, 'screen-saver');
}

async function shutdown() {
  if (rec) await discard();
}

module.exports = {
  open, close, start, barAction, finish, discard, togglePause, recState, onEvent, listGuides, readGuide, saveGuide, deleteGuide, image,
  exportGuide, writeExport, getSettings, updateSettings, setPinned, reassertTop, shutdown, isRecording: () => !!rec,
  isOpen: () => !!rec || (alive(editor) && editor.isVisible())
};
