'use strict';
/**
 * Leitura de texto de imagens (OCR) 100% local e gratuita, com Tesseract.
 * Devolve as linhas com a posição de cada uma, para a tradução aparecer no mesmo lugar.
 */
const path = require('path');
const fs = require('fs');

let worker = null;
let workerLangs = null;
let starting = null;

/** No app instalado, o leitor e os dados ficam fora do .asar (app.asar.unpacked / resources). */
function paths() {
  let electronApp = null;
  try {
    electronApp = require('electron').app;
  } catch {
    /* fora do Electron (testes) */
  }
  const packaged = electronApp && electronApp.isPackaged;
  const unpack = (p) => p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  const workerPath = unpack(require.resolve('tesseract.js/src/worker-script/node/index.js'));
  const corePath = unpack(path.dirname(require.resolve('tesseract.js-core/package.json')));
  const langPath = packaged
    ? path.join(process.resourcesPath, 'ocr-data')
    : path.join(__dirname, '..', '..', 'build', 'ocr-data');
  return { workerPath, corePath, langPath };
}

async function getWorker(langs) {
  const key = langs.join('+');
  if (worker && workerLangs === key) return worker;
  if (starting && workerLangs === key) return starting;
  if (worker) {
    await worker.terminate().catch(() => {});
    worker = null;
  }
  const { createWorker } = require('tesseract.js');
  const p = paths();
  if (!fs.existsSync(p.langPath)) throw new Error('Dados de leitura de texto não encontrados: ' + p.langPath);
  workerLangs = key;
  starting = createWorker(langs, 1 /* LSTM */, {
    workerPath: p.workerPath,
    corePath: p.corePath,
    langPath: p.langPath,
    cachePath: p.langPath,
    cacheMethod: 'none',
    gzip: true
  }).then((w) => {
    worker = w;
    starting = null;
    return w;
  });
  return starting;
}

/**
 * @param {Buffer} png imagem (de preferência já ampliada 2-3x: texto de tela é pequeno)
 * @param {string[]} langs ex.: ['eng','por','spa']
 * @returns {{ text: string, lines: Array<{ text, bbox:{x0,y0,x1,y1}, confidence }> }}
 */
async function recognize(png, langs = ['eng', 'por', 'spa']) {
  const w = await getWorker(langs);
  const { data } = await w.recognize(png, {}, { blocks: true, text: true });
  const lines = [];
  for (const b of data.blocks || []) {
    for (const p of b.paragraphs || []) {
      for (const l of p.lines || []) {
        const text = (l.text || '').replace(/\s+/g, ' ').trim();
        if (text) lines.push({ text, bbox: l.bbox, confidence: l.confidence, paragraph: p.bbox });
      }
    }
  }
  return { text: (data.text || '').trim(), lines };
}

async function terminate() {
  if (worker) await worker.terminate().catch(() => {});
  worker = null;
  workerLangs = null;
}

module.exports = { recognize, terminate, paths };
