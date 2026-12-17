'use strict';
// Teste da edição da Microsoft Store: cópia de segurança/restauração, menu e atualizações no modo Store,
// convite da versão antiga para a Store e importação na primeira abertura da versão da Store.
process.env.CANIVETE_TEST = '1';
const { app, dialog, shell } = require('electron');
const fs = require('fs');
const path = require('path');
let errors = 0;
const assert = (c, m) => { console.log((c ? '✔ ' : '✘ ') + m); if (!c) errors++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('FALHOU (tempo esgotado)'); app.exit(1); }, 60000);
// diálogos e links sem abrir nada de verdade
const shown = [];
let answer = 1;
dialog.showMessageBox = async (...a) => { const o = a.find((x) => x && x.message); shown.push(o); return { response: answer }; };
const opened = [];
shell.openExternal = async (u) => { opened.push(u); };
shell.showItemInFolder = () => {};
require('../src/main/main.js');
const backup = require('../src/main/backup');
const edition = require('../src/main/edition');
const store = require('../src/main/store');

app.whenReady().then(async () => {
  await wait(2500);
  const ud = app.getPath('userData');
  // dados de mentira + lixo do Chromium que não deve ir para a cópia
  fs.writeFileSync(path.join(ud, 'calculos.json'), JSON.stringify({ sheets: [{ name: 'Mercado', text: '2 * 3' }] }));
  fs.mkdirSync(path.join(ud, 'guias', 'g1'), { recursive: true });
  fs.writeFileSync(path.join(ud, 'guias', 'g1', 'guide.json'), '{"title":"Guia"}');
  fs.mkdirSync(path.join(ud, 'Cache'), { recursive: true });
  fs.writeFileSync(path.join(ud, 'Cache', 'lixo.bin'), 'x');

  const r = backup.create();
  const PizZip = require('pizzip');
  const zip = new PizZip(fs.readFileSync(r.file));
  const names = Object.keys(zip.files);
  assert(fs.existsSync(r.file) && r.file.includes('Canivete Suíço - cópias de segurança'), 'cópia de segurança criada na pasta Documentos');
  assert(names.includes('calculos.json') && names.includes('guias/g1/guide.json') && names.includes('canivete-backup.json'), 'cópia leva notas/calculadora/guias');
  assert(!names.some((n) => n.startsWith('Cache/')), 'cache do navegador fica de fora');
  assert(backup.inspect(r.file).version === app.getVersion() && backup.latest() === r.file, 'resumo e "mais recente" da cópia');

  fs.writeFileSync(path.join(ud, 'calculos.json'), '{"sheets":[]}');
  backup.restore(r.file);
  assert(JSON.parse(fs.readFileSync(path.join(ud, 'calculos.json'), 'utf8')).sheets[0].name === 'Mercado', 'restaurar devolve os dados');
  assert(fs.readdirSync(backup.backupDir()).some((f) => f.startsWith('antes-de-restaurar-')), 'antes de restaurar guarda o que existia');
  let bad = null;
  try { backup.restore(path.join(__dirname, '..', 'test', 'fixtures', 'recibo.docx')); } catch (e) { bad = e.message; }
  assert(/não é uma cópia/.test(bad || ''), 'arquivo que não é cópia do Canivete é recusado');

  // versão antiga (GitHub)
  let labels = global.__canivete.buildMenu().items.map((i) => i.label);
  assert(labels.includes('Verificar atualizações') && labels.includes('Iniciar com o Windows') && labels.includes('Cópia de segurança'), 'menu da versão GitHub: atualizar, iniciar com o Windows, cópia');
  // convite para a Store (quando ligado no package.json)
  edition.migrateToStore = () => true;
  store.update({ storeNagDay: null });
  const before = fs.readdirSync(backup.backupDir()).length;
  answer = 0;
  await global.__canivete.editionStartup();
  assert(shown.some((o) => /agora é instalado e atualizado pela Microsoft Store/.test(o.message)), 'versão antiga avisa que o Canivete está na Store');
  assert(fs.readdirSync(backup.backupDir()).length === before + 1, 'e já faz a cópia de segurança antes');
  assert(opened.some((u) => u.startsWith('https://apps.microsoft.com/')), '"Abrir a Microsoft Store" abre a página da loja');
  shown.length = 0;
  await global.__canivete.editionStartup();
  assert(!shown.length, 'avisa no máximo uma vez por dia');
  edition.migrateToStore = () => false;

  // edição Store
  process.argv.push('--store-edition');
  assert(edition.isStore(), 'modo Store ligado');
  labels = global.__canivete.buildMenu().items.map((i) => i.label);
  assert(labels.includes('Atualizações (Microsoft Store)') && labels.includes('Iniciar com o Windows…') && !labels.includes('Verificar atualizações'), 'menu da Store: atualizações pela loja, iniciar pelo Windows');
  opened.length = 0;
  require('../src/main/updater').check(true);
  assert(opened[0] && opened[0].startsWith('ms-windows-store://'), '"Atualizações" abre a Microsoft Store');
  // primeira abertura da versão da Store sem dados: oferece trazer a cópia (resposta "começar do zero")
  store.update({ lastVersion: null, storeImportAsked: false });
  answer = 1;
  shown.length = 0;
  await global.__canivete.editionStartup();
  assert(shown.some((o) => /Trazer suas notas, modelos e configurações/.test(o.message)), 'versão da Store oferece trazer os dados da versão anterior');
  shown.length = 0;
  await global.__canivete.editionStartup();
  assert(!shown.length, 'pergunta só uma vez');

  console.log(errors ? `FALHOU (${errors})` : 'TUDO OK');
  app.exit(errors ? 1 : 0);
});
