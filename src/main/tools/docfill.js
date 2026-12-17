'use strict';
/**
 * Ferramenta Preenchedor de documentos: modelos .docx com {{campos}} viram um formulário inteligente
 * (máscaras, CEP, CNPJ, datas, valores por extenso) e geram os documentos preenchidos.
 * - tudo offline (docxtemplater/pizzip/mammoth no próprio app); só CEP/CNPJ consultam a internet
 * - biblioteca de modelos em userData/documentos/modelos; fichas, histórico e configurações em documentos.json
 * - cada geração parte do modelo original (a pré-visualização não "gasta" o modelo)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, BrowserWindow, screen, dialog, shell, net } = require('electron');
// Bibliotecas de Word carregadas só quando a ferramenta é usada: se algo faltar, só ela avisa (o app abre normal).
const lib = {
  get PizZip() {
    return require('pizzip');
  },
  get Docxtemplater() {
    return require('docxtemplater');
  },
  get InspectModule() {
    return require('docxtemplater/js/inspect-module.js');
  }
};
const jsonFile = require('../json-file');
const D = require('../../shared/docfill-logic');

const PRELOAD = path.join(__dirname, '..', 'preload.js');
const RENDERER = path.join(__dirname, '..', '..', 'renderer');
const DEFAULT_SETTINGS = { outDir: '', pattern: '{modelo}_preenchido', format: 'docx', openAfter: true, toShelf: false, theme: 'dark', accent: '#4facfe', upper: {}, types: {} };

let win = null;
let data = null;
let saveTimer = null;

const baseDir = () => path.join(app.getPath('userData'), 'documentos');
const modelsDir = () => path.join(baseDir(), 'modelos');
const dbFile = () => path.join(app.getPath('userData'), 'documentos.json');
const alive = (w) => w && !w.isDestroyed();

function load() {
  if (data) return data;
  data = jsonFile.read(dbFile(), null) || {};
  if (!Array.isArray(data.templates)) data.templates = [];
  if (!Array.isArray(data.fichas)) data.fichas = [];
  if (!Array.isArray(data.folders)) data.folders = [];
  for (const t of data.templates) t.folder = D.normFolder(t.folder);
  if (!data.history || typeof data.history !== 'object') data.history = {};
  data.settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  data.settings.upper = data.settings.upper || {};
  data.settings.types = data.settings.types || {};
  if (!data.last) data.last = { selected: [], values: {} };
  // modelos cujo arquivo sumiu saem da lista
  data.templates = data.templates.filter((t) => fs.existsSync(path.join(modelsDir(), t.file)));
  return data;
}

function save(now = false) {
  clearTimeout(saveTimer);
  const doit = () => {
    try {
      jsonFile.write(dbFile(), data);
    } catch (e) {
      console.error('Documentos: falha ao salvar', e);
    }
  };
  if (now) doit();
  else saveTimer = setTimeout(doit, 300);
}

function defaultOutDir() {
  return path.join(app.getPath('documents'), 'Canivete - Documentos');
}

function state() {
  const d = load();
  return {
    templates: d.templates.map((t) => ({ id: t.id, name: t.name, folder: t.folder || '', added: t.added, used: t.used || null })),
    folders: D.allFolders(d.folders, d.templates),
    fichas: d.fichas.map((f) => ({ id: f.id, name: f.name, group: f.group || '', count: Object.keys(f.values || {}).length, updated: f.updated })),
    history: d.history,
    settings: { ...d.settings, outDir: d.settings.outDir || defaultOutDir() },
    last: d.last
  };
}

/* ---------------- biblioteca de modelos ---------------- */

const templatePath = (t) => path.join(modelsDir(), t.file);
const byId = (id) => load().templates.find((t) => t.id === id);

function checkDocx(buf) {
  const zip = new lib.PizZip(buf);
  if (!zip.file('word/document.xml')) throw new Error('não é um documento do Word (.docx) válido');
  return zip;
}

/** Guarda um .docx na biblioteca. Devolve o modelo criado. */
function addTemplateBuffer(name, buf, folder = '') {
  checkDocx(buf);
  fs.mkdirSync(modelsDir(), { recursive: true });
  const id = crypto.randomUUID().slice(0, 12);
  const file = `${id}.docx`;
  fs.writeFileSync(path.join(modelsDir(), file), buf);
  const t = { id, name: String(name || 'Modelo').replace(/\.docx$/i, '').slice(0, 120), file, folder: D.normFolder(folder), added: new Date().toISOString() };
  load().templates.push(t);
  save();
  return t;
}

/**
 * Adiciona arquivos (caminhos do Explorer ou bytes soltos do navegador).
 * Devolve { added: [ids], errors: ["nome: motivo"] }.
 */
function addTemplates({ paths = [], blobs = [], folder = '' } = {}) {
  const added = [];
  const errors = [];
  for (const p of paths) {
    try {
      if (!/\.docx$/i.test(p)) throw new Error('só arquivos .docx');
      added.push(addTemplateBuffer(path.basename(p), fs.readFileSync(p), folder).id);
    } catch (e) {
      errors.push(`${path.basename(String(p))}: ${e.message}`);
    }
  }
  for (const b of blobs) {
    try {
      if (!/\.docx$/i.test(b.name || '')) throw new Error('só arquivos .docx');
      added.push(addTemplateBuffer(b.name, Buffer.from(b.bytes), folder).id);
    } catch (e) {
      errors.push(`${b.name}: ${e.message}`);
    }
  }
  return { added, errors, state: state() };
}

async function pickTemplates(folder = '') {
  const res = await dialog.showOpenDialog(alive(win) ? win : undefined, {
    title: 'Escolher modelos do Word',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Documento do Word', extensions: ['docx'] }]
  });
  if (res.canceled) return { added: [], errors: [], state: state() };
  return addTemplates({ paths: res.filePaths, folder });
}

function removeTemplate(id) {
  const d = load();
  const t = byId(id);
  if (t) {
    try {
      fs.unlinkSync(templatePath(t));
    } catch {
      /* já não existe */
    }
  }
  d.templates = d.templates.filter((x) => x.id !== id);
  d.last.selected = (d.last.selected || []).filter((x) => x !== id);
  save();
  return state();
}

function renameTemplate(id, name) {
  const t = byId(id);
  if (t && typeof name === 'string' && name.trim()) {
    t.name = name.trim().slice(0, 120);
    save();
  }
  return state();
}

/* ---------------- pastas ---------------- */

function createFolder(p) {
  const f = D.normFolder(p);
  if (!f) return { error: 'Nome de pasta vazio' };
  const d = load();
  if (!d.folders.includes(f)) d.folders.push(f);
  save();
  return { path: f, state: state() };
}

/** Renomeia a pasta (e tudo dentro dela). */
function renameFolder(p, newName) {
  const from = D.normFolder(p);
  const name = D.normFolder(newName).replace(/\//g, ' ');
  if (!from || !name) return state();
  const parent = D.folderParent(from);
  const to = parent ? `${parent}/${name}` : name;
  const d = load();
  d.folders = d.folders.map((f) => D.renameFolderPath(f, from, to));
  for (const t of d.templates) t.folder = D.renameFolderPath(t.folder, from, to);
  if (d.settings.collapsed) d.settings.collapsed = d.settings.collapsed.map((f) => D.renameFolderPath(f, from, to));
  save();
  return state();
}

/** Apaga a pasta: os modelos e subpastas dela sobem um nível (nenhum modelo é apagado). */
function deleteFolder(p) {
  const from = D.normFolder(p);
  if (!from) return state();
  const parent = D.folderParent(from);
  const d = load();
  const up = (f) => (f === from ? parent : D.inFolder(f, from) ? D.normFolder((parent ? parent + '/' : '') + f.slice(from.length + 1)) : f);
  d.folders = [...new Set(d.folders.filter((f) => f !== from).map(up).filter(Boolean))];
  for (const t of d.templates) t.folder = up(t.folder || '');
  save();
  return state();
}

function moveTemplate(id, folder) {
  const t = byId(id);
  if (t) {
    t.folder = D.normFolder(folder);
    if (t.folder && !load().folders.includes(t.folder)) load().folders.push(t.folder);
    save();
  }
  return state();
}

/** Mostra o arquivo do modelo no Explorer (para editar no Word). */
function revealTemplate(id) {
  const t = byId(id);
  if (t) shell.showItemInFolder(templatePath(t));
}

/* ---------------- ler campos ---------------- */

const OPTIONS = {
  paragraphLoop: true,
  linebreaks: true,
  delimiters: { start: '{{', end: '}}' },
  parser: (tag) => ({
    get: (scope) => {
      const k = String(tag).trim();
      return scope && Object.prototype.hasOwnProperty.call(scope, k) ? scope[k] : undefined;
    }
  }),
  nullGetter: () => '',
  errorLogging: false
};

/** Explica erros do docxtemplater em português ("tag não fechada" etc.). */
function friendlyError(e) {
  const list = (e && e.properties && e.properties.errors) || [e];
  const msgs = list.map((x) => {
    const p = (x && x.properties) || {};
    const id = p.id || '';
    const ctx = String(p.context || p.xtag || '').replace(/\s+/g, ' ').trim();
    const tag = ctx.length > 28 ? ctx.slice(0, 27) + '…' : ctx;
    const name = String(p.xtag || '').replace(/^[{#/^]+|[}]+$/g, '');
    if (id === 'unopened_tag') return `"}}" sem "{{" perto de "${tag}"`;
    if (id === 'unclosed_tag') return `campo "${tag}" não foi fechado com "}}"`;
    if (id === 'duplicate_open_tag' || id === 'duplicate_close_tag') return `chaves repetidas perto de "${tag}"`;
    if (id === 'unopened_loop' || id === 'unclosed_loop' || id === 'closing_tag_does_not_match_opening_tag') return `parte opcional "${name}" sem abrir ou fechar certo ({{#${name}}} ... {{/${name}}})`;
    return (x && x.message) || 'erro no modelo';
  });
  return [...new Set(msgs)].slice(0, 4).join('; ');
}

function simplify(list) {
  return (list || []).map((t) => {
    const loop = t.module === 'loop';
    return { value: t.value, loop, children: loop ? simplify(t.subparsed) : undefined };
  });
}

/** Tags de um modelo (inclusive cabeçalho, rodapé, notas), com partes opcionais. */
function inspect(t) {
  const zip = checkDocx(fs.readFileSync(templatePath(t)));
  const im = new lib.InspectModule();
  new lib.Docxtemplater(zip, { ...OPTIONS, modules: [im] });
  return simplify(im.getAllStructuredTags());
}

/** Campos do formulário para os modelos escolhidos (tipo pode ter sido trocado pela pessoa). */
function fieldsFor(ids, { remember = false } = {}) {
  const d = load();
  const lists = [];
  const templates = [];
  for (const id of ids || []) {
    const t = byId(id);
    if (!t) continue;
    try {
      const tags = inspect(t);
      lists.push(tags);
      templates.push({ id, name: t.name, count: tags.length });
    } catch (e) {
      templates.push({ id, name: t.name, error: friendlyError(e) });
    }
  }
  const fields = D.buildFields(lists);
  for (const f of fields) {
    const forced = d.settings.types[f.name];
    if (f.kind === 'value' && forced && D.TYPES.includes(forced)) f.type = forced;
  }
  if (remember) {
    d.last.selected = (ids || []).filter((id) => byId(id));
    save();
  }
  return { fields: D.orderFields(fields), templates };
}

/* ---------------- gerar ---------------- */

function render(t, fields, values) {
  const zip = checkDocx(fs.readFileSync(templatePath(t))); // sempre do original
  const doc = new lib.Docxtemplater(zip, OPTIONS);
  const dataObj = D.buildData(fields, values, load().settings.upper);
  doc.render(dataObj);
  return { buf: doc.getZip().generate({ type: 'nodebuffer', compression: 'DEFLATE' }), dataObj };
}

/** Nome livre na pasta: "Contrato.docx", "Contrato (2).docx"... (vale para .docx e .pdf juntos) */
function uniqueBase(dir, base, exts) {
  const taken = (b) => exts.some((e) => fs.existsSync(path.join(dir, `${b}.${e}`)));
  let b = base;
  let i = 2;
  while (taken(b)) b = `${base} (${i++})`;
  return b;
}

function remember(fields, values) {
  const d = load();
  for (const f of fields) {
    if (f.kind !== 'value') continue;
    const v = String(values[f.name] || '').trim();
    if (!v) continue;
    const list = (d.history[f.name] || []).filter((x) => x !== v);
    list.unshift(v);
    d.history[f.name] = list.slice(0, 8);
  }
  d.last.values = { ...values };
}

/**
 * Gera os modelos escolhidos para uma ou várias listas de valores (lote).
 * Depois abre a pasta e/ou manda para a Prateleira, conforme as configurações.
 * Devolve { files, errors, outDir, pdfEngine }.
 */
async function produce({ ids, valuesList, outDir, onProgress }) {
  const d = load();
  const { fields, templates } = fieldsFor(ids);
  fs.mkdirSync(outDir, { recursive: true });
  const format = ['docx', 'pdf', 'both'].includes(d.settings.format) ? d.settings.format : 'docx';
  const exts = format === 'docx' ? ['docx'] : format === 'pdf' ? ['pdf'] : ['docx', 'pdf'];
  const files = [];
  const errors = [];
  const pdfJobs = [];
  const tmpDir = format === 'pdf' ? fs.mkdtempSync(path.join(require('os').tmpdir(), 'canivete-docs-')) : null;
  const total = valuesList.length * templates.filter((t) => !t.error).length;
  let done = 0;
  for (const info of templates.filter((t) => t.error)) errors.push(`${info.name}: ${info.error}`);
  for (const item of valuesList) {
    const values = item.values || item;
    const where = item.row ? ` (linha ${item.row})` : '';
    for (const info of templates.filter((t) => !t.error)) {
      const t = byId(info.id);
      try {
        const { buf, dataObj } = render(t, fields, values);
        const base = uniqueBase(outDir, D.fileName(d.settings.pattern, t.name, dataObj), exts);
        const docx = path.join(tmpDir || outDir, `${base}.docx`);
        fs.writeFileSync(docx, buf);
        if (format !== 'pdf') files.push(docx);
        if (format !== 'docx') pdfJobs.push({ docx, pdf: path.join(outDir, `${base}.pdf`), name: info.name + where });
        t.used = new Date().toISOString();
      } catch (e) {
        errors.push(`${info.name}${where}: ${friendlyError(e)}`);
      }
      done++;
      if (onProgress && (done % 5 === 0 || done === total)) onProgress({ done, total, phase: 'docx' });
    }
  }
  let pdfEngine = null;
  if (pdfJobs.length) {
    if (onProgress) onProgress({ done: 0, total: pdfJobs.length, phase: 'pdf' });
    const conv = await require('../pdf-convert').convert(pdfJobs.map(({ docx, pdf }) => ({ docx, pdf })));
    pdfEngine = conv.engine;
    conv.results.forEach((r, i) => {
      if (r.ok) files.push(r.pdf);
      else errors.push(`${pdfJobs[i].name} (PDF): ${r.error}`);
    });
  }
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  save();
  if (files.length) {
    if (d.settings.toShelf) {
      try {
        require('./shelf').addDropped({ paths: files });
        require('./shelf').open({ quiet: true });
      } catch (e) {
        console.error('Documentos: Prateleira', e);
      }
    }
    if (d.settings.openAfter) {
      if (valuesList.length > 1) shell.openPath(outDir);
      else shell.showItemInFolder(files[0]);
    }
  }
  return { files, errors, outDir, pdfEngine };
}

async function generate({ ids, values = {} } = {}) {
  const d = load();
  const res = await produce({ ids, valuesList: [values], outDir: d.settings.outDir || defaultOutDir() });
  remember(fieldsFor(ids).fields, values);
  save();
  return res;
}

/* ---------------- lote ---------------- */

/** Lê a primeira aba (ou a escolhida) de um .xlsx/.xls/.ods/.csv: { file, sheets, sheet, headers, rows }. */
function readSheet(file, sheetName) {
  const ext = path.extname(file).toLowerCase();
  const buf = fs.readFileSync(file);
  if (ext === '.csv' || ext === '.txt') {
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      text = new TextDecoder('windows-1252').decode(buf); // CSV salvo pelo Excel em português
    }
    const rows = D.parseCSV(text).map((r) => r.map((c) => (c === '' ? null : c)));
    return shapeRows(file, ['CSV'], 'CSV', rows);
  }
  const XLSX = require('xlsx');
  const wb = XLSX.read(buf, { type: 'buffer', cellDates: false, cellNF: true });
  const sheet = sheetName && wb.SheetNames.includes(sheetName) ? sheetName : wb.SheetNames[0];
  const ws = wb.Sheets[sheet];
  const rows = [];
  if (ws && ws['!ref']) {
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 10000); r++) {
      const row = [];
      for (let c = range.s.c; c <= Math.min(range.e.c, range.s.c + 200); c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        let v = cell ? cell.v : null;
        // datas do Excel chegam como número; viram "dd/mm/aaaa" (o campo de data entende, o de texto mostra certo)
        if (cell && cell.t === 'n' && cell.z && XLSX.SSF.is_date(cell.z)) {
          const iso = D.excelDate(cell.v).split('-');
          v = `${iso[2]}/${iso[1]}/${iso[0]}`;
        }
        if (typeof v === 'string' && !v.trim()) v = null;
        row.push(v);
      }
      rows.push(row);
    }
  }
  return shapeRows(file, wb.SheetNames, sheet, rows);
}

function shapeRows(file, sheets, sheet, rows) {
  const filled = (r) => r.some((c) => c != null && String(c).trim() !== '');
  while (rows.length && !filled(rows[0])) rows.shift();
  while (rows.length && !filled(rows[rows.length - 1])) rows.pop();
  const headers = (rows.shift() || []).map((h, i) => (h == null || String(h).trim() === '' ? `Coluna ${i + 1}` : String(h).trim()));
  return { file, name: path.basename(file), sheets, sheet, headers, rows };
}

async function pickSheet() {
  const res = await dialog.showOpenDialog(alive(win) ? win : undefined, {
    title: 'Escolher a planilha do lote',
    properties: ['openFile'],
    filters: [{ name: 'Planilha', extensions: ['xlsx', 'xls', 'xlsm', 'ods', 'csv'] }]
  });
  if (res.canceled || !res.filePaths[0]) return null;
  return openSheet(res.filePaths[0]);
}

function openSheet(file, sheet) {
  try {
    return readSheet(file, sheet);
  } catch (e) {
    return { error: `Não deu para ler a planilha: ${e.message}` };
  }
}

/** Gera um conjunto de documentos por linha. rows: [{ row, values }] já convertidos na tela. */
async function generateBatch({ ids, rows = [], subfolder = true } = {}) {
  const d = load();
  let outDir = d.settings.outDir || defaultOutDir();
  if (subfolder) {
    const n = new Date();
    const p = (x) => String(x).padStart(2, '0');
    outDir = path.join(outDir, `Lote ${p(n.getDate())}-${p(n.getMonth() + 1)}-${n.getFullYear()} ${p(n.getHours())}h${p(n.getMinutes())}`);
  }
  const send = (pr) => alive(win) && win.webContents.send('docfill:progress', pr);
  const res = await produce({ ids, valuesList: rows, outDir, onProgress: send });
  return res;
}

/** Pré-visualização: HTML de cada documento já preenchido (não salva nada). */
async function preview({ ids, values = {} } = {}) {
  const mammoth = require('mammoth');
  const { fields, templates } = fieldsFor(ids);
  const out = [];
  for (const info of templates) {
    if (info.error) {
      out.push({ name: info.name, error: info.error });
      continue;
    }
    try {
      const { buf } = render(byId(info.id), fields, values);
      const r = await mammoth.convertToHtml({ buffer: buf });
      out.push({ name: info.name, html: r.value });
    } catch (e) {
      out.push({ name: info.name, error: friendlyError(e) });
    }
  }
  return out;
}

/* ---------------- CEP e CNPJ (internet) ---------------- */

async function getJson(url, ms = 9000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await net.fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json', 'User-Agent': 'CaniveteSuico' } });
    if (!r.ok) return { status: r.status };
    return { status: r.status, json: await r.json() };
  } finally {
    clearTimeout(t);
  }
}

async function lookupCep(cep) {
  const c = String(cep || '').replace(/\D/g, '');
  if (c.length !== 8) return { error: 'CEP precisa de 8 números' };
  try {
    const r = await getJson(`https://viacep.com.br/ws/${c}/json/`);
    const addr = D.fromViaCep(r.json);
    if (addr) return { address: addr };
    if (r.json && r.json.erro) return { error: 'CEP não encontrado' };
  } catch {
    /* tenta a reserva */
  }
  try {
    const r = await getJson(`https://brasilapi.com.br/api/cep/v1/${c}`);
    if (r.json && r.json.cep) {
      const j = r.json;
      return { address: { cep: D.formatInput('cep', j.cep), logradouro: j.street || '', bairro: j.neighborhood || '', cidade: j.city || '', uf: j.state || '', estado: D.estadoCompleto(j.state || '') } };
    }
    if (r.status === 404) return { error: 'CEP não encontrado' };
  } catch {
    /* sem internet */
  }
  return { error: 'Não deu para consultar o CEP agora (sem internet?)' };
}

async function lookupCnpj(cnpj) {
  const c = String(cnpj || '').replace(/\D/g, '');
  if (!D.validCNPJ(c)) return { error: 'CNPJ inválido (confira os dígitos)' };
  try {
    const r = await getJson(`https://brasilapi.com.br/api/cnpj/v1/${c}`, 12000);
    const co = D.fromBrasilApi(r.json);
    if (co) return { company: co };
    if (r.status === 404) return { error: 'CNPJ não encontrado na Receita' };
  } catch {
    /* tenta a reserva */
  }
  try {
    const r = await getJson(`https://www.receitaws.com.br/v1/cnpj/${c}`, 12000);
    const co = D.fromReceitaWs(r.json);
    if (co) return { company: co };
    if (r.json && r.json.status === 'ERROR') return { error: r.json.message || 'CNPJ não encontrado' };
  } catch {
    /* sem internet */
  }
  return { error: 'Serviço de CNPJ indisponível agora. Tente de novo em alguns minutos.' };
}

/* ---------------- fichas ---------------- */

/** Guarda os valores de um grupo (ou do formulário todo) para reaproveitar: { name, group, values: { base: valor } } */
function saveFicha({ name, group = '', values = {} } = {}) {
  const d = load();
  const clean = {};
  for (const [k, v] of Object.entries(values)) if (String(v || '').trim()) clean[k] = String(v);
  if (!Object.keys(clean).length) return { error: 'Nada preenchido para guardar' };
  const nm = String(name || '').trim().slice(0, 80) || 'Ficha';
  const old = d.fichas.find((f) => f.name.toLowerCase() === nm.toLowerCase() && (f.group || '') === group);
  if (old) {
    old.values = clean;
    old.updated = new Date().toISOString();
  } else d.fichas.push({ id: crypto.randomUUID().slice(0, 10), name: nm, group, values: clean, updated: new Date().toISOString() });
  d.fichas.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  save();
  return { state: state() };
}

function getFicha(id) {
  const f = load().fichas.find((x) => x.id === id);
  return f ? { ...f } : null;
}

function deleteFicha(id) {
  const d = load();
  d.fichas = d.fichas.filter((f) => f.id !== id);
  save();
  return state();
}

/* ---------------- configurações ---------------- */

function updateSettings(patch = {}) {
  const st = load().settings;
  if (typeof patch.pattern === 'string') st.pattern = patch.pattern.slice(0, 200);
  if (typeof patch.outDir === 'string' && path.isAbsolute(patch.outDir)) st.outDir = patch.outDir;
  if (typeof patch.openAfter === 'boolean') st.openAfter = patch.openAfter;
  if (['docx', 'pdf', 'both'].includes(patch.format)) st.format = patch.format;
  if (typeof patch.toShelf === 'boolean') st.toShelf = patch.toShelf;
  if (Array.isArray(patch.collapsed)) st.collapsed = patch.collapsed.map(D.normFolder).filter(Boolean).slice(0, 500);
  if (typeof patch.batchSubfolder === 'boolean') st.batchSubfolder = patch.batchSubfolder;
  if (patch.batchMap && typeof patch.batchMap === 'object') st.batchMap = { ...(st.batchMap || {}), ...patch.batchMap };
  if (['dark', 'light'].includes(patch.theme)) st.theme = patch.theme;
  if (typeof patch.accent === 'string' && /^#[0-9a-f]{6}$/i.test(patch.accent)) st.accent = patch.accent;
  if (patch.upper && typeof patch.upper === 'object') {
    for (const [k, v] of Object.entries(patch.upper)) {
      if (v === true) delete st.upper[k]; // padrão: ligado
      else st.upper[k] = false;
    }
  }
  if (patch.types && typeof patch.types === 'object') {
    for (const [k, v] of Object.entries(patch.types)) {
      if (!v || v === 'auto') delete st.types[k];
      else if (D.TYPES.includes(v)) st.types[k] = v;
    }
  }
  if (patch.lastValues && typeof patch.lastValues === 'object') load().last.values = patch.lastValues;
  save();
  return state();
}

async function chooseOutDir() {
  const st = load().settings;
  const res = await dialog.showOpenDialog(alive(win) ? win : undefined, {
    title: 'Pasta onde salvar os documentos preenchidos',
    defaultPath: st.outDir || defaultOutDir(),
    properties: ['openDirectory', 'createDirectory']
  });
  if (!res.canceled && res.filePaths[0]) {
    st.outDir = res.filePaths[0];
    save();
  }
  return state();
}

function openOutDir() {
  const dir = load().settings.outDir || defaultOutDir();
  fs.mkdirSync(dir, { recursive: true });
  shell.openPath(dir);
}

/* ---------------- janela ---------------- */

function open() {
  load();
  if (alive(win)) {
    win.show();
    win.focus();
    return;
  }
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const W = Math.min(1100, d.width - 40);
  const H = Math.min(780, d.height - 40);
  win = new BrowserWindow({
    x: Math.round(d.x + (d.width - W) / 2),
    y: Math.round(d.y + (d.height - H) / 2),
    width: W,
    height: H,
    minWidth: 640,
    minHeight: 460,
    frame: false,
    alwaysOnTop: true,
    backgroundColor: '#1d1f24',
    title: 'Preenchedor de documentos',
    show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true }
  });
  win.setAlwaysOnTop(true, 'floating');
  win.loadFile(path.join(RENDERER, 'docfill', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    win = null;
    save(true);
  });
}

function close() {
  if (alive(win)) win.close();
}

const isOpen = () => alive(win) && win.isVisible();

function setPinned(on) {
  if (alive(win)) win.setAlwaysOnTop(!!on, 'floating');
  return !!on;
}

function reassertTop() {
  /* janela de trabalho: fica por cima só enquanto o alfinete estiver ligado (o próprio Electron mantém) */
}

function flush() {
  if (data) save(true);
}

/**
 * "Pegar da tela": a janela sai da frente, a pessoa marca uma área, o texto é lido (OCR) e a janela volta.
 * Devolve { text, lines } ou null (cancelou).
 */
async function pickScreen(hint) {
  const wasVisible = alive(win) && win.isVisible();
  if (wasVisible) win.hide();
  try {
    await new Promise((r) => setTimeout(r, 150));
    return await require('../screen-pick').pickText(hint);
  } catch (e) {
    return { error: 'Não deu para ler a tela: ' + e.message };
  } finally {
    if (wasVisible && alive(win)) {
      win.show();
      win.focus();
    }
  }
}

/** Qual conversor de PDF existe neste computador (para mostrar nas configurações). */
async function pdfEngine() {
  const pc = require('../pdf-convert');
  const e = await pc.detect();
  return { engine: e, label: pc.LABEL[e] };
}

module.exports = {
  pickScreen,
  createFolder, renameFolder, deleteFolder, moveTemplate, pickSheet, openSheet, generateBatch,
  pdfEngine,
  open, close, isOpen, state, addTemplates, pickTemplates, removeTemplate, renameTemplate, revealTemplate, fieldsFor, generate, preview,
  lookupCep, lookupCnpj, saveFicha, getFicha, deleteFicha, updateSettings, chooseOutDir, openOutDir, setPinned, reassertTop, flush,
  _render: render
};
