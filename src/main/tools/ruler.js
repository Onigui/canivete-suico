'use strict';
/** Ferramenta Régua: janela transparente, sempre no topo, em tamanho real. */
const path = require('path');
const { BrowserWindow, screen } = require('electron');
const store = require('../store');
const dm = require('../display-metrics');
const RM = require('../../shared/ruler-math');

const PRELOAD = path.join(__dirname, '..', 'preload.js');
const RENDERER = path.join(__dirname, '..', '..', 'renderer');

const MIN_LENGTH_MM = 30;
const ABS_MAX_LENGTH_MM = 1000;

let win = null;
let settingsWin = null;

function cfg() {
  return store.get().ruler;
}

function isOpen() {
  return !!win && !win.isDestroyed();
}

/** Comprimento máximo que cabe na tela onde a régua está (menos uma folga). */
function maxLengthMm(metrics, orientation) {
  const display = screen.getAllDisplays().find((d) => d.id === metrics.displayId) || screen.getPrimaryDisplay();
  const dip = orientation === 'vertical' ? display.workArea.height : display.workArea.width;
  const per = orientation === 'vertical' ? metrics.dipPerMm.y : metrics.dipPerMm.x;
  const mm = Math.floor((dip / per - 12) / 10) * 10; // arredonda para cm cheio
  return Math.max(MIN_LENGTH_MM, Math.min(ABS_MAX_LENGTH_MM, mm));
}

function layoutFor(metrics) {
  const c = cfg();
  const lengthMm = Math.min(Math.max(c.lengthMm, MIN_LENGTH_MM), maxLengthMm(metrics, c.orientation));
  const size = RM.rulerWindowSize({ lengthMm, orientation: c.orientation, dipPerMm: metrics.dipPerMm });
  return { lengthMm, size };
}

function initialPosition() {
  const c = cfg();
  if (c.x != null && c.y != null) {
    const visible = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return c.x >= a.x - 50 && c.y >= a.y - 50 && c.x < a.x + a.width - 50 && c.y < a.y + a.height - 50;
    });
    if (visible) return { x: c.x, y: c.y };
  }
  const a = screen.getPrimaryDisplay().workArea;
  return { x: Math.round(a.x + a.width / 2 - 300), y: Math.round(a.y + a.height / 2 - 60) };
}

function payload() {
  const metrics = dm.metricsForBounds(win.getBounds());
  const { lengthMm } = layoutFor(metrics);
  return { config: { ...cfg(), lengthMm }, metrics, maxLengthMm: maxLengthMm(metrics, cfg().orientation) };
}

/** Recalcula o tamanho (ex.: mudou de monitor, mudou comprimento) e avisa a tela. */
function applyLayout() {
  if (!isOpen()) return;
  const b = win.getBounds();
  const metrics = dm.metricsForBounds(b);
  const { size } = layoutFor(metrics);
  if (b.width !== size.width || b.height !== size.height) {
    // cresceu/girou: mantém a posição, mas puxa para dentro da tela se passar da borda
    const area = screen.getDisplayMatching(b).workArea;
    const x = Math.max(area.x, Math.min(b.x, area.x + area.width - size.width));
    const y = Math.max(area.y, Math.min(b.y, area.y + area.height - size.height));
    win.setBounds({ x, y, width: size.width, height: size.height });
  }
  win.webContents.send('ruler:update', payload());
  refreshSettings();
}

function open() {
  if (isOpen()) {
    win.show();
    win.focus();
    return;
  }
  const pos = initialPosition();
  const metrics = dm.metricsForBounds({ ...pos, width: 1, height: 1 });
  const { size } = layoutFor(metrics);

  win = new BrowserWindow({
    ...pos,
    ...size,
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
  win.loadFile(path.join(RENDERER, 'ruler', 'index.html'));
  win.once('ready-to-show', () => {
    win.show();
    applyLayout();
  });

  win.on('moved', () => {
    const b = win.getBounds();
    store.update({ ruler: { x: b.x, y: b.y } });
    applyLayout();
  });
  win.on('closed', () => {
    win = null;
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
  });
}

function reassertTop() {
  if (isOpen()) win.setAlwaysOnTop(true, 'screen-saver');
}

function close() {
  if (isOpen()) win.close();
}

function nudge(dx, dy) {
  if (!isOpen()) return;
  const [x, y] = win.getPosition();
  win.setPosition(x + dx, y + dy);
  store.update({ ruler: { x: x + dx, y: y + dy } });
  // 'moved' não dispara com setPosition no Windows → recalcula manualmente
  applyLayout();
}

/* ---------------- Configurações ---------------- */

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  // abre perto da régua
  let x;
  let y;
  if (isOpen()) {
    const b = win.getBounds();
    const area = screen.getDisplayMatching(b).workArea;
    x = Math.min(Math.max(b.x + b.width - 440, area.x), area.x + area.width - 440);
    y = b.y + b.height + 12;
    if (y + 640 > area.y + area.height) y = Math.max(area.y, b.y - 652);
  }
  settingsWin = new BrowserWindow({
    width: 440,
    height: 640,
    x,
    y,
    title: 'Régua — Configurações',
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
  settingsWin.loadFile(path.join(RENDERER, 'settings', 'index.html'));
  settingsWin.once('ready-to-show', () => settingsWin.show());
  settingsWin.on('moved', refreshSettings);
  settingsWin.on('closed', () => {
    settingsWin = null;
  });
}

function settingsState() {
  const rulerMetrics = isOpen() ? dm.metricsForBounds(win.getBounds()) : dm.metricsFor(screen.getPrimaryDisplay());
  const settingsMetrics = settingsWin && !settingsWin.isDestroyed() ? dm.metricsForBounds(settingsWin.getBounds()) : rulerMetrics;
  const { lengthMm } = layoutFor(rulerMetrics);
  return {
    config: { ...cfg(), lengthMm },
    rulerMetrics,
    settingsMetrics,
    sameDisplay: rulerMetrics.key === settingsMetrics.key,
    maxLengthMm: maxLengthMm(rulerMetrics, cfg().orientation),
    minLengthMm: MIN_LENGTH_MM
  };
}

function refreshSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('settings:refresh', settingsState());
}

function updateConfig(patch) {
  const allowed = {};
  if (typeof patch.lengthMm === 'number' && isFinite(patch.lengthMm)) allowed.lengthMm = Math.round(patch.lengthMm * 10) / 10;
  if (patch.orientation === 'horizontal' || patch.orientation === 'vertical') allowed.orientation = patch.orientation;
  if (['cm', 'mm', 'in'].includes(patch.unit)) allowed.unit = patch.unit;
  if (typeof patch.opacity === 'number') allowed.opacity = Math.min(1, Math.max(0.3, patch.opacity));
  if (typeof patch.color === 'string' && /^#[0-9a-f]{6}$/i.test(patch.color)) allowed.color = patch.color;
  store.update({ ruler: allowed });
  applyLayout();
  refreshSettings();
  return settingsState();
}

function metricsByTarget(target) {
  const s = settingsState();
  return target === 'settings' ? s.settingsMetrics : s.rulerMetrics;
}

function nudgeCalibration(target, step) {
  const m = metricsByTarget(target);
  dm.setCalibration(m.key, m.factor * (1 + step));
  applyLayout();
  refreshSettings();
  return settingsState();
}

function calibrateFromMeasure(expectedMm, measuredMm) {
  const m = metricsByTarget('ruler');
  dm.setCalibration(m.key, RM.calibrationFromMeasurement(m.factor, expectedMm, measuredMm));
  applyLayout();
  refreshSettings();
  return settingsState();
}

function resetCalibration(target) {
  const m = metricsByTarget(target);
  dm.setCalibration(m.key, 1);
  applyLayout();
  refreshSettings();
  return settingsState();
}

function closeSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
}

module.exports = {
  open,
  close,
  isOpen,
  reassertTop,
  nudge,
  payload,
  applyLayout,
  openSettings,
  closeSettings,
  settingsState,
  updateConfig,
  nudgeCalibration,
  calibrateFromMeasure,
  resetCalibration
};
