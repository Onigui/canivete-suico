'use strict';
/**
 * Armazenamento das notas, pensado para NUNCA perder informação:
 *  - arquivo próprio (notas.json), separado das configurações;
 *  - gravação atômica: grava num .tmp completo e só então troca pelo original
 *    (se faltar energia no meio, o arquivo antigo continua inteiro);
 *  - backup automático diário (backups/notas-AAAA-MM-DD.json), guardando os últimos 30;
 *  - ao abrir, se o arquivo principal estiver danificado, recupera do .tmp ou do backup mais novo;
 *  - lixeira: notas excluídas ficam 30 dias antes de sumir de vez.
 * Não depende do Electron (recebe a pasta em init), para poder ser testado com node --test.
 */
const fs = require('fs');
const path = require('path');

const FILE = 'notas.json';
const BACKUP_DIR = 'backups';
const KEEP_BACKUPS = 30;
const TRASH_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

let dir = null;
let notes = [];
let timer = null;
let lastError = null;

const file = () => path.join(dir, FILE);
const backupDir = () => path.join(dir, BACKUP_DIR);

function today(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parse(txt) {
  const data = JSON.parse(txt);
  const list = Array.isArray(data) ? data : data && Array.isArray(data.notes) ? data.notes : null;
  if (!list) throw new Error('formato inválido');
  return list.filter((n) => n && typeof n.id === 'string');
}

function tryRead(p) {
  try {
    return parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

/** Grava de forma atômica: .tmp completo → troca pelo arquivo final. */
function atomicWrite(p, content) {
  const tmp = p + '.tmp';
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, content);
    fs.fsyncSync(fd); // garante que foi para o disco antes de trocar
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, p);
}

function listBackups() {
  try {
    return fs
      .readdirSync(backupDir())
      .filter((f) => /^notas-\d{4}-\d{2}-\d{2}.*\.json$/.test(f))
      .sort()
      .reverse()
      .map((name) => {
        const p = path.join(backupDir(), name);
        const list = tryRead(p);
        return { name, date: name.slice(6, 16), count: list ? list.filter((n) => n.status !== 'trash').length : 0, valid: !!list };
      });
  } catch {
    return [];
  }
}

/** Normaliza notas antigas (v0.2.x usava "hidden") para o formato com status. */
function normalize(n) {
  const out = { ...n };
  if (!out.status) out.status = out.hidden ? 'stored' : 'screen';
  delete out.hidden;
  if (!out.updatedAt) out.updatedAt = out.createdAt || new Date().toISOString();
  return out;
}

/**
 * Abre as notas. `legacy` = notas antigas guardadas nas configurações (migração da v0.2.x).
 * Retorna de onde veio: 'file' | 'tmp' | 'backup:<nome>' | 'legacy' | 'new'.
 */
function init(baseDir, legacy) {
  dir = baseDir;
  fs.mkdirSync(dir, { recursive: true });
  let source = 'new';
  let list = null;
  if (fs.existsSync(file())) {
    list = tryRead(file());
    if (list) source = 'file';
    else {
      // arquivo danificado: guarda uma cópia para análise e tenta recuperar
      try {
        fs.copyFileSync(file(), path.join(dir, `notas-danificado-${Date.now()}.json`));
      } catch {
        /* ignora */
      }
    }
  }
  if (!list) {
    list = tryRead(file() + '.tmp');
    if (list) source = 'tmp';
  }
  // primeira vez nesta versão: as notas antigas (das configurações) têm prioridade sobre backups
  if (!list && !fs.existsSync(file()) && Array.isArray(legacy) && legacy.length) {
    list = legacy;
    source = 'legacy';
  }
  if (!list) {
    for (const b of listBackups()) {
      if (!b.valid) continue;
      list = tryRead(path.join(backupDir(), b.name));
      if (list) {
        source = 'backup:' + b.name;
        break;
      }
    }
  }
  if (!list && Array.isArray(legacy) && legacy.length) {
    list = legacy;
    source = 'legacy';
  }
  notes = (list || []).map(normalize);
  purgeTrash();
  if (source !== 'file') flush();
  dailyBackup();
  return source;
}

function all() {
  return notes;
}

function find(id) {
  return notes.find((n) => n.id === id);
}

function add(note) {
  notes.push(normalize(note));
  save();
}

function touch(note) {
  note.updatedAt = new Date().toISOString();
}

/** Agenda gravação (vários eventos seguidos viram uma gravação só). */
function save(delay = 400) {
  clearTimeout(timer);
  timer = setTimeout(flush, delay);
}

function flush() {
  clearTimeout(timer);
  timer = null;
  if (!dir) return;
  try {
    atomicWrite(file(), JSON.stringify({ version: 1, savedAt: new Date().toISOString(), notes }, null, 2));
    lastError = null;
    dailyBackup(); // primeira gravação do dia também gera o backup do dia (se ainda não existir)
  } catch (e) {
    lastError = e;
    console.error('Falha ao salvar notas:', e);
  }
}

/** Uma cópia por dia; mantém as últimas 30. */
function dailyBackup(force = false, suffix = '') {
  if (!dir) return null;
  const name = `notas-${today()}${suffix}.json`;
  const p = path.join(backupDir(), name);
  try {
    fs.mkdirSync(backupDir(), { recursive: true });
    if (!force && fs.existsSync(p)) return null;
    if (!notes.length && !force) return null;
    atomicWrite(p, JSON.stringify({ version: 1, savedAt: new Date().toISOString(), notes }, null, 2));
    const old = fs
      .readdirSync(backupDir())
      .filter((f) => /^notas-\d{4}-\d{2}-\d{2}.*\.json$/.test(f))
      .sort()
      .reverse()
      .slice(KEEP_BACKUPS);
    for (const f of old) fs.unlinkSync(path.join(backupDir(), f));
    return name;
  } catch (e) {
    console.error('Falha no backup das notas:', e);
    return null;
  }
}

/** Lixeira: apaga de vez o que está lá há mais de 30 dias. */
function purgeTrash(now = Date.now()) {
  const before = notes.length;
  notes = notes.filter((n) => !(n.status === 'trash' && n.deletedAt && now - new Date(n.deletedAt).getTime() > TRASH_DAYS * DAY_MS));
  if (notes.length !== before) save();
  return before - notes.length;
}

function moveToTrash(id) {
  const n = find(id);
  if (!n) return null;
  n.prevStatus = n.status === 'trash' ? n.prevStatus : n.status;
  n.status = 'trash';
  n.deletedAt = new Date().toISOString();
  touch(n);
  flush(); // exclusão grava na hora
  return n;
}

function restoreFromTrash(id) {
  const n = find(id);
  if (!n || n.status !== 'trash') return null;
  n.status = n.prevStatus === 'screen' ? 'screen' : 'stored';
  delete n.deletedAt;
  delete n.prevStatus;
  touch(n);
  flush();
  return n;
}

/** Apaga de vez (só a partir da lixeira). */
function destroy(id) {
  const i = notes.findIndex((n) => n.id === id && n.status === 'trash');
  if (i < 0) return false;
  notes.splice(i, 1);
  flush();
  return true;
}

/** Descarta uma nota vazia que nunca foi usada (não vai nem para a Lixeira: não há nada a perder). */
function discard(id) {
  const i = notes.findIndex((n) => n.id === id);
  if (i < 0) return false;
  notes.splice(i, 1);
  flush();
  return true;
}

function emptyTrash() {
  const before = notes.length;
  notes = notes.filter((n) => n.status !== 'trash');
  flush();
  return before - notes.length;
}

/** Restaura um backup inteiro (antes, guarda um backup do estado atual). */
function restoreBackup(name) {
  if (!/^notas-[\w-]+\.json$/.test(name)) throw new Error('nome de backup inválido');
  const list = tryRead(path.join(backupDir(), name));
  if (!list) throw new Error('backup danificado');
  dailyBackup(true, '-antes-de-restaurar');
  notes = list.map(normalize);
  flush();
  return notes.length;
}

/** Exporta todas as notas (menos a lixeira) para um arquivo escolhido. */
function exportTo(p) {
  const list = notes.filter((n) => n.status !== 'trash');
  fs.writeFileSync(p, JSON.stringify({ version: 1, app: 'Canivete Suíço', exportedAt: new Date().toISOString(), notes: list }, null, 2));
  return list.length;
}

/** Importa de um arquivo exportado. Nunca sobrescreve: notas com mesmo id viram cópias. */
function importFrom(p, newId) {
  const list = parse(fs.readFileSync(p, 'utf8'));
  let count = 0;
  for (const raw of list) {
    const n = normalize(raw);
    if (n.status === 'trash') continue;
    if (find(n.id)) n.id = newId();
    n.status = 'stored'; // entram guardadas na Central, sem encher a tela
    notes.push(n);
    count++;
  }
  flush();
  return count;
}

module.exports = {
  init,
  all,
  find,
  add,
  touch,
  save,
  flush,
  dailyBackup,
  listBackups,
  purgeTrash,
  moveToTrash,
  restoreFromTrash,
  destroy,
  discard,
  emptyTrash,
  restoreBackup,
  exportTo,
  importFrom,
  lastError: () => lastError,
  TRASH_DAYS
};
