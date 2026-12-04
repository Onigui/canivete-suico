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
