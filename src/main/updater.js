'use strict';
/**
 * Atualização automática via GitHub Releases.
 *  - Automática: verifica ao abrir e a cada 2 horas. Quando sai versão nova, OFERECE (com as novidades).
 *  - Manual: "Verificar atualizações" no menu (clique direito no ícone ou na bandeja).
 *  - Depois de atualizar: mostra "O que há de novo" uma vez.
 */
const fs = require('fs');
const path = require('path');
const { app, dialog, Notification } = require('electron');
const store = require('./store');

let autoUpdater = null;
let busy = false;
let manualCheck = false;
let downloaded = false;
let onBadge = () => {};

const CHECK_INTERVAL_MS = 2 * 60 * 60 * 1000;

function stripHtml(s) {
  return String(s || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h\d)>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function notesText(info) {
  const n = info && info.releaseNotes;
  if (!n) return '';
  if (Array.isArray(n)) return n.map((x) => stripHtml(x.note)).join('\n\n');
  return stripHtml(n);
}

/** Lê a seção da versão atual no CHANGELOG.md empacotado. */
function changelogFor(version) {
  try {
    const txt = fs.readFileSync(path.join(app.getAppPath(), 'CHANGELOG.md'), 'utf8');
    const re = new RegExp(`^## \\[?v?${version.replace(/\./g, '\\.')}\\]?.*$`, 'm');
    const m = txt.match(re);
    if (!m) return '';
    const rest = txt.slice(m.index + m[0].length);
    const end = rest.search(/^## /m);
    return (end === -1 ? rest : rest.slice(0, end)).trim();
  } catch {
    return '';
  }
}

async function offerUpdate(info) {
  onBadge(true);
  if (!manualCheck && store.get().skippedVersion === info.version) return;
  const notes = notesText(info);
  const { response } = await dialog.showMessageBox({
    type: 'info',
    title: 'Atualização disponível',
    message: `Nova versão do Canivete Suíço: ${info.version}`,
    detail: `Você está na versão ${app.getVersion()}.\n\n${notes ? 'Novidades:\n' + notes : ''}`.trim(),
    buttons: ['Atualizar agora', 'Depois', 'Pular esta versão'],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  });
  if (response === 0) {
    busy = true;
    autoUpdater.downloadUpdate().catch((e) => showError(e));
    if (Notification.isSupported()) new Notification({ title: 'Canivete Suíço', body: `Baixando a versão ${info.version}...` }).show();
  } else if (response === 2) {
    store.update({ skippedVersion: info.version });
  }
}

async function offerRestart(info) {
  downloaded = true;
  const { response } = await dialog.showMessageBox({
    type: 'question',
    title: 'Atualização pronta',
    message: `A versão ${info.version} foi baixada.`,
    detail: 'Reiniciar agora para instalar? Leva só alguns segundos.',
    buttons: ['Reiniciar agora', 'Ao fechar o programa'],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  });
  if (response === 0) {
    store.flush();
    setImmediate(() => autoUpdater.quitAndInstall(true, true));
  }
  // Caso contrário, autoInstallOnAppQuit instala quando o app for fechado.
}

function showError(e) {
  busy = false;
  if (!manualCheck) return console.error('Erro na atualização:', e);
  dialog.showMessageBox({
    type: 'error',
    title: 'Atualização',
    message: 'Não foi possível verificar/baixar a atualização.',
    detail: String((e && e.message) || e).slice(0, 500)
  });
}

function init({ setBadge } = {}) {
  if (setBadge) onBadge = setBadge;
  if (!app.isPackaged) return; // em desenvolvimento (npm start) não atualiza
  if (require('./edition').isStore()) return; // na Microsoft Store quem atualiza é a loja
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('update-available', (info) => {
    busy = false;
    offerUpdate(info).finally(() => {
      manualCheck = false;
    });
  });
  autoUpdater.on('update-not-available', () => {
    busy = false;
    onBadge(false);
    if (manualCheck) {
      dialog.showMessageBox({
        type: 'info',
        title: 'Atualização',
        message: 'Você já está na versão mais recente.',
        detail: `Versão ${app.getVersion()}`
      });
    }
    manualCheck = false;
  });
  autoUpdater.on('update-downloaded', (info) => {
    busy = false;
    offerRestart(info);
  });
  autoUpdater.on('error', (e) => {
    showError(e);
    manualCheck = false;
  });

  setTimeout(() => check(false), 5000);
  setInterval(() => check(false), CHECK_INTERVAL_MS);
}

function check(manual = true) {
  if (require('./edition').isStore()) {
    if (manual) require('./edition').openStorePage();
    return;
  }
  if (!app.isPackaged) {
    if (manual) {
      dialog.showMessageBox({
        type: 'info',
        title: 'Atualização',
        message: 'Modo desenvolvimento',
        detail: 'A atualização automática só funciona na versão instalada.'
      });
    }
    return;
  }
  if (downloaded) {
    autoUpdater.quitAndInstall(true, true);
    return;
  }
  if (busy) return;
  busy = true;
  manualCheck = manual;
  autoUpdater.checkForUpdates().catch((e) => showError(e));
}

/** Mostra "O que há de novo" na primeira abertura depois de atualizar. */
function showWhatsNewIfUpdated() {
  const current = app.getVersion();
  const last = store.get().lastVersion;
  if (last === current) return;
  store.update({ lastVersion: current, skippedVersion: null });
  if (!last) return; // primeira instalação
  const notes = changelogFor(current);
  dialog.showMessageBox({
    type: 'info',
    title: 'Canivete Suíço atualizado',
    message: `Atualizado para a versão ${current}!`,
    detail: notes || 'Melhorias e correções.',
    noLink: true
  });
}

module.exports = { init, check, showWhatsNewIfUpdated };
