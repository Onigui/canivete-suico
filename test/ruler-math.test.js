'use strict';
const test = require('node:test');
const assert = require('node:assert');
const RM = require('../src/shared/ruler-math');

/** Monta um EDID mínimo válido: monitor 527x296 mm, nativo 1920x1080. */
function fakeEdid({ wMm = 527, hMm = 296, nW = 1920, nH = 1080, cmW = 53, cmH = 30 } = {}) {
  const b = new Uint8Array(128);
  b.set([0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00], 0);
  b[8] = 0x10; b[9] = 0xac; // "DEL"
  b[10] = 0x34; b[11] = 0x12;
  b[21] = cmW; b[22] = cmH;
  const d = 54;
  b[d] = 0x02; b[d + 1] = 0x3a; // pixel clock != 0
  b[d + 2] = nW & 0xff; b[d + 4] = (nW >> 8) << 4;
  b[d + 5] = nH & 0xff; b[d + 7] = (nH >> 8) << 4;
  b[d + 12] = wMm & 0xff; b[d + 13] = hMm & 0xff;
  b[d + 14] = ((wMm >> 8) << 4) | (hMm >> 8);
  return b;
}

test('lê tamanho físico e resolução nativa do EDID', () => {
  const m = RM.parseEdid(fakeEdid());
  assert.strictEqual(m.manufacturer, 'DEL');
  assert.strictEqual(m.widthMm, 527);
  assert.strictEqual(m.heightMm, 296);
  assert.strictEqual(m.nativeW, 1920);
  assert.strictEqual(m.nativeH, 1080);
  assert.strictEqual(m.precision, 'mm');
});

test('EDID inválido retorna null', () => {
  assert.strictEqual(RM.parseEdid(new Uint8Array(128)), null);
  assert.strictEqual(RM.parseEdid(null), null);
});

test('descriptor sem mm cai para os bytes em cm', () => {
  const e = fakeEdid();
  e[54] = 0; e[55] = 0; // sem detailed timing
  const m = RM.parseEdid(e);
  assert.strictEqual(m.widthMm, 530);
  assert.strictEqual(m.precision, 'cm');
});

test('1 cm na tela = 1 cm real, com escala de 100%, 125% e 150%', () => {
  const mon = { widthMm: 527, heightMm: 296, precision: 'mm' };
  for (const scale of [1, 1.25, 1.5]) {
    const si = { physW: 1920, physH: 1080, scaleFactor: scale };
    const dpm = RM.computeDipPerMm(si, mon);
    // 10 mm em DIPs × escala = pixels físicos; pixels físicos / (px por mm) = 10 mm
    const physPx = 10 * dpm.x * scale;
    assert.ok(Math.abs(physPx / (1920 / 527) - 10) < 1e-9, `escala ${scale}`);
  }
});

test('régua de 30 cm mantém a proporção exata', () => {
  const si = { physW: 2560, physH: 1440, scaleFactor: 1.25 };
  const mon = { widthMm: 597, heightMm: 336, precision: 'mm' };
  const dpm = RM.computeDipPerMm(si, mon);
  const px15 = 150 * dpm.x;
  const px30 = 300 * dpm.x;
  assert.ok(Math.abs(px30 / px15 - 2) < 1e-12);
});

test('tela girada (retrato) troca largura e altura', () => {
  const mon = { widthMm: 527, heightMm: 296, precision: 'mm' };
  const dpm = RM.computeDipPerMm({ physW: 1080, physH: 1920, scaleFactor: 1 }, mon);
  assert.ok(Math.abs(dpm.x - 1080 / 296) < 1e-9);
  assert.ok(Math.abs(dpm.y - 1920 / 527) < 1e-9);
});

test('sem EDID usa 96 DPI e o fator de calibração', () => {
  const dpm = RM.computeDipPerMm({ physW: 1920, physH: 1080, scaleFactor: 1 }, null, 1.1);
  assert.ok(Math.abs(dpm.x - (96 / 25.4) * 1.1) < 1e-9);
  assert.strictEqual(dpm.source, 'fallback');
});

test('calibração por medição: 10 cm mediram 9,7 cm → aumenta 10/9,7', () => {
  const f = RM.calibrationFromMeasurement(1, 100, 97);
  assert.ok(Math.abs(f - 100 / 97) < 1e-12);
  // aplicada duas vezes de forma consistente
  const f2 = RM.calibrationFromMeasurement(f, 100, 100);
  assert.strictEqual(f2, f);
});

test('associa o monitor certo em configuração com 2 telas', () => {
  const a = { id: 'A', widthMm: 527, heightMm: 296, nativeW: 1920, nativeH: 1080 };
  const b = { id: 'B', widthMm: 597, heightMm: 336, nativeW: 2560, nativeH: 1440 };
  assert.strictEqual(RM.matchMonitor({ physW: 2560, physH: 1440 }, [a, b], 2).id, 'B');
  assert.strictEqual(RM.matchMonitor({ physW: 1920, physH: 1080 }, [a, b], 2).id, 'A');
});

test('janela da régua: 15 cm horizontal', () => {
  const dpm = { x: 4, y: 4 };
  const s = RM.rulerWindowSize({ lengthMm: 150, orientation: 'horizontal', dipPerMm: dpm });
  assert.deepStrictEqual(s, { width: 640, height: 128 });
  const v = RM.rulerWindowSize({ lengthMm: 150, orientation: 'vertical', dipPerMm: dpm });
  assert.deepStrictEqual(v, { width: 128, height: 640 });
});

test('traços: 15 cm tem 151 traços e rótulos 0..15', () => {
  const t = RM.buildTicks(150, 'cm');
  assert.strictEqual(t.length, 151);
  assert.deepStrictEqual(t.filter((x) => x.label).map((x) => x.label), Array.from({ length: 16 }, (_, i) => String(i)));
  const inch = RM.buildTicks(152.4, 'in');
  assert.strictEqual(inch.filter((x) => x.label).length, 7);
});
