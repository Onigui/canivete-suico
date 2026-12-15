'use strict';
// Teste do Gravador de passo a passo: gravar (eventos simulados com prints reais de uma tela), pausar,
// concluir, editar, mudar recorte, exportar PDF/HTML, descartar e apagar.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const out = process.env.SMOKE_OUT || path.join(os.tmpdir(), 'canivete-smoke');
fs.mkdirSync(out, { recursive: true });
let errors = 0;
app.on('web-contents-created', (_e, wc) => wc.on('console-message', (_ev, l, m) => { if (l >= 2 && !/Security Warning/.test(m)) { errors++; console.log('[console]', m); } }));
require('../src/main/main.js');
const steps = require('../src/main/tools/steps');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const invoke = (ch, ...a) => ipcMain._invokeHandlers.get(ch)({}, ...a);
const assert = (c, m) => { console.log((c ? '✔ ' : '✘ ') + m); if (!c) errors++; };
setTimeout(() => { console.log('FALHOU (tempo esgotado)'); app.exit(1); }, 110000);

const FAKE = `<body style="margin:0;font:15px sans-serif;background:#f3f3f3">
<div style="height:34px;background:#fff;border-bottom:1px solid #ccc;padding:8px 12px;box-sizing:border-box">Arquivo &nbsp; Editar &nbsp; Exibir</div>
<button style="position:absolute;left:40px;top:60px;width:120px;height:36px">Salvar</button>
<div style="position:absolute;left:40px;top:130px;width:500px;background:#fff;border:1px solid #ccc">
<div style="padding:8px">📄 contrato.pdf</div><div style="padding:8px">📄 orçamento.xlsx</div></div>
<input style="position:absolute;left:600px;top:62px;width:400px;height:30px" placeholder="Pesquisar">
<div style="position:absolute;left:40px;top:300px;width:1180px;height:440px;background:#fff;border:1px solid #ccc;padding:16px">Bloco de texto do programa</div></body>`;

app.whenReady().then(async () => {
  await wait(2500);
  // "tela" de mentira para os prints
  const fake = new BrowserWindow({ width: 1280, height: 800, show: true, x: 0, y: 0 });
  await fake.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(FAKE));
  await wait(600);
  const shot = (await fake.webContents.capturePage()).toPNG();
  const size = (await fake.webContents.capturePage()).getSize();

  assert((await invoke('tools:list')).some((t) => t.id === 'steps' && t.name === 'Gravador de passo a passo'), 'Gravador aparece como raio do sol');
  await invoke('steps:settings', { countdown: false, mode: 'window' });
  await invoke('tools:open', 'steps');
  await wait(1200);
  const ed = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('/steps/index.html'));
  const barW = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('/steps-bar/'));
  const js = (code) => ed().webContents.executeJavaScript(code);
  assert(!!ed() && ed().isVisible(), 'raio abre o editor');
  assert(await js(`!document.getElementById('home').hidden && document.getElementById('noGuides').hidden === false`), 'início mostra "Gravar novo guia" e nenhum guia');
  fs.writeFileSync(path.join(out, 'g1-inicio.png'), (await ed().webContents.capturePage()).toPNG());

  // gravar
  await js(`document.getElementById('record').click()`);
  await wait(900);
  assert(!!barW() && barW().isVisible(), 'barrinha de gravação aparece');
  assert(!ed().isVisible(), 'editor sai da frente durante a gravação');
  assert(steps.recState().status === 'recording', 'gravando');
  const dir = path.join(app.getPath('userData'), 'guias', fs.readdirSync(path.join(app.getPath('userData'), 'guias')).sort().pop());
  let seq = 0;
  const ev = (o) => {
    seq++;
    const file = path.join(dir, `passo-${String(seq).padStart(3, '0')}.png`);
    fs.writeFileSync(file, shot);
    steps.onEvent({ t: 'step', seq, kind: 'click', button: 'left', key: '', file, w: size.width, h: size.height, x: 100, y: 78, win: [0, 0, size.width, size.height], title: 'sem título - Bloco de Notas', app: 'Bloco de Notas', el: '', ct: '', at: seq * 1000, ...o });
    return file;
  };
  ev({ el: 'Salvar', ct: 'ControlType.Button' });
  ev({ x: 120, y: 150, el: 'contrato.pdf', ct: 'ControlType.ListItem', at: 5000 });
  const f3 = ev({ x: 122, y: 151, el: 'contrato.pdf', ct: 'ControlType.ListItem', at: 5250 });
  ev({ x: 800, y: 77, el: 'Pesquisar', ct: 'ControlType.Edit', at: 9000 });
  steps.onEvent({ t: 'type' });
  ev({ kind: 'key', key: 'Ctrl+S', x: -1, y: -1, at: 12000 });
  const f6 = ev({ kind: 'key', key: 'Ctrl+Alt+G', x: -1, y: -1, at: 13000 });
  await invoke('steps:bar', 'pause');
  const f7 = ev({ at: 14000 });
  await wait(100);
  assert(!fs.existsSync(f7) && steps.recState().count === 4, 'pausado: nada entra (e o print é apagado)');
  await invoke('steps:bar', 'resume');
  ev({ x: 120, y: 190, el: 'orçamento.xlsx', ct: 'ControlType.ListItem', at: 20000 });
  steps.onEvent({ t: 'drag', seq, x: 700, y: 500 });
  await wait(1300);
  assert(!fs.existsSync(f3), 'segundo clique do clique duplo não guarda print');
  assert(!fs.existsSync(f6), 'atalho de pausar (Ctrl+Alt+G) não vira passo');
  const barText = await barW().webContents.executeJavaScript(`document.getElementById('status').textContent + ' | ' + document.getElementById('sub').textContent`);
  console.log('  barra:', barText);
  assert(/Gravando · 5 passos/.test(barText), 'barra mostra a contagem de passos');
  fs.writeFileSync(path.join(out, 'g2-barra.png'), (await barW().webContents.capturePage()).toPNG());

  // concluir
  barW().webContents.executeJavaScript(`setTimeout(() => document.getElementById('finish').click(), 0)`).catch(() => {});
  await wait(1800);
  assert(!barW(), 'barra fecha ao concluir');
  assert(!!ed() && ed().isVisible(), 'editor volta com o guia');
  await wait(800);
  const texts = await js(`[...document.querySelectorAll('.stext')].map(i => i.value)`);
  console.log('  passos:\n   ' + texts.join('\n   '));
  assert(texts.length === 5, '5 passos');
  assert(texts[0] === 'Clique no botão "Salvar" em Bloco de Notas', 'passo 1 descrito');
  assert(texts[1] === 'Clique duas vezes em "contrato.pdf" em Bloco de Notas', 'clique duplo descrito');
  assert(texts[2] === 'Clique no campo "Pesquisar" em Bloco de Notas e digite o texto', 'digitação marcada sem gravar o texto');
  assert(texts[3] === 'Aperte Ctrl+S em Bloco de Notas', 'atalho descrito');
  assert(/^Arraste/.test(texts[4]), 'arraste descrito');
  const widths = await js(`[...document.querySelectorAll('canvas.shot')].map(c => c.width)`);
  assert(widths.every((w) => w === size.width), `prints desenhados (${widths.join(',')})`);
  const red = await js(`(() => { const c = document.querySelector('canvas.shot'); const d = c.getContext('2d').getImageData(100 + ${Math.round(steps.readGuide ? 0 : 0)}, 78 - 21, 1, 1).data; return [...d]; })()`);
  assert(red[0] - red[1] > 80, `marcador vermelho desenhado no clique (${red.slice(0, 3)})`);
  fs.writeFileSync(path.join(out, 'g3-guia.png'), (await ed().webContents.capturePage()).toPNG());

  // editar: texto, observação, ordem, tirar passo, recorte
  const gid = (await invoke('steps:list'))[0].id;
  await js(`(() => { const i = document.querySelectorAll('.stext')[0]; i.value = 'Clique em Salvar para guardar o arquivo'; i.dispatchEvent(new Event('input'));
    const n = document.querySelectorAll('.snote')[0]; n.value = 'Se pedir nome, use a data de hoje'; n.dispatchEvent(new Event('input')); })()`);
  await wait(800);
  await js(`document.querySelectorAll('.step')[3].querySelector('.del').click()`);
  await wait(400);
  await js(`document.querySelectorAll('.step')[0].querySelectorAll('.sacts button')[1].click()`);
  await js(`document.querySelector('#mode button[data-v="zoom"]').click()`);
  await wait(1000);
  let g = steps.readGuide(gid);
  assert(g.steps.length === 4 && g.steps[1].text === 'Clique em Salvar para guardar o arquivo' && g.steps[1].note.startsWith('Se pedir'), 'edições salvas (texto, observação, ordem, passo tirado)');
  assert(g.mode === 'zoom', 'recorte salvo');
  assert(fs.readdirSync(path.join(app.getPath('userData'), 'guias', gid)).filter((f) => f.endsWith('.png')).length === 4, 'print do passo tirado é apagado');
  const zw = await js(`[...document.querySelectorAll('canvas.shot')].map(c => c.width + 'x' + c.height)`);
  assert(zw[0] === '960x600', `zoom no clique recorta em volta (${zw[0]})`);

  // exportar (sem a janela de salvar: monta igual ao botão e grava)
  const html = await js(`(async () => {
    const shots = [];
    for (let i = 0; i < guide.steps.length; i++) { const c = document.createElement('canvas'); await drawStep(c, guide.steps[i], i); shots.push(c.toDataURL('image/jpeg', 0.9)); }
    return StepsLogic.buildHtml({ ...guide, title: 'Como salvar um orçamento' }, shots);
  })()`);
  const htmlFile = path.join(out, 'guia.html');
  const pdfFile = path.join(out, 'guia.pdf');
  await steps.writeExport('html', html, htmlFile);
  await steps.writeExport('pdf', html, pdfFile);
  const pdf = fs.readFileSync(pdfFile);
  assert((html.match(/<img /g) || []).length === 4 && html.includes('Como salvar um orçamento'), 'HTML com 4 prints e o título');
  assert(pdf.slice(0, 4).toString() === '%PDF' && pdf.length > 30000, `PDF gerado (${Math.round(pdf.length / 1024)} KB)`);

  // descartar uma gravação
  const before = (await invoke('steps:list')).length;
  await invoke('steps:start');
  await wait(400);
  await invoke('steps:bar', 'discard');
  await wait(600);
  assert((await invoke('steps:list')).length === before && !barW(), 'Descartar não salva nada');
  // concluir sem passos não cria guia
  await invoke('steps:start');
  await wait(400);
  await invoke('steps:bar', 'finish');
  await wait(1200);
  assert((await invoke('steps:list')).length === before, 'concluir sem nenhum passo não cria guia vazio');

  // apagar pela lista
  await js(`document.getElementById('back') && document.getElementById('back').click()`);
  await wait(800);
  fs.writeFileSync(path.join(out, 'g4-lista.png'), (await ed().webContents.capturePage()).toPNG());
  await js(`document.querySelector('.gdel').click(); document.querySelector('.gdel').click()`);
  await wait(800);
  assert((await invoke('steps:list')).length === before - 1, 'guia apagado pela lista (com confirmação)');

  console.log(errors ? `FALHOU (${errors})` : 'TUDO OK');
  app.exit(errors ? 1 : 0);
});
