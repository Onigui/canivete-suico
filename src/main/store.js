'use strict';
/** Armazenamento simples em JSON na pasta de dados do usuário (%APPDATA%/Canivete Suíço). */
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULTS = {
  launcher: { x: null, y: null },
  autoStart: true,
  lastVersion: null,
  skippedVersion: null,
  ruler: {
    lengthMm: 150,
    orientation: 'horizontal',
    unit: 'cm',
    opacity: 0.92,
    color: '#f7d354',
    x: null,
    y: null
  },
  // fator de calibração por monitor (chave = id do monitor + resolução)
  calibration: {},
  // notas do Post-it
  postits: [],
  postitDefaults: { color: '#fff59d', width: 240, height: 220, fontSize: 16, font: 'Segoe Print', opacity: 1 },
  // dicas de primeiro uso já vistas
  tipsSeen: {}
};

let file;
let data;

function merge(base, extra) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [k, v] of Object.entries(extra || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object'
      ? merge(base[k], v)
      : v;
  }
  return out;
}

function load() {
  file = path.join(app.getPath('userData'), 'config.json');
  try {
    data = merge(DEFAULTS, JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    data = merge(DEFAULTS, {});
  }
  return data;
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 300);
}
function flush() {
  clearTimeout(saveTimer);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
  } catch (e) {
    console.error('Falha ao salvar config:', e);
  }
}

function get() {
  return data || load();
}

function update(patch) {
  data = merge(get(), patch);
  save();
  return data;
}

module.exports = { load, get, update, save, flush };
