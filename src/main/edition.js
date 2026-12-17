'use strict';
/**
 * Edição do app: "store" (instalado pela Microsoft Store, pacote MSIX) ou "github" (instalador .exe antigo).
 * Na Store quem atualiza é a própria loja e o "iniciar com o Windows" é do Windows (StartupTask).
 */
const { shell } = require('electron');
const pkg = require('../../package.json');

const conf = pkg.canivete || {};

/** true no pacote da Store (o Electron marca process.windowsStore) ou forçado nos testes. */
function isStore() {
  return process.windowsStore === true || process.argv.includes('--store-edition');
}

const storeId = () => String(conf.storeProductId || '').trim();

/** Página do Canivete na Microsoft Store (ou a lista de downloads e atualizações da loja). */
function openStorePage() {
  const id = storeId();
  return shell.openExternal(id ? `ms-windows-store://pdp/?productid=${id}` : 'ms-windows-store://downloadsandupdates');
}

/** Link da web (para mostrar a quem ainda usa a versão antiga). */
function storeWebUrl() {
  const id = storeId();
  return id ? `https://apps.microsoft.com/detail/${id}` : 'https://apps.microsoft.com/';
}

function openStartupSettings() {
  return shell.openExternal('ms-settings:startupapps');
}

module.exports = { isStore, storeId, openStorePage, storeWebUrl, openStartupSettings, migrateToStore: () => conf.migrateToStore === true };
