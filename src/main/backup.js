'use strict';
/**
 * Cópia de segurança de tudo do Canivete (notas, calculadora, prateleira, guias, documentos, configurações)
 * num único .zip, e restauração. Usada também na mudança da versão antiga para a da Microsoft Store.
 */
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

// pastas do Chromium que não são dados da pessoa
const SKIP = new Set(['Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'GrShaderCache', 'ShaderCache',
  'blob_storage', 'Crashpad', 'Dictionaries', 'logs', 'Network', 'Service Worker', 'Session Storage', 'Shared Dictionary', 'SharedStorage',
  'Partitions', 'IndexedDB', 'WebStorage', 'VideoDecodeStats', 'Local Storage', 'sentry', 'ocr-cache', 'tessdata']);
const SKIP_FILES = /^(Cookies|Cookies-journal|Network Persistent State|TransportSecurity|Trust Tokens.*|Preferences|Local State|DIPS.*|lockfile|SingletonLock|SingletonCookie|SingletonSocket|.*\.log|.*\.tmp)$/i;

const backupDir = () => path.join(app.getPath('documents'), 'Canivete Suíço - cópias de segurança');

function walk(dir, base, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!base && SKIP.has(e.name)) continue;
      walk(path.join(dir, e.name), rel, out);
    } else if (e.isFile() && !SKIP_FILES.test(e.name)) out.push(rel);
  }
  return out;
}

/** Cria o .zip. Devolve o caminho. */
function create(dest) {
  const PizZip = require('pizzip');
  const zip = new PizZip();
  const root = app.getPath('userData');
  const files = walk(root, '', []);
  for (const rel of files) zip.file(rel, fs.readFileSync(path.join(root, rel)));
  zip.file('canivete-backup.json', JSON.stringify({ app: 'Canivete Suíço', version: app.getVersion(), createdAt: new Date().toISOString(), files: files.length }, null, 2));
  const p2 = (n) => String(n).padStart(2, '0');
  const d = new Date();
  let file = dest || path.join(backupDir(), `canivete-${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}h${p2(d.getMinutes())}m${p2(d.getSeconds())}.zip`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let i = 2; !dest && fs.existsSync(file); i++) file = file.replace(/( \(\d+\))?\.zip$/, ` (${i}).zip`);
  fs.writeFileSync(file, zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }));
  return { file, count: files.length };
}

/** Lê o resumo de uma cópia (ou null se não for do Canivete). */
function inspect(file) {
  try {
    const PizZip = require('pizzip');
    const zip = new PizZip(fs.readFileSync(file));
    const meta = zip.file('canivete-backup.json');
    return meta ? JSON.parse(meta.asText()) : null;
  } catch {
    return null;
  }
}

/** A cópia mais recente na pasta padrão (para a migração). */
function latest() {
  try {
    const files = fs.readdirSync(backupDir()).filter((f) => /^canivete-.*\.zip$/i.test(f)).map((f) => path.join(backupDir(), f));
    files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    return files[0] || null;
  } catch {
    return null;
  }
}

/** Restaura por cima dos dados atuais (guarda uma cópia do que existia antes). Precisa reiniciar o app depois. */
function restore(file) {
  const PizZip = require('pizzip');
  const zip = new PizZip(fs.readFileSync(file));
  if (!zip.file('canivete-backup.json')) throw new Error('este arquivo não é uma cópia de segurança do Canivete');
  const root = app.getPath('userData');
  try {
    create(path.join(backupDir(), `antes-de-restaurar-${Date.now()}.zip`));
  } catch {
    /* sem como guardar o atual: segue */
  }
  let n = 0;
  for (const [rel, entry] of Object.entries(zip.files)) {
    if (entry.dir || rel === 'canivete-backup.json') continue;
    const target = path.resolve(root, rel);
    if (!target.startsWith(path.resolve(root) + path.sep)) continue; // nada fora da pasta do app
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, entry.asNodeBuffer());
    n++;
  }
  return { count: n };
}

module.exports = { create, restore, inspect, latest, backupDir };
