'use strict';
/** Arquivo JSON gravado de forma segura: .tmp completo → troca; mantém uma cópia .bak da versão anterior. */
const fs = require('fs');
const path = require('path');

function read(file, fallback) {
  for (const f of [file, file + '.tmp', file + '.bak']) {
    try {
      return JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch {
      /* tenta o próximo */
    }
  }
  return fallback;
}

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, JSON.stringify(data, null, 2));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
  } catch {
    /* sem cópia anterior */
  }
  fs.renameSync(tmp, file);
}

module.exports = { read, write };
