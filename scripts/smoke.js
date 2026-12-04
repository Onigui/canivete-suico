'use strict';
// Teste de fumaça: `electron scripts/smoke.js` abre tudo, tira prints e fecha.
// No Linux não existe PowerShell, então simulamos as janelas em primeiro plano.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const out = process.env.SMOKE_OUT || path.join(require('os').tmpdir(), 'canivete-smoke');
fs.mkdirSync(out, { recursive: true });
let errors = 0;
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2) {
      errors++;
      console.log(`[console ${level}] ${msg} (${path.basename(src || '')}:${line})`);
    }
  });
  wc.on('preload-error', (_ev, p, err) => console.log('[preload-error]', err));
});
require('../src/main/main.js');
const watcher = require('../src/main/window-watcher');
const store = require('../src/main/store');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const invoke = (ch, ...a) => ipcMain._invokeHandlers.get(ch)({}, ...a);
async function shot(win, name) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(out, name + '.png'), img.toPNG());
  console.log('shot', name, JSON.stringify(win.getBounds()));
}
// Simula o Windows: lista de janelas abertas + a que está em uso
const win = (hwnd, process, title, x = 100, y = 100, minimized = false) =>
  ({ hwnd, pid: 4242, process, className: 'X', minimized, title, bounds: { x, y, width: 900, height: 700 } });
let openWins = [];
const snap = (fgWin) => watcher._apply({ foreground: fgWin, windows: openWins });
const fg = (process, title, x = 100, y = 100) => {
  const w = win('h-' + process + '-' + title, process, title, x, y);
  openWins = [w, ...openWins.filter((o) => o.hwnd !== w.hwnd)];
  snap(w);
};
const visibleNotes = () =>
  BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes('/postit/index.html') && w.isVisible());
const assert = (cond, msg) => {
  console.log((cond ? '✔ ' : '✘ ') + msg);
  if (!cond) errors++;
};

app.whenReady().then(async () => {
  await wait(2500);
  const [launcher] = BrowserWindow.getAllWindows();
  const before = launcher.getBounds();
  await shot(launcher, '0-icone');
  await invoke('launcher:set-expanded', true);
  await wait(700);
  const after = launcher.getBounds();
  assert(JSON.stringify(before) === JSON.stringify(after), 'abrir o sol não muda tamanho nem posição da janela');
  await shot(launcher, '1-sol-borda');
  await invoke('launcher:set-expanded', false);
  await wait(400);
  // longe da borda: círculo completo
  launcher.setBounds({ x: 800, y: 400, width: 300, height: 300 });
  await invoke('launcher:set-expanded', true);
  await wait(700);
  await shot(launcher, '1b-sol-meio');
  await invoke('launcher:set-expanded', false);
  await wait(300);
  await invoke('launcher:set-expanded', true);
  await wait(500);

  // Post-it: clicar no raio cria a primeira nota
  await invoke('tools:open', 'postit');
  await wait(1500);
  let notes = store.get().postits;
  assert(notes.length === 1, 'clique no raio cria uma nota');
  const id = notes[0].id;
  invoke('postit:set-text', id, 'Ligar pro fornecedor\n- conferir orçamento\n- pedir prazo');
  invoke('postit:update', id, {}); // força re-render
  const noteWin = visibleNotes()[0];
  await noteWin.webContents.executeJavaScript(`document.getElementById('text').value = ${JSON.stringify('Ligar pro fornecedor\n- conferir orçamento\n- pedir prazo')}`);
  await wait(400);
  await shot(noteWin, '2-postit-dica');

  // + cria outra com o mesmo visual
  await invoke('postit:new', id);
  await wait(1200);
  assert(store.get().postits.length === 2, '+ cria outra nota');
  const id2 = store.get().postits[1].id;
  invoke('postit:update', id2, { color: '#f8bbd0', font: 'Segoe UI', fontSize: 14 });
  await wait(600);
  await shot(visibleNotes().find((w) => w.webContents.getURL().includes(id2)), '3-postit-rosa');

  // Configurações
  await invoke('postit:open-settings', id);
  await wait(1500);
  const settings = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('postit-settings'));
  await shot(settings, '4-postit-config');

  // Fixar: começa a escolher, "clica" na barra de tarefas (ignorada) e depois no Chrome com WhatsApp
  await invoke('postit:start-pick', id);
  await wait(400);
  await shot(noteWin, '5-escolhendo-janela');
  watcher.emit('foreground', { pid: 1, process: 'explorer', className: 'Shell_TrayWnd', minimized: false, title: '', bounds: { x: 0, y: 1040, width: 1920, height: 40 } });
  await wait(200);
  assert(!store.get().postits[0].pin, 'barra de tarefas não vira alvo');
  fg('chrome', 'WhatsApp - Google Chrome', 200, 120);
  await wait(800);
  const pinned = store.get().postits[0];
  assert(pinned.pin && pinned.pin.process === 'chrome' && pinned.pin.match === 'WhatsApp', 'fixou no Chrome e sugeriu "WhatsApp"');
  assert(noteWin.isVisible(), 'nota aparece com o Chrome em uso');
  const b1 = noteWin.getBounds();
  fg('chrome', 'WhatsApp - Google Chrome', 400, 220); // janela movida
  await wait(300);
  const b2 = noteWin.getBounds();
  assert(b2.x - b1.x === 200 && b2.y - b1.y === 100, 'nota acompanha a janela movida');
  fg('excel', 'orcamento.xlsx - Excel');
  await wait(300);
  assert(noteWin.isVisible(), 'continua aparecendo ao usar o Excel (o Chrome segue aberto)');
  openWins = openWins.filter((w) => w.process !== 'chrome'); // fechou o Chrome
  snap(openWins[0]);
  await wait(300);
  assert(!noteWin.isVisible(), 'some quando o Chrome é fechado');
  openWins = [];
  fg('chrome', 'Gmail - Google Chrome');
  await wait(300);
  assert(noteWin.isVisible(), 'modo programa: aparece em qualquer janela do Chrome');
  invoke('postit:update', id, { pinMode: 'title', pinMatch: 'whatsapp' });
  await wait(300);
  assert(!noteWin.isVisible(), 'modo título: não aparece só com o Gmail aberto');
  fg('chrome', '(2) WhatsApp - Google Chrome');
  await wait(300);
  assert(noteWin.isVisible(), 'modo título: aparece quando o WhatsApp abre');
  await wait(300);
  await shot(settings, '6-config-fixada');

  // Duas notas fixadas em janelas diferentes (ex.: Chrome numa tela, pasta na outra) aparecem juntas
  const chromeW = win('c1', 'chrome', 'WhatsApp - Google Chrome', 100, 100);
  const pastaW = win('p1', 'explorer', 'Projetos', 2000, 150);
  openWins = [chromeW, pastaW];
  snap(chromeW);
  await invoke('postit:start-pick', id2);
  invoke('postit:update', id2, {});
  snap(pastaW); // usuário clica na pasta para fixar a segunda nota
  await wait(800);
  const n2 = () => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes(id2));
  assert(store.get().postits[1].pin && store.get().postits[1].pin.process === 'explorer', 'segunda nota fixada na pasta');
  assert(noteWin.isVisible() && n2().isVisible(), 'as duas notas aparecem ao mesmo tempo (pasta em uso)');
  snap(win('x1', 'excel', 'orcamento.xlsx - Excel')); // trocou para outro programa: as duas continuam
  await wait(300);
  assert(noteWin.isVisible() && n2().isVisible(), 'trocar de programa não esconde as notas das janelas abertas');
  openWins = [{ ...chromeW, minimized: true }, pastaW];
  snap(pastaW);
  await wait(300);
  assert(!noteWin.isVisible() && n2().isVisible(), 'minimizar o Chrome esconde só a nota dele');
  openWins = [chromeW];
  snap(chromeW);
  await wait(300);
  assert(noteWin.isVisible() && !n2().isVisible(), 'restaurar o Chrome traz a nota; fechar a pasta esconde a outra');
  invoke('postit:unpin', id2);
  await wait(300);

  // Lembrete
  invoke('postit:update', id2, { schedule: { time: '23:59', repeat: 'daily' } });
  await wait(400);
  assert(store.get().postits[1].hidden, 'agendar guarda a nota até o horário');

  // ✕ guarda; clicar no raio traz de volta
  await invoke('postit:hide', id);
  await wait(300);
  assert(store.get().postits[0].hidden, '✕ guarda a nota');
  await invoke('tools:open', 'postit');
  await wait(1200);
  assert(!store.get().postits[0].hidden && !store.get().postits[1].hidden, 'raio mostra as notas guardadas');
  assert(store.get().postits.length === 2, 'não criou nota extra');

  // Régua continua funcionando
  await invoke('tools:open', 'ruler');
  await wait(1500);
  const ruler = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/ruler/'));
  await shot(ruler, '7-regua-dica');

  await invoke('postit:delete', id2);
  assert(store.get().postits.length === 1, 'excluir remove a nota');

  console.log(errors ? `FALHOU (${errors})` : 'TUDO OK');
  app.exit(errors ? 1 : 0);
});
