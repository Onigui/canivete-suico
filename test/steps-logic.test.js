'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../src/shared/steps-logic');

const click = (o) => ({ t: 'step', kind: 'click', button: 'left', file: `f${o.seq}.png`, w: 1920, h: 1080, x: 500, y: 300, at: 1000, ...o });

test('frases em português', () => {
  assert.strictEqual(S.describe({ kind: 'click', button: 'left', el: 'Salvar', ct: 'ControlType.Button', app: 'Bloco de Notas' }), 'Clique no botão "Salvar" em Bloco de Notas');
  assert.strictEqual(S.describe({ kind: 'double', el: 'contrato.pdf', ct: 'ControlType.ListItem', app: 'explorer' }), 'Clique duas vezes em "contrato.pdf" em Explorador de Arquivos');
  assert.strictEqual(S.describe({ kind: 'click', button: 'right', el: '', ct: 'ControlType.Pane', app: '', title: 'Planilha1 - Excel' }), 'Clique com o botão direito no ponto marcado em Planilha1 - Excel');
  assert.strictEqual(S.describe({ kind: 'click', button: 'left', el: 'Pesquisar', ct: 'ControlType.Edit', app: 'Google Chrome', typed: true }), 'Clique no campo "Pesquisar" em Google Chrome e digite o texto');
  assert.strictEqual(S.describe({ kind: 'key', key: 'Ctrl+C', app: 'Microsoft Excel' }), 'Aperte Ctrl+C em Microsoft Excel');
  assert.strictEqual(S.describe({ kind: 'click', button: 'left', el: 'Chrome Legacy Window', ct: 'ControlType.Pane', app: 'Google Chrome' }), 'Clique no ponto marcado em Google Chrome');
  assert.strictEqual(S.describe({ kind: 'click', button: 'left', el: 'Google Chrome', ct: 'ControlType.Window', app: 'Google Chrome' }), 'Clique no ponto marcado em Google Chrome', 'nome igual ao programa não ajuda');
  assert.strictEqual(S.describe({ kind: 'drag', el: 'foto.jpg', ct: 'ControlType.ListItem', app: 'explorer' }), 'Arraste a partir de "foto.jpg" em Explorador de Arquivos até o ponto final');
  assert.strictEqual(S.describe({ kind: 'snap', app: '' }), 'Veja a tela');
  assert.ok(S.describe({ kind: 'click', button: 'left', el: 'x'.repeat(200), ct: 'ControlType.Text' }).length < 90);
});

test('clique duplo junta dois cliques e libera a imagem do segundo', () => {
  let r = S.addEvent([], click({ seq: 1 }));
  r = S.addEvent(r.steps, click({ seq: 2, at: 1300, x: 503 }));
  assert.strictEqual(r.steps.length, 1);
  assert.strictEqual(r.steps[0].kind, 'double');
  assert.strictEqual(r.drop, 'f2.png');
  const longe = S.addEvent(S.addEvent([], click({ seq: 1 })).steps, click({ seq: 2, at: 1300, x: 600 }));
  assert.strictEqual(longe.steps.length, 2, 'longe não é duplo');
  const devagar = S.addEvent(S.addEvent([], click({ seq: 1 })).steps, click({ seq: 2, at: 2000 }));
  assert.strictEqual(devagar.steps.length, 2, 'devagar não é duplo');
});

test('arrastar e digitar marcam o passo certo', () => {
  let r = S.addEvent([], click({ seq: 1 }));
  r = S.addEvent(r.steps, { t: 'drag', seq: 1, x: 900, y: 700 });
  assert.strictEqual(r.steps[0].kind, 'drag');
  assert.strictEqual(r.steps[0].x2, 900);
  r = S.addEvent(r.steps, click({ seq: 2, at: 5000, ct: 'ControlType.Edit' }));
  r = S.addEvent(r.steps, { t: 'type' });
  r = S.addEvent(r.steps, { t: 'type' });
  assert.strictEqual(r.steps[1].typed, true);
  assert.strictEqual(r.steps[0].typed, false);
});

test('teclas: desligadas ou atalhos do próprio canivete não entram', () => {
  const key = { t: 'step', kind: 'key', key: 'Ctrl+Alt+G', file: 'k.png', w: 10, h: 10, x: -1, y: -1 };
  assert.strictEqual(S.addEvent([], key, { ignoreKeys: ['Ctrl+Alt+G'] }).steps.length, 0);
  assert.strictEqual(S.addEvent([], { ...key, key: 'Enter' }, { keys: false }).drop, 'k.png');
  assert.strictEqual(S.addEvent([], { ...key, key: 'Enter' }).steps.length, 1);
});

test('recortes: tela, janela e zoom sempre dentro da imagem', () => {
  const st = { w: 1920, h: 1080, x: 1900, y: 20, win: [1200, -8, 1928, 700] };
  assert.deepStrictEqual(S.cropRect(st, 'screen'), { x: 0, y: 0, w: 1920, h: 1080 });
  assert.deepStrictEqual(S.cropRect(st, 'window'), { x: 1200, y: 0, w: 720, h: 700 });
  assert.deepStrictEqual(S.cropRect(st, 'zoom'), { x: 960, y: 0, w: 960, h: 600 });
  assert.deepStrictEqual(S.cropRect({ ...st, win: [0, 0, 50, 50] }, 'window'), { x: 0, y: 0, w: 1920, h: 1080 }, 'janela minúscula: tela inteira');
  assert.deepStrictEqual(S.cropRect({ ...st, x: -1, y: -1 }, 'zoom'), { x: 0, y: 0, w: 1920, h: 1080 }, 'sem clique: tela inteira');
  const r = S.markerRadius({ w: 1920, h: 1080 });
  assert.ok(r >= 14 && r <= 34);
});

test('resumo e título', () => {
  assert.strictEqual(S.summary([1, 2, 3], 80000), '3 passos · 1 min 20 s');
  assert.strictEqual(S.summary([1], 5000), '1 passo · 5 s');
  assert.strictEqual(S.defaultTitle(new Date(2026, 11, 15, 16, 5)), 'Guia de 15/12/2026 16:05');
  assert.strictEqual(S.esc('<b>"a"</b>'), '&lt;b&gt;&quot;a&quot;&lt;/b&gt;');
});

test('página exportada: passos numerados, textos escapados, observação', () => {
  const g = { title: 'Como emitir <nota>', steps: [{ text: 'Clique em "Emitir"', note: 'Use o CNPJ\nda matriz' }, { kind: 'key', key: 'Enter', app: '' }] };
  const html = S.buildHtml(g, ['data:image/jpeg;base64,AAA', null], new Date(2026, 11, 15));
  assert.ok(html.includes('<title>Como emitir &lt;nota&gt;</title>'));
  assert.ok(html.includes('Clique em &quot;Emitir&quot;'));
  assert.ok(html.includes('Use o CNPJ<br>da matriz'));
  assert.ok(html.includes('Aperte Enter'), 'passo sem texto usa a frase automática');
  assert.ok(html.includes('2 passos · 15/12/2026'));
  assert.strictEqual((html.match(/<img /g) || []).length, 1);
});
