'use strict';
// Teste da Sentinela de página: um site local muda sozinho; nenhuma aba dele fica visível na tela.
const { app, BrowserWindow, ipcMain, Notification } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const out = process.env.SMOKE_OUT || path.join(require('os').tmpdir(), 'canivete-smoke');
fs.mkdirSync(out, { recursive: true });
let errors = 0;
require('../src/main/main.js');
const sentinel = require('../src/main/tools/sentinel');
const page = require('../src/main/tools/sentinel-page');
const watcher = require('../src/main/window-watcher');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const invoke = (ch, ...a) => ipcMain._invokeHandlers.get(ch)({}, ...a);
const assert = (c, m) => { console.log((c ? '✔ ' : '✘ ') + m); if (!c) errors++; };
setTimeout(() => { console.log('FALHOU (tempo esgotado)'); app.exit(1); }, 110000);
Notification.isSupported = () => true;
let notifications = 0;
Notification.prototype.show = function () { notifications++; };

// "site" de teste: um contador de mensagens que muda sozinho no horário pedido
let changeAt = Infinity;
const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><body style="margin:0;font-family:sans-serif;background:#fff">
    <div style="height:900px;padding:20px">
      <h1>Meu sistema</h1>
      <div id="badge" style="width:220px;height:90px;background:#2266cc;color:#fff;font-size:30px;display:grid;place-items:center">0 mensagens</div>
    </div>
    <script>
      const at = ${changeAt === Infinity ? 'Infinity' : changeAt};
      setInterval(() => { if (Date.now() >= at) { const b = document.getElementById('badge'); b.style.background = '#22aa44'; b.textContent = '3 mensagens'; } }, 200);
    </script></body>`);
});

app.whenReady().then(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/painel`;
  await wait(2500);

  // simula: Chrome aberto com o site, numa janela em (100,100) 1000x700
  const chrome = { hwnd: '777', pid: 4242, process: 'chrome', className: 'Chrome_WidgetWin_1', minimized: false, topmost: false,
    clickThrough: false, title: 'Meu sistema - Google Chrome', url, folder: '', bounds: { x: 100, y: 100, width: 1000, height: 700 } };
  watcher._apply({ foreground: chrome, windows: [chrome] });

  // 1) marcar uma área dentro do "Chrome" → vira Sentinela de página e abre a janela da página
  await invoke('tools:open', 'sentinel');
  await wait(800);
  await invoke('sentinel:selected', { x: 200, y: 250, width: 300, height: 150 });
  await wait(2500);
  const [s] = [...sentinel._all().values()];
  assert(s && s.kind === 'page' && s.status === 'marking', 'área no navegador vira Sentinela de página');
  assert(s.marker && !s.marker.win.isDestroyed(), 'abre a janela da página para marcar a área');
  assert(s.marker.bar && s.marker.bar.isVisible(), 'barra "Marcar a área" flutuando por cima');
  const pageImg = await s.marker.win.webContents.capturePage();
  fs.writeFileSync(path.join(out, 'p1-pagina.png'), pageImg.toPNG());
  const px = pageImg.resize({ width: 50 }).toBitmap();
  let bright = 0;
  for (let i = 0; i < px.length; i += 4) bright += (px[i] + px[i + 1] + px[i + 2]) / 3;
  assert(bright / (px.length / 4) > 120, 'o site aparece na janela (não fica preta)');
  fs.writeFileSync(path.join(out, 'p1-barra.png'), (await s.marker.bar.webContents.capturePage()).toPNG());
  const chipText = await s.win.webContents.executeJavaScript(`document.getElementById('name').textContent + ' | ' + document.getElementById('status').textContent`);
  assert(/127\.0\.0\.1/.test(chipText) && /marque/.test(chipText), `etiqueta com nome e situação: "${chipText}"`);
  const eyeShown = await s.win.webContents.executeJavaScript(`getComputedStyle(document.getElementById('view')).display !== 'none'`);
  assert(eyeShown, 'botão 👁 aparece na sentinela de página');

  // 2) "Marcar a área" e arrasta sobre o contador (que está em 20+h1 ≈ y 80..170 da página)
  await invoke('sentinel-page:mark', s.id);
  await wait(800);
  assert(!s.marker.bar.isVisible(), 'barra some enquanto marca a área');
  const vr = page.viewScreenRect(s);
  await invoke('sentinel:selected', { x: vr.x + 15, y: vr.y + 75, width: 240, height: 110 });
  await wait(1500);
  assert(s.status === 'watching' && !!s.monitor && !s.marker, 'marcou: janela da página fecha e vigia em segundo plano');
  assert(s.page && s.page.url === url && s.page.rect.width === 240, 'guardou endereço e área da página');
  const chip = s.win.getBounds();
  assert(chip.height === 26, 'na tela fica só a etiqueta (nenhum navegador visível)');

  // 3) sem mudança: não avisa
  invoke('sentinel:update', s.id, { interval: 1, mode: 'change', sensitivity: 'media' });
  await wait(6000);
  assert(s.status === 'watching', 'site parado: não avisa');

  // 4) o site muda sozinho (como chegar mensagem) → avisa, sem nada à vista
  changeAt = Date.now() + 1500; // próxima carga não precisa: o próprio site muda pelo script
  await s.monitor.win.webContents.executeJavaScript(`window.__at = ${changeAt}; setInterval(() => { if (Date.now() >= window.__at) { const b = document.getElementById('badge'); b.style.background = '#22aa44'; b.textContent = '3 mensagens'; } }, 200);`);
  let t = 0;
  while (s.status !== 'alerted' && t < 9000) { await wait(250); t += 250; }
  assert(s.status === 'alerted', `site mudou em segundo plano: avisou em ~${(t / 1000).toFixed(1)}s`);
  assert(notifications >= 1, 'notificação enviada');
  fs.writeFileSync(path.join(out, 'p2-etiqueta.png'), (await s.win.webContents.capturePage()).toPNG());

  // 5) ▶ volta a vigiar (nova referência = já com 3 mensagens) e não avisa de novo sozinho
  await invoke('sentinel:toggle', s.id);
  await wait(4000);
  assert(s.status === 'watching', '▶ volta a vigiar sem repetir o aviso');

  // 6) 👁 ver a página reabre a janela, e a vigilância continua enquanto isso
  await invoke('sentinel:view-page', s.id);
  await wait(1500);
  assert(s.marker && s.monitor && s.status === 'watching', '👁 reabre a página sem parar de vigiar');
  await invoke('sentinel-page:cancel', s.id);
  await wait(500);
  assert(sentinel._all().has(s.id), 'fechar a página (já marcada) mantém a Sentinela');

  // 7) cancelar antes de marcar: a sentinela nova é descartada
  await invoke('tools:open', 'sentinel');
  watcher._apply({ foreground: chrome, windows: [chrome] }); // no Windows o vigia atualiza a lista sozinho
  await wait(800);
  await invoke('sentinel:selected', { x: 600, y: 300, width: 200, height: 100 });
  await wait(1500);
  const novo = [...sentinel._all().values()].find((x) => x.id !== s.id);
  await invoke('sentinel-page:cancel', novo.id);
  await wait(500);
  assert(!sentinel._all().has(novo.id), 'fechar a página sem marcar cancela a Sentinela nova');

  // 8) configurações mostram o modo página e permitem voltar para área da tela
  await invoke('sentinel:open-settings', s.id);
  await wait(1200);
  const set = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('sentinel-settings'));
  fs.writeFileSync(path.join(out, 'p3-config.png'), (await set.webContents.capturePage()).toPNG());
  await invoke('sentinel:update', s.id, { pageMode: false });
  await wait(800);
  assert(s.kind === 'screen' && !s.monitor, 'dá para trocar para "área da tela"');
  await invoke('sentinel:remove', s.id);
  await wait(300);
  assert(sentinel._all().size === 0, '✕ encerra');

  server.close();
  console.log(errors ? `FALHOU (${errors})` : 'TUDO OK');
  app.exit(errors ? 1 : 0);
});
