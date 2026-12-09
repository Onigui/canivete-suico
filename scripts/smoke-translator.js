'use strict';
// Teste do Tradutor no lugar: texto real na tela + leitura (OCR) real; a tradução é simulada (sem internet no teste).
const { app, BrowserWindow, ipcMain, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const out = process.env.SMOKE_OUT || path.join(require('os').tmpdir(), 'canivete-smoke');
fs.mkdirSync(out, { recursive: true });
let errors = 0;
app.on('web-contents-created', (_e, wc) => wc.on('console-message', (_ev, l, m, line, src) => { if (l >= 2 && !/Security Warning/.test(m)) console.log('[console]', m); }));
require('../src/main/main.js');
const translator = require('../src/main/tools/translator');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const invoke = (ch, ...a) => ipcMain._invokeHandlers.get(ch)({}, ...a);
const assert = (c, m) => { console.log((c ? '✔ ' : '✘ ') + m); if (!c) errors++; };
setTimeout(() => { console.log('FALHOU (tempo esgotado)'); app.exit(1); }, 120000);

const DICT = {
  'Your download has finished.': 'Seu download terminou.',
  'Click here to open the file and check the new settings.': 'Clique aqui para abrir o arquivo e conferir as novas configurações.'
};
const calls = [];
translator._setTranslateImpl(async (text, from, to) => {
  calls.push({ text, from, to });
  return { text: DICT[text] || `[${to}] ${text}`, detected: 'en' };
});

app.whenReady().then(async () => {
  await wait(2500);
  // "programa" com texto em inglês
  const alvo = new BrowserWindow({ x: 300, y: 200, width: 560, height: 260, frame: false, backgroundColor: '#ffffff' });
  await alvo.loadURL('data:text/html,' + encodeURIComponent(`<body style="margin:0;padding:24px;font:15px sans-serif;color:%23222;background:%23fff">
    <p style="margin:0 0 18px">Your download has finished.</p>
    <p style="margin:0;width:330px">Click here to open the file and check the new settings.</p></body>`));
  await wait(1000);

  await invoke('tools:open', 'translator');
  await wait(1000);
  const overlays = BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes('mode=translate'));
  assert(overlays.length >= 1, 'raio abre a marcação de área do Tradutor');
  const hint = await overlays[0].webContents.executeJavaScript(`document.getElementById('hint').textContent`);
  assert(/traduzir/.test(hint), 'instrução de tradução na marcação');

  await invoke('translate:selected', { x: 310, y: 210, width: 420, height: 160 });
  let r = null;
  for (let t = 0; t < 30000; t += 250) {
    r = [...translator._results().values()][0];
    if (r && (r.data.phase === 'done' || r.data.phase === 'error' || r.data.phase === 'empty')) break;
    await wait(250);
  }
  assert(r && r.data.phase === 'done', `leu e traduziu a área (fase: ${r && r.data.phase} ${r && r.data.message})`);
  const blocks = r.data.blocks || [];
  console.log('  blocos:', JSON.stringify(blocks.map((b) => ({ o: b.original, t: b.text, x: Math.round(b.x), y: Math.round(b.y), bg: b.bg }))));
  assert(blocks.length === 2, 'dois parágrafos encontrados');
  assert(blocks.some((b) => b.original === 'Your download has finished.'), 'leitura exata da 1ª frase');
  assert(blocks.some((b) => /^Click here to open the file/.test(b.original) && /settings\.$/.test(b.original)), 'parágrafo de duas linhas juntado numa frase');
  assert(blocks.every((b) => b.bg === '#ffffff' && b.fg === '#1b1b1b'), 'fundo branco e texto escuro, como o original');
  assert(calls.every((c) => c.from === 'auto' && c.to === 'pt'), 'pede tradução para português, detectando o idioma');
  await wait(500);
  fs.writeFileSync(path.join(out, 't1-traduzido.png'), (await r.win.webContents.capturePage()).toPNG());
  const shown = await r.win.webContents.executeJavaScript(`[...document.querySelectorAll('.block')].map(b => b.textContent + ' @' + getComputedStyle(b).fontSize).join(' | ')`);
  assert(/Seu download terminou/.test(shown), `tradução desenhada no lugar: ${shown}`);
  const status = await r.win.webContents.executeJavaScript(`document.getElementById('status').textContent`);
  assert(/Inglês → Português|Ctrl\+Alt\+T/.test(status), `etiqueta: ${status}`);

  // Original / Copiar / cartão
  await r.win.webContents.executeJavaScript(`document.getElementById('orig').click()`);
  await wait(200);
  const hidden = await r.win.webContents.executeJavaScript(`[...document.querySelectorAll('.block')].every(b => getComputedStyle(b).display === 'none')`);
  assert(hidden, '"Original" mostra o texto de antes');
  await invoke('translate:copy', r.id);
  assert(/Seu download terminou\.\n\nClique aqui/.test(clipboard.readText()), 'Copiar leva a tradução para a área de transferência');
  await invoke('translate:update', { style: 'card' });
  await wait(300);
  await r.win.webContents.executeJavaScript(`document.getElementById('orig').click()`);
  await wait(300);
  fs.writeFileSync(path.join(out, 't2-cartao.png'), (await r.win.webContents.capturePage()).toPNG());
  const card = await r.win.webContents.executeJavaScript(`!!document.querySelector('.card')`);
  assert(card, 'estilo cartão');
  await invoke('translate:update', { style: 'inplace' });

  // área sem texto
  await invoke('tools:open', 'translator');
  await wait(800);
  await invoke('translate:selected', { x: 1300, y: 600, width: 200, height: 120 });
  let r2 = null;
  for (let t = 0; t < 20000; t += 250) {
    r2 = [...translator._results().values()].find((x) => x.id !== r.id);
    if (r2 && r2.data.phase !== 'reading' && r2.data.phase !== 'translating') break;
    await wait(250);
  }
  assert(r2 && r2.data.phase === 'empty', 'área sem texto: avisa que não encontrou texto');

  // configurações e fechar
  await invoke('translate:open-settings');
  await wait(1200);
  const set = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('translator-settings'));
  fs.writeFileSync(path.join(out, 't3-config.png'), (await set.webContents.capturePage()).toPNG());
  assert(!!set, 'configurações abrem');
  // a tradução não pode passar por cima das configurações quando o programa reafirma o "sempre por cima"
  const order = [];
  const wrap = (w, name) => {
    const a1 = w.setAlwaysOnTop.bind(w);
    w.setAlwaysOnTop = (...args) => { order.push(name); return a1(...args); };
    const m1 = w.moveTop.bind(w);
    w.moveTop = () => { order.push(name + ':moveTop'); return m1(); };
  };
  wrap(r.win, 'traducao');
  wrap(set, 'config');
  await wait(3300); // um ciclo de reafirmação
  const lastTrad = order.lastIndexOf('traducao');
  const lastCfg = order.lastIndexOf('config:moveTop');
  assert(lastTrad >= 0 && lastCfg > lastTrad, `configurações recolocadas por último (${order.join(', ')})`);
  await invoke('translate:close', r.id);
  await invoke('translate:close', r2.id);
  await wait(300);
  assert(translator._results().size === 0, '✕ fecha as traduções');

  console.log(errors ? `FALHOU (${errors})` : 'TUDO OK');
  app.exit(errors ? 1 : 0);
});
