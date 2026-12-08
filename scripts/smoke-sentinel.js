'use strict';
// Teste de fumaça da Sentinela com captura de tela DE VERDADE (no monitor virtual).
const { app, BrowserWindow, ipcMain, Notification } = require('electron');
const fs = require('fs');
const path = require('path');
const out = process.env.SMOKE_OUT || path.join(require('os').tmpdir(), 'canivete-smoke');
fs.mkdirSync(out, { recursive: true });
let errors = 0;
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2) console.log(`[console ${level}] ${msg} (${path.basename(src || '')}:${line})`);
  });
});
require('../src/main/main.js');
const sentinel = require('../src/main/tools/sentinel');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const invoke = (ch, ...a) => ipcMain._invokeHandlers.get(ch)({}, ...a);
const assert = (c, m) => { console.log((c ? '✔ ' : '✘ ') + m); if (!c) errors++; };
async function shot(win, name) {
  fs.writeFileSync(path.join(out, name + '.png'), (await win.webContents.capturePage()).toPNG());
}
setTimeout(() => { console.log('FALHOU (tempo esgotado)'); app.exit(1); }, 100000);
// o monitor virtual não tem serviço de notificações: simula o do Windows para contar os avisos
let notifications = 0;
Notification.isSupported = () => true;
Notification.prototype.show = function () { notifications++; };

app.whenReady().then(async () => {
  await wait(2500);
  // "programa" alvo: uma janela comum com um quadrado colorido
  const alvo = new BrowserWindow({ x: 1200, y: 150, width: 500, height: 400, frame: false, show: true, backgroundColor: '#2266cc' });
  await alvo.loadURL('data:text/html,<body style="margin:0;background:%232266cc"><div id=b style="width:500px;height:400px"></div></body>');
  await wait(800);
  const paint = (c) => alvo.webContents.executeJavaScript(`document.body.style.background='${c}'`);

  // 1) clicar no raio abre a marcação de área em todos os monitores; Esc/cancelar fecha
  await invoke('tools:open', 'sentinel');
  await wait(1200);
  const overlays = BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes('sentinel-select'));
  assert(overlays.length >= 1, 'raio abre a marcação de área');
  await shot(overlays[0], 's1-marcar-area');
  await invoke('sentinel:cancel-select');
  await wait(300);
  assert(BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.webContents.getURL().includes('sentinel-select')).length === 0, 'cancelar fecha a marcação');

  // 2) marca uma área sobre o alvo (simula o arrastar)
  await invoke('tools:open', 'sentinel');
  await wait(800);
  await invoke('sentinel:selected', { x: 1300, y: 250, width: 300, height: 200 });
  await wait(1500);
  const [s] = [...sentinel._all().values()];
  assert(!!s && s.status === 'watching', 'Sentinela criada e vigiando');
  await shot(s.win, 's2-vigiando');
  // No Linux sem compositor (monitor virtual dos testes), janela transparente vira preta na captura.
  // No Windows o compositor mostra o que está por baixo. Para testar a detecção aqui, escondemos a moldura.
  const hideFrame = () => s.win.isVisible() && s.win.hide();
  const keepHidden = setInterval(hideFrame, 100);
  hideFrame();
  invoke('sentinel:update', s.id, { interval: 1, sensitivity: 'media', mode: 'change' });
  await wait(3500); // algumas verificações sem mudança
  assert(s.status === 'watching', 'sem mudança: não avisa (sem alarme falso)');

  // 3) muda a cor do alvo → deve avisar
  await paint('#22aa44');
  let t = 0;
  while (s.status !== 'alerted' && t < 6000) { await wait(250); t += 250; }
  assert(s.status === 'alerted', `mudou a cor do programa: avisou em ~${(t / 1000).toFixed(1)}s`);
  assert(notifications >= 1, 'notificação do Windows enviada');
  clearInterval(keepHidden);
  s.win.showInactive();
  await wait(600);
  await shot(s.win, 's3-avisou');
  const keepHidden2 = setInterval(hideFrame, 100);
  hideFrame();

  // 4) ▶ continua com nova referência; não avisa de novo sem nova mudança
  await invoke('sentinel:toggle', s.id);
  await wait(3000);
  assert(s.status === 'watching', '▶ volta a vigiar com a nova imagem como referência');

  // 5) modo "parou de mudar": anima por alguns segundos e para
  invoke('sentinel:update', s.id, { mode: 'still', stillSeconds: 3, interval: 1 });
  await wait(2500);
  assert(s.status === 'watching', 'modo parar de mudar: parado desde o início não avisa');
  const cores = ['#aa2222', '#22aaaa', '#aaaa22', '#aa22aa', '#2222aa', '#ffffff'];
  for (const c of cores) { await paint(c); await wait(900); }
  assert(s.status === 'watching', 'enquanto está mudando: não avisa');
  t = 0;
  while (s.status !== 'alerted' && t < 8000) { await wait(250); t += 250; }
  assert(s.status === 'alerted', `parou de mudar: avisou ~${(t / 1000).toFixed(1)}s depois`);

  clearInterval(keepHidden2);
  s.win.showInactive();
  // 6) mouse em cima da área: espera (a seta aparece na captura)
  const can = sentinel.canSample(s.id);
  assert(can.ok === false, 'sentinela pausada/avisada não verifica');

  // 7) configurações abrem; encerrar remove
  await invoke('sentinel:open-settings', s.id);
  await wait(1200);
  const set = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('sentinel-settings'));
  assert(!!set, 'configurações da Sentinela abrem');
  await shot(set, 's4-config');
  await invoke('sentinel:remove', s.id);
  await wait(300);
  assert(sentinel._all().size === 0, '✕ encerra a Sentinela');

  console.log(errors ? `FALHOU (${errors})` : 'TUDO OK');
  app.exit(errors ? 1 : 0);
});
