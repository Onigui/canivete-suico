'use strict';
// Copia a seção da versão atual do CHANGELOG.md para build/release-notes.md
// (o electron-builder usa esse texto como descrição da release, e o app mostra ao oferecer a atualização).
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const { version } = require(path.join(root, 'package.json'));
const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');

const re = new RegExp(`^## \\[?v?${version.replace(/\./g, '\\.')}\\]?.*$`, 'm');
const m = changelog.match(re);
let notes = 'Melhorias e correções.';
if (m) {
  const rest = changelog.slice(m.index + m[0].length);
  const end = rest.search(/^## /m);
  notes = (end === -1 ? rest : rest.slice(0, end)).trim() || notes;
} else {
  console.warn(`Aviso: CHANGELOG.md não tem seção para ${version}.`);
}

fs.mkdirSync(path.join(root, 'build'), { recursive: true });
fs.writeFileSync(path.join(root, 'build', 'release-notes.md'), notes + '\n');
console.log(`Notas da versão ${version}:\n${notes}`);
