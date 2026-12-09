'use strict';
// Junta os dados de reconhecimento de texto (OCR) numa pasta só, que vai junto com o instalador
// (fora do arquivo .asar, para o leitor de texto conseguir abrir).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'build', 'ocr-data');
fs.mkdirSync(out, { recursive: true });
for (const lang of ['eng', 'por', 'spa']) {
  const src = path.join(root, 'node_modules', '@tesseract.js-data', lang, '4.0.0_best_int', `${lang}.traineddata.gz`);
  fs.copyFileSync(src, path.join(out, `${lang}.traineddata.gz`));
}
console.log('Dados de OCR prontos em', out, fs.readdirSync(out));
