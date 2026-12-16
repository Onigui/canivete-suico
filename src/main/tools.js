'use strict';
/**
 * Registro de ferramentas do canivete.
 * Cada ferramenta vira um "raio" do sol. Para adicionar uma nova:
 *   1. crie o módulo em src/main/tools/<id>.js exportando { open(), close(), isOpen() }
 *   2. adicione uma entrada aqui com id, nome, ícone (SVG) e o módulo
 *   3. registre a mudança no CHANGELOG.md e publique uma versão (npm run release:minor)
 */
const ruler = require('./tools/ruler');
const postit = require('./tools/postit');
const sentinel = require('./tools/sentinel');
const translator = require('./tools/translator');
const calculator = require('./tools/calculator');
const shelf = require('./tools/shelf');
const steps = require('./tools/steps');
const docfill = require('./tools/docfill');

const tools = [
  {
    id: 'ruler',
    name: 'Régua',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <rect x="2" y="7" width="20" height="10" rx="1.5"/>
      <path d="M6 7v4M10 7v3M14 7v4M18 7v3"/></svg>`,
    module: ruler
  },
  {
    id: 'postit',
    name: 'Post-it',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M4 4h16v11l-5 5H4z"/><path d="M15 20v-5h5"/><path d="M8 9h8M8 12.5h5"/></svg>`,
    module: postit
  },
  {
    id: 'sentinel',
    name: 'Sentinela',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3 7V4h3M21 7V4h-3M3 17v3h3M21 17v3h-3"/><path d="M6 12s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4z"/><circle cx="12" cy="12" r="1.6"/></svg>`,
    module: sentinel
  },
  {
    id: 'translator',
    name: 'Tradutor',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3 5h9M7.5 3v2M5 5c.6 3 2.8 5.6 5.5 7M10 5c-.7 3.4-3 6.4-6 8"/><path d="M12 21l4.5-10L21 21M13.6 17.5h5.8"/></svg>`,
    module: translator
  },
  {
    id: 'calculator',
    name: 'Calculadora',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M5 3h11l3 3v15H5z"/><path d="M8 8h6M8 12h3M8 16h3M14 12h2M14 16h2"/></svg>`,
    module: calculator
  },
  {
    id: 'shelf',
    name: 'Prateleira',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3 9h18M3 19h18"/><path d="M5 9V5h5v4M13 9V3h5v6M6 19v-6h4v6M14 19v-7l4-1 1 8"/></svg>`,
    module: shelf
  },
  {
    id: 'steps',
    name: 'Gravador de passo a passo',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5" fill="currentColor"/></svg>`,
    module: steps
  },
  {
    id: 'docfill',
    name: 'Preenchedor de documentos',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="M9 12h6M9 16h4"/></svg>`,
    module: docfill
  }
];

function list() {
  return tools.map(({ id, name, icon }) => ({ id, name, icon, open: !!tools.find((t) => t.id === id).module.isOpen() }));
}

function open(id) {
  const t = tools.find((x) => x.id === id);
  if (t) t.module.open();
}

module.exports = { list, open, all: tools };
