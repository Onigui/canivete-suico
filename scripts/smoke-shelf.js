'use strict';
// Teste da Prateleira: guardar arquivos/textos (inclusive soltos de verdade na tela), soltar no ícone, arrastar para fora, tirar.
const { app, BrowserWindow, ipcMain, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const out = process.env.SMOKE_OUT || path.join(os.tmpdir(), 'canivete-smoke');
fs.mkdirSync(out, { recursive: true });
let errors = 0;
app.on('web-contents-created', (_e, wc) => wc.on('console-message', (_ev, l, m) => { if (l >= 2 && !/Security Warning/.test(m)) { errors++; console.log('[console]', m); } }));
require('../src/main/main.js');
const shelf = require('../src/main/tools/shelf');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const invoke = (ch, ...a) => ipcMain._invokeHandlers.get(ch)({}, ...a);
const assert = (c, m) => { console.log((c ? '✔ ' : '✘ ') + m); if (!c) errors++; };
setTimeout(() => { console.log('FALHOU (tempo esgotado)'); app.exit(1); }, 90000);

app.whenReady().then(async () => {
  await wait(2500);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prat-'));
  const pdf = path.join(tmp, 'contrato assinado.pdf');
  fs.writeFileSync(pdf, Buffer.alloc(150 * 1024, 1));
  const pasta = path.join(tmp, 'Fotos da obra');
  fs.mkdirSync(pasta);
  const sumido = path.join(tmp, 'vai-sumir.txt');
  fs.writeFileSync(sumido, 'x');

  const list = await invoke('tools:list');
  assert(list.some((t) => t.id === 'shelf' && t.name === 'Prateleira'), 'Prateleira aparece como raio do sol');
  await invoke('tools:open', 'shelf');
  await wait(1200);
  const win = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('/shelf/'));
  assert(!!win() && win().isVisible(), 'raio abre a prateleira');
  const js = (code) => win().webContents.executeJavaScript(code);
  assert(await js(`!document.getElementById('empty').hidden`), 'vazia mostra "Solte aqui"');
  fs.writeFileSync(path.join(out, 's1-vazia.png'), (await win().webContents.capturePage()).toPNG());

  // arquivos com caminho (como vêm do Explorer)
  let r = await invoke('shelf:drop', { paths: [pdf, pasta, sumido], texts: ['texto que deve ser ignorado'] });
  await wait(400);
  assert(r.added === 3 && r.state.items.every((i) => i.kind !== 'text'), 'guarda arquivos e pasta; ignora o texto que veio junto');
  r = await invoke('shelf:drop', { paths: [pdf.toUpperCase().replace(/\//g, '/')] });
  assert(shelf.state().items.length === 3, 'mesmo arquivo não entra duas vezes');

  // soltar DE VERDADE na tela: imagem sem caminho (navegador) e depois um texto
  await js(`(() => {
    const dt = new DataTransfer();
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
    dt.items.add(new File([png], 'foto do produto.png', { type: 'image/png' }));
    document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  })()`);
  await wait(700);
  const img = shelf.state().items.find((i) => i.name === 'foto do produto.png');
  assert(img && img.owned && fs.existsSync(img.path), 'imagem solta sem caminho é gravada pela prateleira');
  await js(`(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'Rua das Flores, 123\\nBotucatu - SP');
    document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    const dt2 = new DataTransfer();
    dt2.setData('text/plain', 'https://www.mercadolivre.com.br/ofertas');
    document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt2, bubbles: true, cancelable: true }));
  })()`);
  await wait(700);
  const kinds = shelf.state().items.map((i) => i.kind);
  assert(kinds.includes('text') && kinds.includes('link'), 'texto e link soltos na tela viram itens');

  // colar
  clipboard.writeText('código do pedido 48213');
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true }))`);
  await wait(500);
  assert(shelf.state().items[0].text === 'código do pedido 48213', 'Ctrl+V cola na prateleira (o mais novo fica em cima)');

  // arquivo que sumiu
  fs.unlinkSync(sumido);
  shelf.open();
  await wait(500);
  const rows = await js(`[...document.querySelectorAll('.item')].map(r => ({ n: r.querySelector('.name').textContent, s: r.querySelector('.sub').textContent, miss: r.classList.contains('missing') }))`);
  console.log('  itens:', JSON.stringify(rows.map((x) => x.n + ' | ' + x.s)));
  assert(rows.length === 7, '7 itens na tela');
  assert(rows.find((x) => x.n === 'vai-sumir.txt').miss, 'arquivo apagado fica apagadinho');
  assert(rows.find((x) => x.n === 'contrato assinado.pdf').s === '150 KB', 'tamanho em KB');
  assert(await js(`!document.getElementById('all').hidden`), 'botão "Tudo" aparece com 2+ arquivos');
  fs.writeFileSync(path.join(out, 's2-cheia.png'), (await win().webContents.capturePage()).toPNG());

  // arrastar para fora: o Windows recebe os caminhos certos
  let dragged = null;
  const ids = shelf.state().items.filter((i) => i.path && !i.missing).map((i) => i.id);
  shelf.dragOut({ startDrag: (o) => (dragged = o) }, ids);
  assert(dragged && dragged.files.length === 3 && dragged.files.includes(pdf) && !dragged.icon.isEmpty(), 'arrastar para fora entrega os 3 arquivos ao Windows');
  assert(shelf.state().items.length === 7, '"Manter" deixa os itens depois de arrastar');
  await invoke('shelf:settings', { afterDrag: 'remove' });
  shelf.dragOut({ startDrag: () => {} }, [shelf.state().items.find((i) => i.name === 'contrato assinado.pdf').id]);
  assert(!shelf.state().items.some((i) => i.name === 'contrato assinado.pdf') && fs.existsSync(pdf), '"Tirar da prateleira" tira o item, mas o original continua no disco');
  await invoke('shelf:settings', { afterDrag: 'keep' });

  // tirar a imagem própria apaga a cópia dela
  await invoke('shelf:remove', [img.id]);
  assert(!fs.existsSync(img.path), 'tirar uma imagem guardada pela prateleira apaga a cópia');

  // soltar no ícone do canivete: fecha a prateleira, solta no ícone (evento real na tela do ícone)
  await invoke('shelf:close');
  await wait(400);
  const launcher = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/launcher/'));
  const lb = launcher.getBounds();
  const doc = path.join(tmp, 'planilha.xlsx');
  fs.writeFileSync(doc, 'x');
  await invoke('launcher:drop', { paths: [doc] });
  await wait(1200);
  assert(!!win() && win().isVisible(), 'soltar no ícone abre a prateleira');
  const wb = win().getBounds();
  const iconCx = lb.x + lb.width / 2;
  assert(Math.abs(wb.x + wb.width / 2 - iconCx) < 400 && (wb.x >= iconCx + 30 || wb.x + wb.width <= iconCx - 30), `abre ao lado do ícone (ícone x=${iconCx}, prateleira x=${wb.x}..${wb.x + wb.width})`);
  assert(shelf.state().items[0].name === 'planilha.xlsx', 'o que foi solto no ícone está em cima');
  // evento real de soltar no desenho do ícone
  const before = shelf.state().items.length;
  await launcher.webContents.executeJavaScript(`(() => {
    const dt = new DataTransfer(); dt.setData('text/plain', 'anotação solta no ícone');
    const o = { dataTransfer: dt, bubbles: true, cancelable: true, clientX: innerWidth / 2, clientY: innerHeight / 2 };
    document.dispatchEvent(new DragEvent('dragover', o));
    const glow = document.body.classList.contains('dropping');
    document.dispatchEvent(new DragEvent('drop', o));
    return glow;
  })()`).then((glow) => assert(glow, 'ícone acende quando algo passa por cima'));
  await wait(600);
  assert(shelf.state().items.length === before + 1, 'soltar no desenho do ícone guarda na prateleira');
  const fora = await launcher.webContents.executeJavaScript(`(() => { const dt = new DataTransfer(); dt.setData('text/plain','fora'); const e = new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: 5, clientY: 5 }); document.dispatchEvent(e); return e.defaultPrevented; })()`);
  assert(!fora, 'fora do ícone (área transparente) não aceita');
  await invoke('shelf:settings', { iconDrop: false });
  const off = await invoke('launcher:drop', { texts: ['não deve entrar'] });
  assert(off.added === 0 && !shelf.state().items.some((i) => i.text === 'não deve entrar'), 'dá para desligar o soltar no ícone');
  await invoke('shelf:settings', { iconDrop: true, theme: 'light' });
  await wait(300);
  fs.writeFileSync(path.join(out, 's3-clara.png'), (await win().webContents.capturePage()).toPNG());

  // salvo e volta igual depois de fechar
  shelf.flush();
  const saved = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'prateleira.json'), 'utf8'));
  assert(saved.items.length === shelf.state().items.length && saved.settings.theme === 'light', 'itens e configurações salvos em prateleira.json');

  // esvaziar (dois cliques)
  await js(`document.getElementById('clear').click()`);
  await wait(100);
  assert(shelf.state().items.length > 0, 'um clique em Esvaziar só pede confirmação');
  await js(`document.getElementById('clear').click()`);
  await wait(400);
  assert(shelf.state().items.length === 0 && fs.existsSync(pdf) && fs.existsSync(pasta), 'Esvaziar tira tudo sem apagar os originais');

  console.log(errors ? `FALHOU (${errors})` : 'TUDO OK');
  app.exit(errors ? 1 : 0);
});
