'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../src/shared/sentinel-logic');

const img = (n, value = 100) => new Uint8Array(n).fill(value);
const withChange = (base, count, value = 250) => {
  const out = Uint8Array.from(base);
  for (let i = 0; i < count; i++) out[i] = value;
  return out;
};

test('diferença: conta só pontos que mudaram de verdade', () => {
  const a = img(1000);
  assert.strictEqual(S.diff(a, img(1000), 28, 1), 0);
  assert.strictEqual(S.diff(a, img(1000, 110), 28, 1), 0, 'variação pequena não conta');
  assert.strictEqual(S.diff(a, withChange(a, 50), 28, 1), 0.05);
  assert.strictEqual(S.diff(a, img(999), 28, 1), null, 'tamanhos diferentes não comparam');
});

test('cores: azul → verde com o mesmo brilho conta como mudança', () => {
  const px = (r, g, b, n) => { const o = new Uint8Array(n * 3); for (let i = 0; i < n; i++) o.set([r, g, b], i * 3); return o; };
  const azul = px(34, 102, 204, 100); // #2266cc (brilho ~93)
  const verde = px(34, 170, 68, 100); // #22aa44 (brilho ~118)
  assert.strictEqual(S.diff(azul, verde), 1, 'todas as cores mudaram');
  const vermelho = px(200, 40, 40, 100);
  const verdeEscuro = px(40, 110, 40, 100); // brilhos parecidos (~89 e ~81)
  assert.strictEqual(S.diff(vermelho, verdeEscuro), 1, 'luz vermelha → verde é detectada');
  const d = S.createDetector({ mode: 'change' });
  d.step(azul);
  assert.ok(d.step(verde).alert);
});

test('modo "quando mudar": primeira amostra é a referência; avisa ao passar do limite', () => {
  const d = S.createDetector({ mode: 'change', sensitivity: 'media', channels: 1 });
  const base = img(10000);
  assert.strictEqual(d.step(base).alert, false);
  assert.strictEqual(d.step(withChange(base, 50)).alert, false, '0,5% não passa na sensibilidade média (1%)');
  assert.strictEqual(d.step(withChange(base, 200)).alert, true, '2% passa');
});

test('sensibilidade alta pega mudança pequena; baixa ignora', () => {
  const base = img(10000);
  const pouco = withChange(base, 50); // 0,5%
  const alta = S.createDetector({ sensitivity: 'alta', channels: 1 });
  alta.step(base);
  assert.ok(alta.step(pouco).alert);
  const baixa = S.createDetector({ sensitivity: 'baixa', channels: 1 });
  baixa.step(base);
  assert.ok(!baixa.step(withChange(base, 300)).alert, '3% não passa na baixa (5%)');
});

test('modo "quando parar de mudar": só avisa depois de mudar e ficar parado', () => {
  const d = S.createDetector({ mode: 'still', sensitivity: 'media', stillSeconds: 5, channels: 1 });
  let t = 0;
  const base = img(10000);
  d.step(base, (t += 1000));
  assert.strictEqual(d.step(base, (t += 1000)).alert, false, 'parado desde o início: não avisa');
  assert.strictEqual(d.step(base, (t += 9000)).alert, false, 'continua sem avisar');
  let cur = base;
  for (let i = 1; i <= 4; i++) {
    cur = withChange(base, i * 300); // barra de progresso andando
    assert.strictEqual(d.step(cur, (t += 1000)).moving, true);
  }
  assert.strictEqual(d.step(cur, (t += 3000)).alert, false, 'parado há 3s: ainda não');
  assert.strictEqual(d.step(cur, (t += 2500)).alert, true, 'parado há 5,5s: avisa');
  assert.strictEqual(d.step(cur, (t += 5000)).alert, false, 'não repete o aviso sem nova mudança');
});

test('reset e reconfigurar começam nova referência', () => {
  const d = S.createDetector({ mode: 'change', channels: 1 });
  const base = img(1000);
  d.step(base);
  d.reset();
  assert.strictEqual(d.step(withChange(base, 500)).alert, false, 'depois do reset, a amostra vira referência');
  d.configure({ mode: 'still' });
  assert.strictEqual(d.mode, 'still');
});

test('amostra em cores e tamanho reduzido', () => {
  const g = S.toSample(new Uint8ClampedArray([255, 10, 20, 255, 0, 0, 0, 255]));
  assert.deepStrictEqual([...g], [255, 10, 20, 0, 0, 0]);
  assert.deepStrictEqual(S.sampleSize(1200, 300), { width: 240, height: 60 });
  assert.deepStrictEqual(S.sampleSize(100, 50), { width: 100, height: 50 });
});

test('recorte da área dentro da captura e janela sob o ponto', () => {
  const r = S.cropRatios({ x: 150, y: 200, width: 100, height: 50 }, { x: 100, y: 100, width: 1000, height: 500 });
  assert.deepStrictEqual(r, { x: 0.05, y: 0.2, w: 0.1, h: 0.1 });
  const frente = { hwnd: 'a', bounds: { x: 0, y: 0, width: 500, height: 500 } };
  const atras = { hwnd: 'b', bounds: { x: 0, y: 0, width: 1500, height: 900 } };
  assert.strictEqual(S.windowAt({ x: 100, y: 100 }, [frente, atras]).hwnd, 'a');
  assert.strictEqual(S.windowAt({ x: 800, y: 100 }, [frente, atras]).hwnd, 'b');
  assert.strictEqual(S.windowAt({ x: 100, y: 100 }, [{ ...frente, minimized: true }, atras]).hwnd, 'b');
  assert.strictEqual(S.windowAt({ x: 5000, y: 0 }, [frente]), null);
});
