'use strict';
// Teste de fumaça: `electron scripts/smoke.js` abre tudo, tira prints e fecha.
// No Linux não existe PowerShell, então simulamos as janelas do Windows.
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
const ns = require('../src/main/notes-store');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const invoke = (ch, ...a) => ipcMain._invokeHandlers.get(ch)({}, ...a);
async function shot(win, name) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(out, name + '.png'), img.toPNG());
  console.log('shot', name, JSON.stringify(win.getBounds()));
}
const assert = (cond, msg) => {
  console.log((cond ? '✔ ' : '✘ ') + msg);
  if (!cond) errors++;
};
// Simula o Windows: lista de janelas abertas (a primeira é a mais à frente) + a que está em uso
const W = (hwnd, process, title, extra = {}) => ({
  hwnd, pid: 4242, process, className: 'X', minimized: false, topmost: false, clickThrough: false, title, url: '', folder: '',
  bounds: { x: 100, y: 100, width: 1000, height: 700 }, ...extra
});
let openWins = [];
const snap = (fg) => watcher._apply({ foreground: fg, windows: openWins });
const noteWin = (id) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/postit/index.html?id=' + id));
const visible = (id) => !!noteWin(id) && noteWin(id).isVisible();
const N = (id) => ns.find(id);
// segurança: se algo travar, encerra com erro em vez de ficar parado
setTimeout(() => { console.log('FALHOU (tempo esgotado)'); app.exit(1); }, 90000);

app.whenReady().then(async () => {
  await wait(2500);
  const [launcher] = BrowserWindow.getAllWindows();
  const before = launcher.getBounds();
  await invoke('launcher:set-expanded', true);
  await wait(600);
  assert(JSON.stringify(before) === JSON.stringify(launcher.getBounds()), 'abrir o sol não muda tamanho nem posição da janela');
  await shot(launcher, '1-sol');

  /* ---------- nota vazia e nunca usada: fechar apaga de vez ---------- */
  await invoke('tools:open', 'postit');
  await wait(1300);
  const vazia = ns.all()[0].id;
  await invoke('postit:hide', vazia);
  await wait(300);
  assert(ns.all().length === 0, 'fechar nota vazia sem mudanças apaga (não vai para a Central nem para a Lixeira)');
  await invoke('tools:open', 'postit');
  await wait(1300);
  const colorida = ns.all()[0].id;
  invoke('postit:update', colorida, { color: '#f8bbd0' });
  await invoke('postit:hide', colorida);
  await wait(300);
  assert(ns.find(colorida) && ns.find(colorida).status === 'stored', 'nota vazia mas com cor mudada é guardada');
  ns.discard(colorida);

  /* ---------- criar, ✕ guardar de verdade ---------- */
  await invoke('tools:open', 'postit');
  await wait(1300);
  assert(ns.all().length === 1, 'raio do sol cria uma nota');
  const id1 = ns.all()[0].id;
  invoke('postit:set-text', id1, { text: 'lembrar da reunião', html: 'lembrar da reunião' });
  await invoke('postit:hide', id1);
  await wait(300);
  assert(N(id1).status === 'stored' && !visible(id1), '✕ guarda a nota na Central');
  await invoke('tools:open', 'postit');
  await wait(1200);
  assert(ns.all().length === 2 && N(id1).status === 'stored', 'raio cria nota nova e NÃO reabre a guardada');
  const id2 = ns.all()[1].id;

  /* ---------- texto formatado + correção ---------- */
  const w2 = noteWin(id2);
  await w2.webContents.executeJavaScript(`
    const t = document.getElementById('text');
    t.focus();
    document.execCommand('insertText', false, 'Comprar pão e leite');
    const r = document.createRange(); r.setStart(t.firstChild, 0); r.setEnd(t.firstChild, 7);
    getSelection().removeAllRanges(); getSelection().addRange(r);
  `);
  w2.webContents.send('postit:format', 'bold');
  await wait(200);
  await w2.webContents.executeJavaScript(`
    const t2 = document.getElementById('text');
    const r2 = document.createRange(); r2.setStart(t2.lastChild, 1); r2.setEnd(t2.lastChild, 4);
    getSelection().removeAllRanges(); getSelection().addRange(r2);
  `);
  w2.webContents.send('postit:format', 'highlight');
  await wait(700);
  assert(/<b>Comprar<\/b>/.test(N(id2).html || ''), 'negrito salvo na nota');
  assert(/background-color/.test(N(id2).html || ''), 'marca-texto salvo na nota');
  assert(!/rgb\(255, 225, 77\)/.test(N(id2).html || ''), 'marca-texto pelo atalho não usa amarelo em nota amarela');
  assert(N(id2).text === 'Comprar pão e leite', 'texto puro salvo para busca');
  await w2.webContents.executeJavaScript(`
    const dt = new DataTransfer(); dt.setData('text/html', '<img src=x onerror=alert(1)><b>oi</b>'); dt.setData('text/plain', ' oi');
    document.getElementById('text').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  `);
  await wait(600);
  assert(!/img|onerror/.test(N(id2).html), 'colar traz só texto puro (nada de HTML de fora)');
  await shot(w2, '2-postit-formatado');

  /* ---------- Excluir → Lixeira → Desfazer ---------- */
  await invoke('postit:delete', id2);
  await wait(300);
  assert(N(id2).status === 'trash' && !visible(id2), 'excluir manda para a Lixeira');
  await invoke('postit:restore', id2);
  await wait(800);
  assert(N(id2).status === 'screen' && visible(id2), 'desfazer traz a nota de volta para a tela');
  assert(ns.destroy(id2) === false, 'não dá para apagar de vez fora da Lixeira');

  /* ---------- Central ---------- */
  await invoke('postit:open-central');
  await wait(1500);
  const central = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('postit-central'));
  assert(!!central, 'Central de notas abre');
  const counts = await central.webContents.executeJavaScript(`['c-screen','c-stored','c-trash'].map(i => document.getElementById(i).textContent).join('/')`);
  assert(counts === '1/1/0', `contadores Na tela/Guardadas/Lixeira = ${counts}`);
  await central.webContents.executeJavaScript(`document.querySelector('[data-tab=stored]').click()`);
  await wait(200);
  await shot(central, '3-central-guardadas');
  await central.webContents.executeJavaScript(`document.querySelector('.card .acts button').click()`); // "Mostrar"
  await wait(900);
  assert(N(id1).status === 'screen' && visible(id1), 'Mostrar (na Central) traz a nota guardada');

  /* ---------- fixar: programa, nome, endereço ---------- */
  const yt = W('c1', 'chrome', 'Vídeo legal - YouTube - Google Chrome', { url: 'youtube.com/watch?v=abc', className: 'Chrome_WidgetWin_1' });
  openWins = [yt];
  snap(yt);
  await invoke('postit:start-pick', id1);
  await wait(200);
  snap(W('t', 'explorer', '', { className: 'Shell_TrayWnd' }));
  snap(yt);
  await wait(800);
  const pin = N(id1).pin;
  assert(pin && pin.mode === 'program' && pin.address === 'youtube.com' && pin.capturedPage === 'youtube.com/watch?v=abc',
    'fixou no Chrome no modo de sempre, com o endereço já sugerido');
  invoke('postit:update', id1, { pinMode: 'address', pinAddress: 'youtube.com' });
  await wait(300);
  const tab = (url, title) => {
    const w = { ...yt, url, title };
    openWins = [w];
    snap(w);
  };
  tab('https://www.youtube.com/watch?v=OUTRO', 'Outro vídeo - YouTube');
  await wait(300);
  assert(visible(id1), 'endereço "youtube.com": aparece em qualquer vídeo');
  tab('facebook.com', 'Facebook');
  await wait(300);
  assert(!visible(id1), 'troca para a aba do Facebook: some');
  invoke('postit:update', id1, { pinAddress: 'https://www.youtube.com/watch?v=abc' });
  tab('youtube.com/watch?v=abc&t=30s', 'Vídeo legal - YouTube');
  await wait(300);
  assert(visible(id1), 'endereço completo: aparece naquele vídeo');
  tab('youtube.com/watch?v=OUTRO', 'Outro vídeo - YouTube');
  await wait(300);
  assert(!visible(id1), 'endereço completo: não aparece em outro vídeo');
  invoke('postit:update', id1, { pinMode: 'title', pinMatch: 'Facebook' });
  tab('facebook.com', 'Facebook');
  await wait(300);
  assert(visible(id1), 'fixação pelo nome da janela continua funcionando');
  invoke('postit:update', id1, { pinMode: 'program' });
  await wait(300);

  /* ---------- coberta por outra janela ---------- */
  const chrome = { ...yt, url: 'facebook.com', title: 'Facebook' };
  const word = W('w1', 'winword', 'Documento - Word', { bounds: { x: 80, y: 80, width: 1100, height: 760 } });
  openWins = [word, chrome];
  snap(word);
  await wait(300);
  assert(!visible(id1), 'outro programa por cima do Chrome (sem minimizar): a nota some');
  openWins = [chrome, word];
  snap(chrome);
  await wait(300);
  assert(visible(id1), 'Chrome volta para a frente: a nota volta');
  openWins = [{ ...word, bounds: { x: 1300, y: 0, width: 500, height: 500 } }, chrome];
  snap(openWins[0]);
  await wait(300);
  assert(visible(id1), 'janela na frente mas longe da nota: continua aparecendo');

  /* ---------- arrastar não briga com o programa ---------- */
  const w1 = noteWin(id1);
  w1.emit('will-move');
  const dragPos = { x: w1.getBounds().x + 150, y: w1.getBounds().y + 90 };
  w1.setPosition(dragPos.x, dragPos.y);
  openWins = [{ ...chrome, bounds: { ...chrome.bounds, x: 120 } }, word]; // janela "mexe" durante o arraste
  snap(openWins[0]);
  await wait(200);
  const mid = w1.getBounds();
  assert(mid.x === dragPos.x && mid.y === dragPos.y, 'durante o arraste a nota não é puxada de volta (sem piscar)');
  w1.emit('moved');
  await wait(200);

  /* ---------- lembrete ---------- */
  invoke('postit:update', id2, { schedule: { time: '23:59', repeat: 'daily' } });
  await wait(300);
  assert(N(id2).status === 'stored', 'agendar guarda a nota até o horário');

  /* ---------- configurações da nota ---------- */
  await invoke('postit:open-settings', id1);
  await wait(1300);
  const settings = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('postit-settings'));
  await shot(settings, '4-config-fixada');
  await settings.webContents.executeJavaScript(`document.getElementById('delete').click()`);
  await wait(500);
  assert(N(id1).status === 'trash', 'Excluir nas configurações manda para a Lixeira');
  await shot(settings, '5-config-lixeira');
  await settings.webContents.executeJavaScript(`document.getElementById('undo').click()`);
  await wait(500);
  assert(N(id1).status !== 'trash', 'Desfazer nas configurações restaura');

  /* ---------- salvo em arquivo próprio + backup ---------- */
  ns.flush();
  const dir = app.getPath('userData');
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'notas.json'), 'utf8'));
  assert(saved.notes.length === 2, 'notas gravadas em notas.json');
  assert(fs.readdirSync(path.join(dir, 'backups')).length >= 1, 'backup diário criado');

  await central.webContents.executeJavaScript(`document.querySelector('[data-tab=screen]').click()`);
  await wait(300);
  await shot(central, '6-central-na-tela');

  /* ---------- régua continua funcionando ---------- */
  await invoke('tools:open', 'ruler');
  await wait(1300);
  assert(!!BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/ruler/')), 'régua continua abrindo');

  console.log(errors ? `FALHOU (${errors})` : 'TUDO OK');
  app.exit(errors ? 1 : 0);
});
