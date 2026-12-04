'use strict';
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, Menu, Tray, screen, nativeImage } = require('electron');
const store = require('./store');
const dm = require('./display-metrics');
const tools = require('./tools');
const ruler = require('./tools/ruler');
const postit = require('./tools/postit');
const updater = require('./updater');

const COLLAPSED = 64; // tamanho do ícone (DIPs)
const EXPANDED = 300; // diâmetro do "sol" aberto
const PRELOAD = path.join(__dirname, 'preload.js');

let launcher = null;
let tray = null;
let expanded = false;
let collapsedPos = null; // posição do ícone antes de abrir o sol
let drag = null;
let updateAvailable = false;

// Só uma cópia aberta por vez.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (launcher) {
      launcher.show();
      setExpanded(true);
    }
  });
}

app.setAppUserModelId('com.onigui.canivetesuico');

/* ---------------- Ícone flutuante ---------------- */

function clampToWorkArea(b) {
  const area = screen.getDisplayMatching(b).workArea;
  return {
    ...b,
    x: Math.min(Math.max(b.x, area.x), area.x + area.width - b.width),
    y: Math.min(Math.max(b.y, area.y), area.y + area.height - b.height)
  };
}

function initialLauncherPos() {
  const { x, y } = store.get().launcher;
  if (x != null && y != null) return clampToWorkArea({ x, y, width: COLLAPSED, height: COLLAPSED });
  const a = screen.getPrimaryDisplay().workArea;
  return { x: a.x + a.width - COLLAPSED - 24, y: a.y + Math.round(a.height * 0.35), width: COLLAPSED, height: COLLAPSED };
}

function createLauncher() {
  const b = initialLauncherPos();
  launcher = new BrowserWindow({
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
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  // nível mais alto possível: fica acima até de janelas "sempre no topo" comuns
  launcher.setAlwaysOnTop(true, 'screen-saver');
  launcher.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  launcher.loadFile(path.join(__dirname, '..', 'renderer', 'launcher', 'index.html'));
  launcher.once('ready-to-show', () => launcher.showInactive());
  launcher.on('blur', () => setExpanded(false));
  launcher.on('closed', () => {
    launcher = null;
  });

  // Algumas janelas (jogos, vídeos em tela cheia) "roubam" o topo; reafirma periodicamente.
  setInterval(() => {
    if (launcher && !launcher.isDestroyed()) launcher.setAlwaysOnTop(true, 'screen-saver');
    ruler.reassertTop();
    postit.reassertTop();
  }, 3000);
}

function setExpanded(value) {
  if (!launcher || launcher.isDestroyed() || value === expanded) return;
  expanded = value;
  if (value) {
    const b = launcher.getBounds();
    collapsedPos = { x: b.x, y: b.y };
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    const target = clampToWorkArea({
      x: Math.round(cx - EXPANDED / 2),
      y: Math.round(cy - EXPANDED / 2),
      width: EXPANDED,
      height: EXPANDED
    });
    launcher.setBounds(target);
    launcher.focus();
    launcher.webContents.send('launcher:collapse', false);
  } else {
    launcher.webContents.send('launcher:collapse', true);
    const pos = collapsedPos || launcher.getBounds();
    launcher.setBounds({ x: pos.x, y: pos.y, width: COLLAPSED, height: COLLAPSED });
  }
}

/* ---------------- Arrastar o ícone ---------------- */

function dragStart() {
  if (!launcher || expanded) return;
  const [wx, wy] = launcher.getPosition();
  const c = screen.getCursorScreenPoint();
  drag = { wx, wy, cx: c.x, cy: c.y, moved: false };
  // Acompanha o cursor pelo processo principal: funciona mesmo se o mouse sair da janela.
  drag.timer = setInterval(dragMove, 8);
}

function dragMove() {
  if (!drag || !launcher) return;
  const c = screen.getCursorScreenPoint();
  const dx = c.x - drag.cx;
  const dy = c.y - drag.cy;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return; // tolerância: ainda é um clique
  drag.moved = true;
  launcher.setBounds({ x: drag.wx + dx, y: drag.wy + dy, width: COLLAPSED, height: COLLAPSED });
}

function dragEnd() {
  if (!drag) return { moved: false };
  clearInterval(drag.timer);
  dragMove();
  const moved = drag.moved;
  drag = null;
  if (moved && launcher) {
    // se soltou meio para fora da tela, puxa de volta para dentro
    const b = clampToWorkArea(launcher.getBounds());
    launcher.setBounds(b);
    store.update({ launcher: { x: b.x, y: b.y } });
  }
  return { moved };
}

/* ---------------- Menu (clique direito / bandeja) ---------------- */

function buildMenu() {
  const s = store.get();
  return Menu.buildFromTemplate([
    {
      label: 'Ferramentas',
      submenu: tools.list().map((t) => ({ label: t.name, click: () => tools.open(t.id) }))
    },
    { type: 'separator' },
    {
      label: updateAvailable ? '⬆ Atualização disponível — instalar' : 'Verificar atualizações',
      click: () => updater.check(true)
    },
    {
      label: 'Iniciar com o Windows',
      type: 'checkbox',
      checked: !!s.autoStart,
      click: (item) => {
        store.update({ autoStart: item.checked });
        applyAutoStart();
      }
    },
    {
      label: 'Recentralizar ícone',
      click: () => {
        const a = screen.getPrimaryDisplay().workArea;
        setExpanded(false);
        const pos = { x: a.x + a.width - COLLAPSED - 24, y: a.y + Math.round(a.height * 0.35) };
        launcher.setBounds({ ...pos, width: COLLAPSED, height: COLLAPSED });
        store.update({ launcher: pos });
      }
    },
    { type: 'separator' },
    { label: `Versão ${app.getVersion()}`, enabled: false },
    { label: 'Sair', click: () => app.quit() }
  ]);
}

function trayIconPath() {
  const packaged = path.join(process.resourcesPath || '', 'tray.png');
  if (app.isPackaged && fs.existsSync(packaged)) return packaged;
  return path.join(__dirname, '..', '..', 'build', 'tray.png');
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(trayIconPath()));
  tray.setToolTip('Canivete Suíço');
  tray.on('click', () => {
    if (!launcher) return;
    launcher.show();
    setExpanded(!expanded);
  });
  tray.on('right-click', () => tray.popUpContextMenu(buildMenu()));
}

function applyAutoStart() {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: !!store.get().autoStart });
}

function setBadge(v) {
  updateAvailable = v;
  if (launcher && !launcher.isDestroyed()) launcher.webContents.send('launcher:update-badge', v);
  if (tray) tray.setToolTip(v ? 'Canivete Suíço — atualização disponível' : 'Canivete Suíço');
}

/* ---------------- IPC ---------------- */

function registerIpc() {
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('tools:list', () => tools.list());
  ipcMain.handle('tools:open', (_e, id) => {
    setExpanded(false);
    tools.open(id);
  });

  ipcMain.handle('launcher:set-expanded', (_e, v) => setExpanded(!!v));
  ipcMain.handle('launcher:drag-start', () => dragStart());
  ipcMain.handle('launcher:drag-move', () => dragMove());
  ipcMain.handle('launcher:drag-end', () => dragEnd());
  ipcMain.handle('launcher:context-menu', () => {
    setExpanded(false);
    buildMenu().popup({ window: launcher });
  });

  ipcMain.handle('ruler:get-state', () => (ruler.isOpen() ? ruler.payload() : null));
  ipcMain.handle('ruler:close', () => ruler.close());
  ipcMain.handle('ruler:open-settings', () => ruler.openSettings());
  ipcMain.handle('ruler:nudge', (_e, dx, dy) => ruler.nudge(Number(dx) || 0, Number(dy) || 0));

  ipcMain.handle('settings:get', () => ruler.settingsState());
  ipcMain.handle('settings:update-ruler', (_e, patch) => ruler.updateConfig(patch || {}));
  ipcMain.handle('settings:nudge-calibration', (_e, target, step) => ruler.nudgeCalibration(target, Number(step) || 0));
  ipcMain.handle('settings:calibrate-from-measure', (_e, expectedMm, measuredMm) =>
    ruler.calibrateFromMeasure(Number(expectedMm), Number(measuredMm))
  );
  ipcMain.handle('settings:reset-calibration', (_e, target) => ruler.resetCalibration(target));
  ipcMain.handle('settings:close', () => ruler.closeSettings());

  // dicas de primeiro uso
  // cada dica aparece numa janela só por vez (ex.: com várias notas abertas, só na primeira)
  const tipsShownNow = new Set();
  ipcMain.handle('tips:should-show', (_e, key) => {
    const k = String(key);
    if (store.get().tipsSeen[k] || tipsShownNow.has(k)) return false;
    tipsShownNow.add(k);
    return true;
  });
  ipcMain.handle('tips:dismiss', (_e, key) => store.update({ tipsSeen: { [String(key)]: true } }));

  // Post-it
  ipcMain.handle('postit:get', (_e, id) => postit.get(id));
  ipcMain.handle('postit:set-text', (_e, id, text) => postit.setText(id, text));
  ipcMain.handle('postit:update', (_e, id, patch) => postit.update(id, patch || {}));
  ipcMain.handle('postit:new', (_e, fromId) => {
    postit.create(fromId);
  });
  ipcMain.handle('postit:hide', (_e, id) => postit.hide(id));
  ipcMain.handle('postit:delete', (_e, id) => postit.remove(id));
  ipcMain.handle('postit:resize-start', (_e, id) => postit.resizeStart(id));
  ipcMain.handle('postit:resize-end', () => postit.resizeEnd());
  ipcMain.handle('postit:start-pick', (_e, id) => postit.startPick(id));
  ipcMain.handle('postit:cancel-pick', (_e, id) => postit.cancelPick(id));
  ipcMain.handle('postit:unpin', (_e, id) => postit.unpin(id));
  ipcMain.handle('postit:open-settings', (_e, id) => postit.openSettings(id));
  ipcMain.handle('postit:close-settings', () => postit.closeSettings());
}

/* ---------------- Ciclo de vida ---------------- */

app.whenReady().then(async () => {
  store.load();
  registerIpc();
  await dm.refreshMonitors();
  createLauncher();
  createTray();
  applyAutoStart();
  postit.init();
  updater.init({ setBadge });
  updater.showWhatsNewIfUpdated();

  // Monitor conectado/desconectado ou escala alterada → relê o EDID e reajusta a régua.
  let displayTimer = null;
  const onDisplaysChanged = () => {
    clearTimeout(displayTimer);
    displayTimer = setTimeout(async () => {
      await dm.refreshMonitors();
      if (ruler.isOpen()) ruler.applyLayout();
    }, 800);
  };
  screen.on('display-added', onDisplaysChanged);
  screen.on('display-removed', onDisplaysChanged);
  screen.on('display-metrics-changed', onDisplaysChanged);
});

// O app vive na bandeja: fechar janelas não encerra o programa.
app.on('window-all-closed', () => {
  /* continua rodando na bandeja */
});
app.on('before-quit', () => {
  store.flush();
  require('./window-watcher')._stop();
});
