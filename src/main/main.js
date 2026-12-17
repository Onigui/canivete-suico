'use strict';
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, Menu, Tray, screen, nativeImage, shell, dialog } = require('electron');
const store = require('./store');
const dm = require('./display-metrics');
const tools = require('./tools');
const ruler = require('./tools/ruler');
const postit = require('./tools/postit');
const sentinel = require('./tools/sentinel');
const translator = require('./tools/translator');
const calculator = require('./tools/calculator');
const shelf = require('./tools/shelf');
const steps = require('./tools/steps');
const docfill = require('./tools/docfill');
const updater = require('./updater');
const edition = require('./edition');
const backup = require('./backup');

// A janela do ícone tem SEMPRE o tamanho do sol aberto e nunca é redimensionada
// (redimensionar fazia o Windows mostrar por 1 quadro o desenho antigo fora do lugar).
// Fechada, ela é invisível e "atravessável": só o círculo do ícone recebe o mouse.
const SIZE = 300; // lado da janela = diâmetro do sol (DIPs)
const HALF = SIZE / 2;
const EDGE = 36; // distância mínima do centro do ícone até a borda da tela
const PRELOAD = path.join(__dirname, 'preload.js');

let launcher = null;
let tray = null;
let expanded = false;
let drag = null;
let hoverIcon = false;
let dropHover = false; // cursor sobre o ícone (para aceitar coisas soltas nele)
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

// Corretor ortográfico: no Windows o Electron usa o corretor do sistema, que só tem os idiomas instalados
// no Windows (muitas vezes só inglês). Usa o dicionário do próprio Chromium, com português sempre disponível.
app.commandLine.appendSwitch('disable-features', 'WinUseBrowserSpellChecker');

// quando uma janela de configuração/Central aparece ou ganha foco, ela vai para a frente na hora
app.on('browser-window-created', (_e, w) => {
  const raiseSoon = () => setTimeout(raiseDialogs, 50);
  w.on('show', raiseSoon);
  w.on('focus', raiseSoon);
});

/* ---------------- Ícone flutuante ---------------- */

/** Mantém o centro do ícone dentro da área útil da tela (a janela invisível pode passar da borda). */
function clampCenter(cx, cy) {
  const a = screen.getDisplayNearestPoint({ x: Math.round(cx), y: Math.round(cy) }).workArea;
  return {
    cx: Math.round(Math.min(Math.max(cx, a.x + EDGE), a.x + a.width - EDGE)),
    cy: Math.round(Math.min(Math.max(cy, a.y + EDGE), a.y + a.height - EDGE))
  };
}

function defaultCenter() {
  const a = screen.getPrimaryDisplay().workArea;
  return { cx: a.x + a.width - 56, cy: a.y + Math.round(a.height * 0.35) + 32 };
}

function savedCenter() {
  const l = store.get().launcher;
  if (l.cx != null && l.cy != null) return clampCenter(l.cx, l.cy);
  if (l.x != null && l.y != null) return clampCenter(l.x + 32, l.y + 32); // posição salva pela v0.1/0.2
  return defaultCenter();
}

function boundsForCenter({ cx, cy }) {
  return { x: Math.round(cx - HALF), y: Math.round(cy - HALF), width: SIZE, height: SIZE };
}

function currentCenter() {
  const b = launcher.getBounds();
  return { cx: b.x + HALF, cy: b.y + HALF };
}

function moveTo(center) {
  launcher.setBounds(boundsForCenter(center));
}

/** Liga/desliga o "atravessar cliques" conforme o estado. */
function updateClickThrough() {
  if (!launcher || launcher.isDestroyed()) return;
  const interactive = expanded || hoverIcon || dropHover || !!drag;
  launcher.setIgnoreMouseEvents(!interactive, { forward: true });
}

function createLauncher() {
  launcher = new BrowserWindow({
    ...boundsForCenter(savedCenter()),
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
  updateClickThrough();
  launcher.loadFile(path.join(__dirname, '..', 'renderer', 'launcher', 'index.html'));
  launcher.once('ready-to-show', () => launcher.showInactive());
  launcher.on('blur', () => setExpanded(false));
  launcher.on('closed', () => {
    launcher = null;
  });
  shelf.setLauncherInfo(() => currentCenter());

  // Soltar coisas no ícone: durante um arraste do Windows o mouse não chega à janela "atravessável",
  // então o processo principal olha a posição do cursor e libera o ícone quando ele passa por cima.
  setInterval(() => {
    if (!launcher || launcher.isDestroyed() || expanded || drag || !launcher.isVisible()) {
      if (dropHover) setDropHover(false);
      return;
    }
    const c = screen.getCursorScreenPoint();
    const { cx, cy } = currentCenter();
    const over = Math.hypot(c.x - cx, c.y - cy) <= 34 && shelf.iconDropEnabled();
    if (over !== dropHover) setDropHover(over);
  }, 90);

  // Algumas janelas (jogos, vídeos em tela cheia) "roubam" o topo; reafirma periodicamente.
  setInterval(() => {
    if (launcher && !launcher.isDestroyed()) launcher.setAlwaysOnTop(true, 'screen-saver');
    ruler.reassertTop();
    postit.reassertTop();
    sentinel.reassertTop();
    translator.reassertTop();
    calculator.reassertTop();
    shelf.reassertTop();
    steps.reassertTop();
    raiseDialogs(); // configurações e Central sempre na frente das ferramentas
  }, 3000);
}

/** Espaço livre (DIPs) do centro do ícone até cada borda da tela: o sol abre os raios para o lado livre. */
function freeSpace() {
  const { cx, cy } = currentCenter();
  const a = screen.getDisplayNearestPoint({ x: Math.round(cx), y: Math.round(cy) }).workArea;
  return { left: cx - a.x, right: a.x + a.width - cx, up: cy - a.y, down: a.y + a.height - cy };
}

/**
 * Janelas de configuração, a Central de notas e a barra da página da Sentinela ficam SEMPRE na frente
 * das ferramentas (tradução, notas, sentinelas), que também são "sempre por cima".
 * Chamado depois de reafirmar as ferramentas e quando uma dessas janelas aparece.
 */
const DIALOG_PAGES = /(settings|postit-central|sentinel-page)\/index\.html/;
function raiseDialogs() {
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed() || !w.isVisible()) continue;
    if (!DIALOG_PAGES.test(w.webContents.getURL())) continue;
    w.setAlwaysOnTop(true, 'screen-saver');
    w.moveTop();
  }
}

function setExpanded(value) {
  if (!launcher || launcher.isDestroyed() || value === expanded) return;
  expanded = value;
  // nada de mudar tamanho/posição: só o desenho muda
  launcher.webContents.send('launcher:collapse', !value, value ? freeSpace() : null);
  updateClickThrough();
  if (value) launcher.focus();
}

/* ---------------- Arrastar o ícone ---------------- */

function dragStart() {
  if (!launcher || expanded) return;
  const [wx, wy] = launcher.getPosition();
  const c = screen.getCursorScreenPoint();
  drag = { wx, wy, cx: c.x, cy: c.y, moved: false };
  updateClickThrough();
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
  launcher.setBounds({ x: drag.wx + dx, y: drag.wy + dy, width: SIZE, height: SIZE });
}

function dragEnd() {
  if (!drag) return { moved: false };
  clearInterval(drag.timer);
  dragMove();
  const moved = drag.moved;
  drag = null;
  if (moved && launcher) {
    // se soltou com o ícone fora da tela, puxa de volta para dentro
    const { cx, cy } = currentCenter();
    const c = clampCenter(cx, cy);
    moveTo(c);
    store.update({ launcher: { cx: c.cx, cy: c.cy } });
  }
  updateClickThrough();
  return { moved };
}

function setDropHover(v) {
  dropHover = v;
  updateClickThrough();
  if (launcher && !launcher.isDestroyed()) launcher.webContents.send('launcher:drop-hover', v);
}

function setHoverIcon(v) {
  hoverIcon = !!v;
  updateClickThrough();
}

/* ---------------- Menu (clique direito / bandeja) ---------------- */

function buildMenu() {
  const s = store.get();
  return Menu.buildFromTemplate([
    {
      label: 'Ferramentas',
      submenu: tools.list().map((t) => ({ label: t.name, click: () => tools.open(t.id) }))
    },
    { label: 'Central de notas (Post-it)', click: () => postit.openCentral() },
    ...(sentinel.count()
      ? [{ label: `Encerrar todas as Sentinelas (${sentinel.count()})`, click: () => { sentinel.cancelSelect(); sentinel.close(); } }]
      : []),
    { type: 'separator' },
    edition.isStore()
      ? { label: 'Atualizações (Microsoft Store)', click: () => edition.openStorePage() }
      : { label: updateAvailable ? '⬆ Atualização disponível — instalar' : 'Verificar atualizações', click: () => updater.check(true) },
    edition.isStore()
      ? { label: 'Iniciar com o Windows…', click: () => edition.openStartupSettings() }
      : {
          label: 'Iniciar com o Windows',
          type: 'checkbox',
          checked: !!s.autoStart,
          click: (item) => {
            store.update({ autoStart: item.checked });
            applyAutoStart();
          }
        },
    {
      label: 'Cópia de segurança',
      submenu: [
        { label: 'Fazer cópia de segurança agora', click: () => makeBackup() },
        { label: 'Restaurar uma cópia…', click: () => restoreBackup() },
        { label: 'Abrir a pasta das cópias', click: () => shell.openPath(ensureDir(backup.backupDir())) }
      ]
    },
    {
      label: 'Recentralizar ícone',
      click: () => {
        setExpanded(false);
        const c = defaultCenter();
        moveTo(c);
        store.update({ launcher: c });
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
  if (!app.isPackaged || edition.isStore()) return; // na Store, o Windows cuida (StartupTask)
  app.setLoginItemSettings({ openAtLogin: !!store.get().autoStart });
}

/* ---------------- cópia de segurança e mudança para a Microsoft Store ---------------- */

function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
  return d;
}

async function makeBackup() {
  try {
    const r = backup.create();
    const res = await dialog.showMessageBox({
      type: 'info',
      title: 'Cópia de segurança',
      message: 'Cópia de segurança feita.',
      detail: `${r.count} arquivo(s) guardado(s) em:\n${r.file}`,
      buttons: ['OK', 'Mostrar na pasta'],
      noLink: true
    });
    if (res.response === 1) shell.showItemInFolder(r.file);
  } catch (e) {
    dialog.showMessageBox({ type: 'error', title: 'Cópia de segurança', message: 'Não deu para fazer a cópia.', detail: e.message });
  }
}

async function restoreBackup(file) {
  if (!file) {
    const pick = await dialog.showOpenDialog({
      title: 'Escolher a cópia de segurança do Canivete',
      defaultPath: ensureDir(backup.backupDir()),
      filters: [{ name: 'Cópia de segurança do Canivete', extensions: ['zip'] }],
      properties: ['openFile']
    });
    if (pick.canceled || !pick.filePaths[0]) return;
    file = pick.filePaths[0];
  }
  const meta = backup.inspect(file);
  if (!meta) return dialog.showMessageBox({ type: 'error', title: 'Restaurar', message: 'Este arquivo não é uma cópia de segurança do Canivete.' });
  const ok = await dialog.showMessageBox({
    type: 'question',
    title: 'Restaurar cópia de segurança',
    message: 'Trocar os dados atuais pelos da cópia?',
    detail: `Cópia de ${new Date(meta.createdAt).toLocaleString('pt-BR')} (versão ${meta.version}). O que existe agora fica guardado numa cópia antes. O Canivete reinicia no fim.`,
    buttons: ['Restaurar e reiniciar', 'Cancelar'],
    cancelId: 1,
    noLink: true
  });
  if (ok.response !== 0) return;
  try {
    postit.flush && postit.flush();
    backup.restore(file);
    app.relaunch();
    app.exit(0);
  } catch (e) {
    dialog.showMessageBox({ type: 'error', title: 'Restaurar', message: 'Não deu para restaurar.', detail: e.message });
  }
}

/**
 * Versão antiga (GitHub), quando a da Store estiver no ar: faz a cópia de segurança e mostra o caminho da loja.
 * Na versão da Store, na primeira abertura: se não tem dados ainda e existe uma cópia, oferece trazer.
 */
async function editionStartup() {
  const s = store.get();
  if (edition.isStore()) {
    if (s.storeImportAsked) return;
    store.update({ storeImportAsked: true });
    const hasData = !!s.lastVersion; // já abriu antes (ou o Windows já mostrou os dados da versão antiga)
    const last = backup.latest();
    if (hasData || !last) return;
    const meta = backup.inspect(last);
    if (!meta) return;
    const r = await dialog.showMessageBox({
      type: 'question',
      title: 'Bem-vindo ao Canivete Suíço',
      message: 'Trazer suas notas, modelos e configurações da versão anterior?',
      detail: `Encontrei uma cópia de segurança de ${new Date(meta.createdAt).toLocaleString('pt-BR')}.`,
      buttons: ['Trazer meus dados', 'Começar do zero'],
      cancelId: 1,
      noLink: true
    });
    if (r.response === 0) restoreBackup(last);
    return;
  }
  if (!edition.migrateToStore() || (!app.isPackaged && !process.env.CANIVETE_TEST)) return;
  const today = new Date().toISOString().slice(0, 10);
  if (s.storeNagDay === today) return; // no máximo uma vez por dia
  store.update({ storeNagDay: today });
  let saved = null;
  try {
    saved = backup.create();
  } catch (e) {
    console.error('Cópia para a Store', e);
  }
  const r = await dialog.showMessageBox({
    type: 'info',
    title: 'O Canivete Suíço agora está na Microsoft Store',
    message: 'O Canivete agora é instalado e atualizado pela Microsoft Store.',
    detail:
      'As próximas novidades só chegam por lá. ' +
      (saved ? `Seus dados já estão guardados numa cópia de segurança (${saved.file}); a versão da Store traz tudo na primeira vez que abrir. ` : '') +
      'Depois de instalar pela Store, desinstale esta versão em Configurações → Aplicativos.',
    buttons: ['Abrir a Microsoft Store', 'Depois'],
    cancelId: 1,
    noLink: true
  });
  if (r.response === 0) shell.openExternal(edition.storeWebUrl());
}

function setBadge(v) {
  updateAvailable = v;
  if (launcher && !launcher.isDestroyed()) launcher.webContents.send('launcher:update-badge', v);
  if (tray) tray.setToolTip(v ? 'Canivete Suíço — atualização disponível' : 'Canivete Suíço');
}

/* ---------------- IPC ---------------- */

function registerIpc() {
  // Preenchedor de documentos
  ipcMain.handle('docfill:get', () => docfill.state());
  ipcMain.handle('docfill:add', (_e, p) => docfill.addTemplates(p || {}));
  ipcMain.handle('docfill:pick', (_e, folder) => docfill.pickTemplates(folder || ''));
  ipcMain.handle('docfill:folder-new', (_e, p) => docfill.createFolder(p));
  ipcMain.handle('docfill:folder-rename', (_e, p, name) => docfill.renameFolder(p, name));
  ipcMain.handle('docfill:folder-delete', (_e, p) => docfill.deleteFolder(p));
  ipcMain.handle('docfill:move', (_e, id, folder) => docfill.moveTemplate(id, folder));
  ipcMain.handle('docfill:sheet-pick', () => docfill.pickSheet());
  ipcMain.handle('docfill:sheet-open', (_e, file, sheet) => docfill.openSheet(file, sheet));
  ipcMain.handle('docfill:batch', (_e, p) => docfill.generateBatch(p || {}));
  ipcMain.handle('docfill:remove', (_e, id) => docfill.removeTemplate(id));
  ipcMain.handle('docfill:rename', (_e, id, name) => docfill.renameTemplate(id, name));
  ipcMain.handle('docfill:reveal', (_e, id) => docfill.revealTemplate(id));
  ipcMain.handle('docfill:fields', (_e, ids) => docfill.fieldsFor(ids, { remember: true }));
  ipcMain.handle('docfill:generate', (_e, p) => docfill.generate(p || {}));
  ipcMain.handle('docfill:preview', (_e, p) => docfill.preview(p || {}));
  ipcMain.handle('docfill:cep', (_e, cep) => docfill.lookupCep(cep));
  ipcMain.handle('docfill:cnpj', (_e, cnpj) => docfill.lookupCnpj(cnpj));
  ipcMain.handle('docfill:ficha-save', (_e, f) => docfill.saveFicha(f || {}));
  ipcMain.handle('docfill:ficha-get', (_e, id) => docfill.getFicha(id));
  ipcMain.handle('docfill:ficha-delete', (_e, id) => docfill.deleteFicha(id));
  ipcMain.handle('docfill:settings', (_e, patch) => docfill.updateSettings(patch || {}));
  ipcMain.handle('docfill:outdir', () => docfill.chooseOutDir());
  ipcMain.handle('docfill:opendir', () => docfill.openOutDir());
  ipcMain.handle('docfill:pin', (_e, on) => docfill.setPinned(on));
  ipcMain.handle('docfill:close', () => docfill.close());
  ipcMain.handle('docfill:pdf-engine', () => docfill.pdfEngine());
  ipcMain.handle('docfill:pick-screen', (_e, hint) => docfill.pickScreen(hint));

  // Gravador de passo a passo
  ipcMain.handle('steps:list', () => steps.listGuides());
  ipcMain.handle('steps:get', (_e, id) => steps.readGuide(id));
  ipcMain.handle('steps:image', (_e, id, file) => steps.image(id, file));
  ipcMain.handle('steps:save', (_e, patch) => steps.saveGuide(patch || {}));
  ipcMain.handle('steps:delete', (_e, id) => steps.deleteGuide(id));
  ipcMain.handle('steps:start', () => steps.start());
  ipcMain.handle('steps:bar', (_e, action) => steps.barAction(action));
  ipcMain.handle('steps:export', (_e, id, kind, html) => steps.exportGuide(id, kind, html));
  ipcMain.handle('steps:reveal', (_e, p) => {
    if (typeof p === 'string' && require('fs').existsSync(p)) require('electron').shell.showItemInFolder(p);
  });
  ipcMain.handle('steps:settings', (_e, patch) => steps.updateSettings(patch || {}));
  ipcMain.handle('steps:pin', (_e, on) => steps.setPinned(on));
  ipcMain.handle('steps:close', () => steps.close());

  // Prateleira
  ipcMain.handle('shelf:get', () => shelf.state());
  ipcMain.handle('shelf:drop', (_e, payload) => shelf.addDropped(payload || {}));
  ipcMain.handle('shelf:paste', () => shelf.paste());
  ipcMain.handle('shelf:remove', (_e, ids) => shelf.remove(ids));
  ipcMain.handle('shelf:clear', () => shelf.clear());
  ipcMain.handle('shelf:clear-missing', () => shelf.clearMissing());
  ipcMain.handle('shelf:after-drag', (_e, ids) => shelf.afterDragOut(ids));
  ipcMain.handle('shelf:open-item', (_e, id) => shelf.openItem(id));
  ipcMain.handle('shelf:reveal', (_e, id) => shelf.reveal(id));
  ipcMain.handle('shelf:copy', (_e, id) => shelf.copy(id));
  ipcMain.handle('shelf:icon', (_e, id) => shelf.icon(id));
  ipcMain.handle('shelf:settings', (_e, patch) => shelf.updateSettings(patch || {}));
  ipcMain.handle('shelf:close', () => shelf.close());
  ipcMain.on('shelf:drag-out', (e, ids) => shelf.dragOut(e.sender, ids));
  ipcMain.handle('launcher:drop', (_e, payload) => {
    if (!shelf.iconDropEnabled()) return { added: 0 };
    return shelf.dropOnIcon(payload || {});
  });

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
  ipcMain.handle('launcher:hover-icon', (_e, v) => setHoverIcon(v));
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
  ipcMain.handle('postit:delete', (_e, id) => postit.trash(id)); // vai para a Lixeira
  ipcMain.handle('postit:show', (_e, id) => postit.show(id));
  ipcMain.handle('postit:restore', (_e, id) => postit.restore(id));
  ipcMain.handle('postit:destroy-forever', (_e, id) => postit.destroyForever(id));
  ipcMain.handle('postit:empty-trash', () => postit.emptyTrash());
  ipcMain.handle('postit:open-central', () => postit.openCentral());
  ipcMain.handle('postit:central-get', () => postit.centralState());
  ipcMain.handle('postit:export', () => postit.exportNotes());
  ipcMain.handle('postit:import', () => postit.importNotes());
  // Calculadora de rascunho
  ipcMain.handle('calc:get', () => calculator.state());
  ipcMain.handle('calc:set-text', (_e, id, text) => calculator.setText(id, text));
  ipcMain.handle('calc:new-sheet', () => calculator.newSheet());
  ipcMain.handle('calc:select', (_e, id) => calculator.select(id));
  ipcMain.handle('calc:rename', (_e, id, name) => calculator.rename(id, name));
  ipcMain.handle('calc:delete-sheet', (_e, id) => calculator.removeSheet(id));
  ipcMain.handle('calc:settings', (_e, patch) => calculator.updateSettings(patch || {}));
  ipcMain.handle('calc:copy', (_e, text) => calculator.copy(text));
  ipcMain.handle('calc:close', () => calculator.close());
  ipcMain.handle('calc:example', () => calculator.EXAMPLE);

  // Tradutor no lugar
  ipcMain.handle('translate:window-at', (_e, x, y) => translator.windowAt({ x: Number(x) || 0, y: Number(y) || 0 }));
  ipcMain.handle('translate:selected', (_e, r) => {
    if (!r) return null;
    translator.finishSelect({ x: Number(r.x) || 0, y: Number(r.y) || 0, width: Number(r.width) || 0, height: Number(r.height) || 0 });
    return true;
  });
  ipcMain.handle('translate:cancel-select', () => translator.cancelSelect());
  // marcar área para "pegar da tela"
  ipcMain.handle('pick:window-at', (_e, x, y) => require('./screen-pick').windowAt({ x: Number(x) || 0, y: Number(y) || 0 }));
  ipcMain.handle('pick:selected', (_e, r) => require('./screen-pick').finish(r && r.width ? r : null));
  ipcMain.handle('pick:cancel-select', () => require('./screen-pick').finish(null));
  ipcMain.handle('translate:copy', (_e, id, which) => translator.copy(id, which));
  ipcMain.handle('translate:again', (_e, id) => translator.retranslate(id));
  ipcMain.handle('translate:close', (_e, id) => translator.closeResult(id));
  ipcMain.handle('translate:open-settings', () => translator.openSettings());
  ipcMain.handle('translate:close-settings', () => translator.closeSettings());
  ipcMain.handle('translate:update', (_e, patch) => translator.update(patch || {}));
  ipcMain.handle('translate:get-settings', () => translator.getSettings());
  ipcMain.handle('translate:hello', (_e, id) => translator.hello(id));

  // Sentinela de tela
  const num = (v) => Number(v) || 0;
  ipcMain.handle('sentinel:window-at', (_e, x, y) => sentinel.windowAt({ x: num(x), y: num(y) }));
  ipcMain.handle('sentinel:selected', (_e, r) => {
    if (!r) return null;
    sentinel.finishSelect({ x: num(r.x), y: num(r.y), width: num(r.width), height: num(r.height) });
    return true;
  });
  ipcMain.handle('sentinel:cancel-select', () => sentinel.cancelSelect());
  ipcMain.handle('sentinel:can-sample', (_e, id) => sentinel.canSample(id));
  ipcMain.handle('sentinel:alert', (_e, id, info) => sentinel.onAlert(id, { changed: num(info && info.changed) }));
  ipcMain.handle('sentinel:toggle', (_e, id) => sentinel.toggle(id));
  ipcMain.handle('sentinel:capture-failed', (_e, id) => sentinel.captureFailed(id));
  ipcMain.handle('sentinel:view-page', (_e, id) => sentinel.viewPage(id));
  ipcMain.handle('sentinel:hello', (_e, id) => sentinel.hello(id));
  ipcMain.handle('sentinel-page:mark', (_e, id) => sentinel.markPage(id));
  ipcMain.handle('sentinel-page:reload', (_e, id) => sentinel.reloadPage(id));
  ipcMain.handle('sentinel-page:cancel', (_e, id) => sentinel.cancelPage(id));
  ipcMain.handle('sentinel:remove', (_e, id) => sentinel.remove(id));
  ipcMain.handle('sentinel:update', (_e, id, patch) => sentinel.update(id, patch || {}));
  ipcMain.handle('sentinel:get', (_e, id) => sentinel.get(id));
  ipcMain.handle('sentinel:hover', (_e, id, v) => sentinel.setHover(id, !!v));
  ipcMain.handle('sentinel:drag-start', (_e, id) => sentinel.dragStart(id));
  ipcMain.handle('sentinel:drag-end', () => sentinel.dragEnd());
  ipcMain.handle('sentinel:open-settings', (_e, id) => sentinel.openSettings(id));
  ipcMain.handle('sentinel:close-settings', () => sentinel.closeSettings());
  ipcMain.handle('sentinel:reselect', (_e, id) => {
    sentinel.closeSettings();
    sentinel.startSelect(id);
  });

  ipcMain.handle('postit:restore-backup', (_e, name) => {
    try {
      return { ok: true, count: postit.restoreBackup(String(name)) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });
  ipcMain.handle('postit:resize-start', (_e, id) => postit.resizeStart(id));
  ipcMain.handle('postit:resize-end', () => postit.resizeEnd());
  ipcMain.handle('postit:start-pick', (_e, id) => postit.startPick(id));
  ipcMain.handle('postit:cancel-pick', (_e, id) => postit.cancelPick(id));
  ipcMain.handle('postit:unpin', (_e, id) => postit.unpin(id));
  ipcMain.handle('postit:open-settings', (_e, id) => postit.openSettings(id));
  ipcMain.handle('postit:close-settings', () => postit.closeSettings());
}

/**
 * Dicionário de português embutido no instalador: copia para a pasta onde o Chromium procura
 * (userData/Dictionaries), assim o corretor funciona sem baixar nada e sem pacote de idioma do Windows.
 */
function installDictionary() {
  try {
    const name = 'pt-BR-3-0.bdic';
    const src = app.isPackaged ? path.join(process.resourcesPath, 'dict', name) : path.join(__dirname, '..', '..', 'build', 'dict', name);
    const dir = path.join(app.getPath('userData'), 'Dictionaries');
    const dst = path.join(dir, name);
    if (!fs.existsSync(src)) return;
    if (fs.existsSync(dst) && fs.statSync(dst).size === fs.statSync(src).size) return;
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(src, dst);
  } catch (e) {
    console.error('Corretor: não copiou o dicionário', e);
  }
}

// Ganchos para os testes automáticos (só com CANIVETE_TEST)
if (process.env.CANIVETE_TEST) global.__canivete = { buildMenu: () => buildMenu(), editionStartup: () => editionStartup() };

/* ---------------- Ciclo de vida ---------------- */

// Autoteste do app empacotado (rodado no GitHub antes de publicar): "Canivete Suíço.exe --selftest"
// Carrega todas as bibliotecas e cada ferramenta, e preenche um .docx de verdade. Resultado no código de saída
// e em %TEMP%/canivete-selftest.txt.
if (process.argv.includes('--selftest')) {
  app.whenReady().then(async () => {
    const lines = [];
    let ok = true;
    const step = async (name, fn) => {
      try {
        const r = await fn();
        lines.push(`OK   ${name}${r ? ' — ' + r : ''}`);
      } catch (e) {
        ok = false;
        lines.push(`ERRO ${name} — ${e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e}`);
      }
    };
    const pkg = require('../../package.json');
    for (const dep of Object.keys(pkg.dependencies || {})) await step(`biblioteca ${dep}`, () => (require(dep), ''));
    await step('docxtemplater/inspect-module', () => (require('docxtemplater/js/inspect-module.js'), ''));
    for (const t of require('./tools').all || []) await step(`ferramenta ${t.id}`, () => (t.module && typeof t.module.open === 'function' ? '' : Promise.reject(new Error('sem open()'))));
    await step('preencher .docx', async () => {
      const PizZip = require('pizzip');
      const zip = new PizZip();
      zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
      zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
      zip.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t xml:space="preserve">Nome: {{nome}} — {{valor|reais}}</w:t></w:r></w:p></w:body></w:document>');
      const Docx = require('docxtemplater');
      const Insp = require('docxtemplater/js/inspect-module.js');
      const im = new Insp();
      new Docx(new PizZip(zip.generate({ type: 'nodebuffer' })), { modules: [im], delimiters: { start: '{{', end: '}}' }, errorLogging: false });
      const tags = Object.keys(im.getAllTags());
      const D = require('../shared/docfill-logic');
      const fields = D.buildFields([tags.map((value) => ({ value }))]);
      const doc = new Docx(new PizZip(zip.generate({ type: 'nodebuffer' })), { delimiters: { start: '{{', end: '}}' }, parser: (t) => ({ get: (s) => s[t.trim()] }), errorLogging: false });
      doc.render(D.buildData(fields, { nome: 'teste', valor: '10,00' }));
      const html = (await require('mammoth').convertToHtml({ buffer: doc.getZip().generate({ type: 'nodebuffer' }) })).value;
      if (!html.includes('TESTE') || !html.includes('dez reais')) throw new Error('texto preenchido errado: ' + html);
      return tags.join(', ');
    });
    const out = (ok ? 'SELFTEST:OK' : 'SELFTEST:FALHOU') + '\n' + lines.join('\n');
    console.log(out);
    try {
      require('fs').writeFileSync(require('path').join(require('os').tmpdir(), 'canivete-selftest.txt'), out, 'utf8');
    } catch {
      /* sem pasta temporária */
    }
    app.exit(ok ? 0 : 1);
  });
} else if (process.argv.includes('--selftest-ocr')) {
  app.whenReady().then(async () => {
    try {
      const w = new BrowserWindow({ show: false, width: 520, height: 120, webPreferences: { offscreen: true } });
      await w.loadURL('data:text/html,' + encodeURIComponent('<body style="margin:0;padding:20px;background:#fff;font:22px sans-serif">Selftest reading works fine.</body>'));
      await new Promise((r) => setTimeout(r, 800));
      const img = (await w.webContents.capturePage()).resize({ width: 1560 });
      const res = await require('./ocr').recognize(img.toPNG(), ['eng']);
      console.log('SELFTEST-OCR:' + JSON.stringify(res.text) + ' paths=' + JSON.stringify(require('./ocr').paths()));
      app.exit(/Selftest reading works/i.test(res.text) ? 0 : 2);
    } catch (e) {
      console.log('SELFTEST-OCR-ERRO:' + (e && e.stack));
      app.exit(3);
    }
  });
} else app.whenReady().then(async () => {
  store.load();
  // corretor ortográfico das notas: só português do Brasil (dicionário próprio, baixado uma vez e guardado)
  installDictionary();
  try {
    const ses = require('electron').session.defaultSession;
    ses.setSpellCheckerEnabled(true);
    ses.setSpellCheckerLanguages(['pt-BR']);
  } catch (e) {
    console.error('Corretor: português indisponível', e);
  }
  registerIpc();
  await dm.refreshMonitors();
  createLauncher();
  createTray();
  applyAutoStart();
  postit.init();
  translator.init();
  updater.init({ setBadge });
  editionStartup().catch((e) => console.error('Edição', e));
  updater.showWhatsNewIfUpdated();

  // Monitor conectado/desconectado ou escala alterada → relê o EDID e reajusta a régua.
  let displayTimer = null;
  const onDisplaysChanged = () => {
    clearTimeout(displayTimer);
    displayTimer = setTimeout(async () => {
      await dm.refreshMonitors();
      if (ruler.isOpen()) ruler.applyLayout();
      // monitor desligado/resolução mudou: garante que o ícone continua visível
      if (launcher && !launcher.isDestroyed()) {
        const { cx, cy } = currentCenter();
        moveTo(clampCenter(cx, cy));
      }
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
  require('electron').globalShortcut.unregisterAll();
  store.flush();
  postit.flush();
  calculator.flush();
  shelf.flush();
  steps.shutdown();
  docfill.flush();
  require('./window-watcher')._stop();
});
