'use strict';
// Teste de fumaça: `electron scripts/smoke.js` abre tudo, tira prints e fecha.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const out = process.env.SMOKE_OUT || path.join(require('os').tmpdir(), 'canivete-smoke');
fs.mkdirSync(out, { recursive: true });
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2) console.log(`[console ${level}] ${msg} (${path.basename(src || '')}:${line})`);
  });
  wc.on('preload-error', (_ev, p, err) => console.log('[preload-error]', err));
});
require('../src/main/main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function shot(win, name) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(out, name + '.png'), img.toPNG());
  console.log('shot', name, win.getBounds());
}
const invoke = (ch, ...a) => ipcMain._invokeHandlers.get(ch)({}, ...a);
app.whenReady().then(async () => {
  await wait(2500);
  const [launcher] = BrowserWindow.getAllWindows();
  await shot(launcher, '1-icone');
  await invoke('launcher:set-expanded', true);
  await wait(800);
  await shot(launcher, '2-sol');
  await invoke('tools:open', 'ruler');
  await wait(1500);
  const ruler = BrowserWindow.getAllWindows().find((w) => w !== launcher);
  await shot(ruler, '3-regua');
  await invoke('ruler:open-settings');
  await wait(1500);
  const settings = BrowserWindow.getAllWindows().find((w) => w !== launcher && w !== ruler);
  await shot(settings, '4-config');
  await invoke('settings:update-ruler', { lengthMm: 300, orientation: 'vertical', unit: 'cm' });
  await wait(800);
  await shot(ruler, '5-regua-30-vertical');
  console.log('state', JSON.stringify(invoke('settings:get').rulerMetrics));
  app.exit(0);
});
