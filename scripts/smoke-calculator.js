'use strict';
// Teste da Calculadora de rascunho: digita no editor de verdade e confere os resultados na tela.
const { app, BrowserWindow, ipcMain, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const out = process.env.SMOKE_OUT || path.join(require('os').tmpdir(), 'canivete-smoke');
fs.mkdirSync(out, { recursive: true });
let errors = 0;
app.on('web-contents-created', (_e, wc) => wc.on('console-message', (_ev, l, m) => { if (l >= 2 && !/Security Warning/.test(m)) { errors++; console.log('[console]', m); } }));
require('../src/main/main.js');
const calculator = require('../src/main/tools/calculator');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const invoke = (ch, ...a) => ipcMain._invokeHandlers.get(ch)({}, ...a);
const assert = (c, m) => { console.log((c ? '✔ ' : '✘ ') + m); if (!c) errors++; };
setTimeout(() => { console.log('FALHOU (tempo esgotado)'); app.exit(1); }, 90000);

app.whenReady().then(async () => {
  await wait(2500);
  await invoke('tools:open', 'calculator');
  await wait(1500);
  const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/calculator/'));
  assert(!!win && win.isVisible(), 'raio abre a calculadora');
  const ex = await win.webContents.executeJavaScript(`[...document.querySelectorAll('#results .r')].map(r => r.textContent)`);
  assert(ex.includes('1.479,9') && ex.includes('R$ 297,50') && ex.includes('9h15') && ex.includes('10x de R$ 133,59') && ex.includes('2.120'), 'primeira folha vem com exemplos já calculados');
  fs.writeFileSync(path.join(out, 'c1-exemplos.png'), (await win.webContents.capturePage()).toPNG());

  // nova folha e digitação real
  await win.webContents.executeJavaScript(`document.getElementById('add').click()`);
  await wait(500);
  const text = ['# Contas de dezembro', 'aluguel 1.200', 'luz 180,50', 'internet 99,90', 'total', '', 'mercado R$ 850 - 10%', 'R$ 2.400 em 12x', 'férias: hoje + 20 dias', '8h até 12h30'].join('\n');
  win.focus();
  await win.webContents.executeJavaScript(`document.getElementById('editor').focus()`);
  await win.webContents.insertText(text);
  await wait(800);
  const res = await win.webContents.executeJavaScript(`[...document.querySelectorAll('#results .r')].map(r => r.textContent)`);
  console.log('  resultados:', JSON.stringify(res));
  assert(res[1] === '1.200' && res[4] === '1.480,4', 'total do bloco');
  assert(res[6] === 'R$ 765,00', 'desconto em reais');
  assert(res[7] === '12x de R$ 200,00', 'parcelas');
  assert(/\(\w{3}\)$/.test(res[8]), 'data com dia da semana');
  assert(res[9] === '4h30', 'horas');
  // folha longa: rola até o fim e confere que texto e resultados continuam na mesma linha
  await win.webContents.insertText('\n' + Array.from({ length: 30 }, (_, i) => `item ${i + 1} R$ ${i + 10}`).join('\n'));
  await wait(400);
  const align = await win.webContents.executeJavaScript(`(async () => { const e = document.getElementById('editor'); e.scrollTop = 99999; await new Promise(r => setTimeout(r, 100)); return [e.scrollTop, document.getElementById('results').scrollTop]; })()`);
  assert(align[0] > 100 && Math.abs(align[0] - align[1]) <= 1, `rolagem sincronizada no fim da folha (${align[0]} = ${align[1]})`);
  const lines = await win.webContents.executeJavaScript(`(() => { const e = document.getElementById('editor'); const r = document.querySelectorAll('#results .r'); return { n: e.value.split('\\n').length, m: r.length, lh: getComputedStyle(e).lineHeight, rh: getComputedStyle(r[0]).height }; })()`);
  assert(lines.n === lines.m && lines.lh === lines.rh, `um resultado por linha, alinhados (${lines.lh} = ${lines.rh})`);

  // copiar clicando no resultado
  await win.webContents.executeJavaScript(`document.querySelectorAll('#results .r')[6].click()`);
  await wait(200);
  assert(clipboard.readText() === 'R$ 765,00', 'clicar no resultado copia');

  // salvou?
  await wait(800);
  calculator.flush();
  const saved = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'calculos.json'), 'utf8'));
  assert(saved.sheets.length === 2 && saved.sheets[1].text.includes('aluguel 1.200') && saved.sheets[1].text.includes('item 30'), 'folhas salvas em calculos.json');

  // tema papel + letra maior
  await win.webContents.executeJavaScript(`document.getElementById('gear').click()`);
  await wait(200);
  await invoke('calc:settings', { theme: 'paper', fontSize: 17 });
  await wait(400);
  fs.writeFileSync(path.join(out, 'c2-config.png'), (await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript(`document.getElementById('panelClose').click()`);
  await wait(300);
  fs.writeFileSync(path.join(out, 'c3-papel.png'), (await win.webContents.capturePage()).toPNG());
  const cls = await win.webContents.executeJavaScript(`document.body.className`);
  assert(cls === 'paper', 'tema papel aplicado');

  // fechar e reabrir mantém a folha
  await invoke('calc:close');
  await wait(500);
  await invoke('tools:open', 'calculator');
  await wait(1500);
  const win2 = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/calculator/'));
  const kept = await win2.webContents.executeJavaScript(`document.getElementById('editor').value`);
  assert(kept.includes('# Contas de dezembro'), 'reabrir mantém a folha aberta');

  console.log(errors ? `FALHOU (${errors})` : 'TUDO OK');
  app.exit(errors ? 1 : 0);
});
