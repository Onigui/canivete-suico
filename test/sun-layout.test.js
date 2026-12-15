'use strict';
const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/shared/sun-layout');

const BTN = 54; // tamanho do botão da ferramenta
const deg = (a) => Math.round(((a * 180) / Math.PI + 360) % 360);

test('longe das bordas: sol completo, distribuído por igual', () => {
  const a = L.toolAngles(5, { left: 800, right: 800, up: 500, down: 500 });
  assert.deepStrictEqual(a.map(deg).sort((x, y) => x - y), [54, 126, 198, 270, 342]);
  assert.ok(L.minGap(a) > BTN, 'nenhum encavala');
  assert.deepStrictEqual(L.toolAngles(4, null).map(deg), [270, 0, 90, 180]);
});

test('encostado na borda direita: usa todo o lado livre, sem encavalar', () => {
  const a = L.toolAngles(5, { left: 1800, right: 56, up: 400, down: 600 });
  assert.ok(L.minGap(a) > BTN, `espaçados (menor distância ${Math.round(L.minGap(a))}px)`);
  assert.ok(a.every((x) => Math.cos(x) <= 0.01 || 105 * Math.cos(x) + 31 <= 56), 'nenhum sai pela direita');
});

test('no canto: aproveita o quarto de círculo + o que mais couber, sem encavalar com 5', () => {
  const a = L.toolAngles(5, { left: 1800, right: 56, up: 56, down: 900 });
  assert.ok(L.minGap(a) > BTN * 0.95, `espaçados no canto (menor distância ${Math.round(L.minGap(a))}px)`);
});

test('só encavala quando realmente falta lugar', () => {
  const a = L.toolAngles(12, { left: 1800, right: 56, up: 56, down: 900 });
  assert.strictEqual(a.length, 12);
  assert.ok(L.minGap(a) < BTN, 'com muitas ferramentas no canto, aí sim encavala');
});

test('primeira ferramenta fica em cima', () => {
  const a = L.toolAngles(3, { left: 1800, right: 56, up: 500, down: 500 });
  assert.ok(Math.sin(a[0]) <= Math.sin(a[1]) && Math.sin(a[1]) <= Math.sin(a[2]));
});

test('no canto, os raios esticam para os botões não encostarem', () => {
  const sp = { left: 1800, right: 56, up: 56, down: 900 };
  const r = L.layout(5, sp);
  assert.ok(r.radius > 105, `raio esticado para ${r.radius}`);
  assert.ok(L.minGap(r.angles, r.radius) >= 54, `sem encostar (${Math.round(L.minGap(r.angles, r.radius))}px)`);
  const meio = L.layout(5, null);
  assert.strictEqual(meio.radius, 105, 'no meio da tela fica no tamanho normal');
});

test('canto com muitas ferramentas: duas voltas, sem encostar e tudo dentro da tela', () => {
  const sp = { left: 1800, right: 56, up: 900, down: 56 };
  for (const n of [7, 8]) {
    const r = L.layout(n, sp);
    assert.strictEqual(r.points.length, n);
    assert.strictEqual(r.rings, 2, `${n} ferramentas no canto usam duas voltas`);
    assert.ok(L.minDist(r.points) >= 54, `${n}: sem encostar (${Math.round(L.minDist(r.points))}px)`);
    for (const p of r.points) {
      const x = p.r * Math.cos(p.a);
      const y = p.r * Math.sin(p.a);
      assert.ok(x + 27 <= 56 && y + 27 <= 56 && p.r + 27 <= 150, 'botão inteiro na tela e na janela do sol');
    }
  }
  const meio = L.layout(7, null);
  assert.ok(!meio.rings && meio.points.every((p) => p.r === 105), 'no meio da tela continua uma volta só');
});
