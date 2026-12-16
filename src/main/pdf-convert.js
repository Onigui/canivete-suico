'use strict';
/**
 * .docx → PDF, do jeito mais fiel disponível no computador:
 *  1) Microsoft Word (idêntico ao que o Word imprime) — native/word-pdf.ps1
 *  2) LibreOffice (muito parecido)
 *  3) aproximado: texto e estrutura pelo mammoth, impresso pelo Chromium (sem Word nem LibreOffice)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');

const WORD_SCRIPT = path.join(__dirname, 'native', 'word-pdf.ps1');
const LABEL = { word: 'Microsoft Word', libreoffice: 'LibreOffice', html: 'aproximado (sem Word nem LibreOffice)' };
let cached = null; // { engine, at }

function run(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') })
    );
  });
}

function sofficePath() {
  const cands =
    process.platform === 'win32'
      ? [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], 'C:\\Program Files', 'C:\\Program Files (x86)']
          .filter(Boolean)
          .map((p) => path.join(p, 'LibreOffice', 'program', 'soffice.exe'))
      : ['/usr/bin/soffice', '/usr/bin/libreoffice', '/usr/local/bin/soffice', '/opt/libreoffice/program/soffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice'];
  return cands.find((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });
}

/** Qual conversor existe neste computador (guardado por 5 minutos). */
async function detect() {
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.engine;
  let engine = 'html';
  if (process.platform === 'win32') {
    const r = await run('reg', ['query', 'HKCR\\Word.Application\\CurVer'], 8000);
    if (r.code === 0 && /Word\.Application/i.test(r.stdout)) engine = 'word';
  }
  if (engine === 'html' && sofficePath()) engine = 'libreoffice';
  cached = { engine, at: Date.now() };
  return engine;
}

async function viaWord(pairs) {
  const list = path.join(os.tmpdir(), `canivete-pdf-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(list, JSON.stringify(pairs.map((p) => ({ docx: p.docx, pdf: p.pdf }))), 'utf8');
  try {
    const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', WORD_SCRIPT, '-List', list], 60000 + pairs.length * 30000);
    if (/^NOWORD/m.test(r.stdout)) return null;
    const errs = {};
    for (const line of r.stdout.split(/\r?\n/)) {
      const m = line.match(/^ERR (.*?)\|(.*)$/);
      if (m) errs[m[1]] = m[2];
    }
    return pairs.map((p) => ({ ...p, ok: fs.existsSync(p.pdf), error: fs.existsSync(p.pdf) ? null : errs[p.docx] || r.stderr.trim().split('\n')[0] || 'o Word não gerou o PDF' }));
  } finally {
    fs.rmSync(list, { force: true });
  }
}

async function viaLibreOffice(pairs) {
  const soffice = sofficePath();
  if (!soffice) return null;
  const out = [];
  for (const p of pairs) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canivete-lo-'));
    try {
      const r = await run(soffice, ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', dir, p.docx], 120000);
      const made = path.join(dir, path.basename(p.docx).replace(/\.docx$/i, '.pdf'));
      if (fs.existsSync(made)) {
        fs.copyFileSync(made, p.pdf);
        out.push({ ...p, ok: true });
      } else out.push({ ...p, ok: false, error: r.stderr.trim().split('\n')[0] || 'o LibreOffice não gerou o PDF' });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  return out;
}

async function viaHtml(pairs) {
  const { BrowserWindow } = require('electron');
  const mammoth = require('mammoth');
  const out = [];
  for (const p of pairs) {
    const tmp = path.join(os.tmpdir(), `canivete-pdf-${process.pid}-${Date.now()}.html`);
    let w = null;
    try {
      const html = (await mammoth.convertToHtml({ buffer: fs.readFileSync(p.docx) })).value;
      fs.writeFileSync(
        tmp,
        `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
        body{font:11pt/1.45 Calibri,Carlito,'Segoe UI',Arial,sans-serif;color:#000;margin:0}
        p{margin:0 0 8pt}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:3pt 5pt;vertical-align:top}
        img{max-width:100%}h1,h2,h3{margin:10pt 0 6pt}</style></head><body>${html}</body></html>`,
        'utf8'
      );
      w = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
      await w.loadFile(tmp);
      const pdf = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.98, bottom: 0.98, left: 1.18, right: 0.79 } });
      fs.writeFileSync(p.pdf, pdf);
      out.push({ ...p, ok: true });
    } catch (e) {
      out.push({ ...p, ok: false, error: e.message });
    } finally {
      if (w && !w.isDestroyed()) w.destroy();
      fs.rmSync(tmp, { force: true });
    }
  }
  return out;
}

/**
 * Converte cada { docx, pdf }. Tenta o melhor conversor e cai para o próximo se ele não existir ou falhar.
 * Devolve { engine, label, results: [{ docx, pdf, ok, error }] }.
 */
async function convert(pairs, { prefer } = {}) {
  if (!pairs.length) return { engine: null, label: '', results: [] };
  const order = ['word', 'libreoffice', 'html'];
  const first = prefer || (await detect());
  let pending = pairs;
  const done = [];
  for (const engine of order.slice(order.indexOf(first))) {
    let res = null;
    try {
      if (engine === 'word') res = await viaWord(pending);
      else if (engine === 'libreoffice') res = await viaLibreOffice(pending);
      else res = await viaHtml(pending);
    } catch (e) {
      res = pending.map((p) => ({ ...p, ok: false, error: e.message }));
    }
    if (!res) continue; // conversor não existe aqui
    res = res.map((r) => ({ ...r, engine }));
    done.push(...res.filter((r) => r.ok));
    const failed = res.filter((r) => !r.ok);
    if (!failed.length) break;
    if (engine === 'html') {
      done.push(...failed);
      break;
    }
    pending = failed.map(({ docx, pdf }) => ({ docx, pdf })); // tenta esses no próximo conversor
  }
  const byDocx = new Map(done.map((r) => [r.docx, r]));
  const results = pairs.map((p) => byDocx.get(p.docx) || { ...p, ok: false, error: 'não convertido' });
  const engines = [...new Set(results.filter((r) => r.ok).map((r) => r.engine))];
  // o "pior" conversor usado manda no aviso (se algum saiu aproximado, a pessoa precisa saber)
  const engine = engines.includes('html') ? 'html' : engines.includes('libreoffice') ? 'libreoffice' : engines[0] || null;
  return { engine, label: LABEL[engine] || '', results };
}

module.exports = { detect, convert, LABEL, _sofficePath: sofficePath };
