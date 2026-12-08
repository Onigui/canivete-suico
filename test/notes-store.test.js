'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// cada teste usa uma pasta nova e uma instância nova do módulo
function fresh() {
  delete require.cache[require.resolve('../src/main/notes-store')];
  const store = require('../src/main/notes-store');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canivete-notas-'));
  return { store, dir };
}
const note = (id, extra = {}) => ({ id, text: 'nota ' + id, createdAt: new Date().toISOString(), ...extra });

test('migra notas antigas das configurações e grava arquivo próprio', () => {
  const { store, dir } = fresh();
  const src = store.init(dir, [note('a', { hidden: true }), note('b')]);
  assert.strictEqual(src, 'legacy');
  assert.strictEqual(store.find('a').status, 'stored');
  assert.strictEqual(store.find('b').status, 'screen');
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'notas.json'), 'utf8'));
  assert.strictEqual(saved.notes.length, 2);
});

test('arquivo danificado: recupera do backup e guarda cópia do danificado', () => {
  let { store, dir } = fresh();
  store.init(dir, [note('a'), note('b')]); // cria backup do dia
  fs.writeFileSync(path.join(dir, 'notas.json'), '{"notes": [ {"id": "a", "te'); // corrompido no meio
  delete require.cache[require.resolve('../src/main/notes-store')];
  store = require('../src/main/notes-store');
  const src = store.init(dir);
  assert.match(src, /^backup:/);
  assert.strictEqual(store.all().length, 2);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('notas-danificado-')));
});

test('gravação atômica não deixa .tmp para trás', () => {
  const { store, dir } = fresh();
  store.init(dir);
  store.add(note('x'));
  store.flush();
  assert.ok(fs.existsSync(path.join(dir, 'notas.json')));
  assert.ok(!fs.existsSync(path.join(dir, 'notas.json.tmp')));
});

test('excluir vai para a lixeira, restaurar volta, apagar de vez só da lixeira', () => {
  const { store, dir } = fresh();
  store.init(dir, [note('a'), note('b', { hidden: true })]);
  assert.strictEqual(store.destroy('a'), false, 'não apaga de vez fora da lixeira');
  store.moveToTrash('a');
  assert.strictEqual(store.find('a').status, 'trash');
  store.restoreFromTrash('a');
  assert.strictEqual(store.find('a').status, 'screen', 'volta para onde estava');
  store.moveToTrash('b');
  assert.strictEqual(store.destroy('b'), true);
  assert.strictEqual(store.find('b'), undefined);
});

test('lixeira apaga sozinha depois de 30 dias', () => {
  const { store, dir } = fresh();
  const old = new Date(Date.now() - 31 * 864e5).toISOString();
  const recent = new Date(Date.now() - 5 * 864e5).toISOString();
  store.init(dir, [note('velha', { status: 'trash', deletedAt: old }), note('nova', { status: 'trash', deletedAt: recent }), note('ok')]);
  assert.strictEqual(store.find('velha'), undefined);
  assert.ok(store.find('nova'));
  assert.ok(store.find('ok'));
});

test('backups: um por dia, restaura guardando o estado atual antes', () => {
  const { store, dir } = fresh();
  store.init(dir, [note('a')]);
  const backups = store.listBackups();
  assert.strictEqual(backups.length, 1);
  assert.strictEqual(backups[0].count, 1);
  store.add(note('b'));
  store.add(note('c'));
  store.flush();
  store.restoreBackup(backups[0].name);
  assert.strictEqual(store.all().length, 1);
  assert.ok(store.listBackups().some((b) => b.name.includes('antes-de-restaurar') && b.count === 3));
});

test('mantém só os 30 backups mais recentes', () => {
  const { store, dir } = fresh();
  const bdir = path.join(dir, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  for (let i = 1; i <= 35; i++) {
    fs.writeFileSync(path.join(bdir, `notas-2025-01-${String(i).padStart(2, '0')}.json`), '{"notes":[]}');
  }
  store.init(dir, [note('a')]);
  assert.strictEqual(fs.readdirSync(bdir).length, 30);
});

test('exportar e importar sem sobrescrever (ids repetidos viram cópia)', () => {
  const { store, dir } = fresh();
  store.init(dir, [note('a'), note('lixo', { status: 'trash', deletedAt: new Date().toISOString() })]);
  const out = path.join(dir, 'export.json');
  assert.strictEqual(store.exportTo(out), 1, 'lixeira não é exportada');
  let k = 0;
  assert.strictEqual(store.importFrom(out, () => 'novo-' + ++k), 1);
  assert.ok(store.find('a') && store.find('novo-1'));
  assert.strictEqual(store.find('novo-1').status, 'stored');
});
