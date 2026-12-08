'use strict';
const api = window.canivete;
const $ = (x) => document.getElementById(x);

let state = { notes: [], backups: [], trashDays: 30 };
let tab = 'screen';
let query = '';

const HINTS = {
  screen: 'Notas que estão na tela agora. Clique numa nota para trazê-la para a frente.',
  stored: 'Notas guardadas com o ✕. Elas não voltam sozinhas: clique em "Mostrar" quando quiser.',
  trash: 'Notas excluídas ficam aqui por 30 dias e depois somem sozinhas. Dá para restaurar.'
};

function inkFor(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 140 ? '#2a2a2a' : '#f4f4f4';
}

function fmt(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const today = new Date();
  const same = d.toDateString() === today.toDateString();
  return same
    ? 'hoje ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function daysLeft(iso) {
  const left = state.trashDays - Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
  return Math.max(0, left);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text; // sempre texto puro: o conteúdo das notas nunca vira HTML
  return e;
}

/** Botão que pede um segundo clique para confirmar (para ações sem volta). */
function confirmButton(label, confirmLabel, cls, action) {
  const b = el('button', cls, label);
  let t = null;
  b.onclick = (e) => {
    e.stopPropagation();
    if (!b.classList.contains('confirm')) {
      b.classList.add('confirm');
      b.textContent = confirmLabel;
      t = setTimeout(() => {
        b.classList.remove('confirm');
        b.textContent = label;
      }, 3000);
      return;
    }
    clearTimeout(t);
    action();
  };
  return b;
}

function card(n) {
  const c = el('div', 'card' + (n.status === 'trash' ? ' trash' : ''));
  c.style.background = n.color;
  c.style.setProperty('--ink', inkFor(n.color));

  const body = el('div', 'body' + (n.text.trim() ? '' : ' empty'), n.text.trim() || '(nota vazia)');
  body.style.fontFamily = `'${n.font}', 'Segoe UI', sans-serif`;
  if (n.status !== 'trash') body.onclick = () => api.invoke('postit:show', n.id);
  c.appendChild(body);

  const meta = el('div', 'meta');
  if (n.pinLabel) meta.appendChild(el('span', 'tag', '📌 ' + n.pinLabel));
  if (n.schedule) {
    meta.appendChild(el('span', 'tag', n.nextAt ? '⏰ ' + fmt(n.nextAt) : '⏰ ' + n.schedule.time));
  }
  if (n.status === 'trash') meta.appendChild(el('span', 'tag', `🗑 some em ${daysLeft(n.deletedAt)} dias`));
  if (meta.children.length) c.appendChild(meta);
  c.appendChild(el('div', 'date', (n.status === 'trash' ? 'excluída ' + fmt(n.deletedAt) : 'editada ' + fmt(n.updatedAt))));

  const acts = el('div', 'acts');
  const btn = (label, fn, cls) => {
    const b = el('button', cls, label);
    b.onclick = (e) => {
      e.stopPropagation();
      fn();
    };
    acts.appendChild(b);
  };
  if (n.status === 'screen') {
    btn('Guardar', () => api.invoke('postit:hide', n.id));
    btn('Configurar', () => api.invoke('postit:open-settings', n.id));
    btn('Excluir', () => trash(n.id), 'del');
  } else if (n.status === 'stored') {
    btn('Mostrar', () => api.invoke('postit:show', n.id));
    btn('Configurar', () => api.invoke('postit:open-settings', n.id));
    btn('Excluir', () => trash(n.id), 'del');
  } else {
    btn('Restaurar', () => api.invoke('postit:restore', n.id));
    acts.appendChild(confirmButton('Apagar de vez', 'Confirmar', 'del', () => api.invoke('postit:destroy-forever', n.id)));
  }
  c.appendChild(acts);
  return c;
}

function render() {
  const by = { screen: [], stored: [], trash: [] };
  for (const n of state.notes) (by[n.status] || by.stored).push(n);
  for (const k of Object.keys(by)) $('c-' + k).textContent = by[k].length;
  for (const b of document.querySelectorAll('#tabs button[data-tab]')) b.classList.toggle('on', b.dataset.tab === tab);
  $('emptyTrash').hidden = tab !== 'trash' || !by.trash.length;
  $('tabHint').textContent = HINTS[tab];

  const q = query.trim().toLowerCase();
  const list = by[tab].filter((n) => !q || n.text.toLowerCase().includes(q) || (n.pinLabel || '').toLowerCase().includes(q));
  const grid = $('grid');
  grid.replaceChildren(...list.map(card));
  const empty = $('empty');
  empty.hidden = list.length > 0;
  if (!list.length) {
    empty.textContent = q
      ? `Nenhuma nota com "${query.trim()}".`
      : { screen: 'Nenhuma nota na tela. Clique em "+ Nova nota".', stored: 'Nenhuma nota guardada.', trash: 'A lixeira está vazia.' }[tab];
  }

  const last = state.backups.find((b) => b.valid);
  $('safety').textContent = last
    ? `🔒 Salvas automaticamente • último backup: ${last.date.split('-').reverse().join('/')}`
    : '🔒 Salvas automaticamente';
}

/* ---------- avisos com "Desfazer" ---------- */
let toastTimer = null;
function toast(text, actionLabel, action) {
  $('toastText').textContent = text;
  const a = $('toastAction');
  a.hidden = !actionLabel;
  a.textContent = actionLabel || '';
  a.onclick = () => {
    $('toast').hidden = true;
    if (action) action();
  };
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 7000);
}

async function trash(id) {
  await api.invoke('postit:delete', id);
  toast('Nota movida para a Lixeira.', 'Desfazer', () => api.invoke('postit:restore', id));
}

/* ---------- backups ---------- */
function renderBackups() {
  const ul = $('backupList');
  ul.replaceChildren();
  if (!state.backups.length) {
    ul.appendChild(el('li', 'muted', 'Ainda não há backups (o primeiro é criado hoje).'));
    return;
  }
  for (const b of state.backups) {
    const li = el('li');
    const label = b.date.split('-').reverse().join('/') + (b.name.includes('antes-de-restaurar') ? ' (antes de restaurar)' : '');
    li.appendChild(el('span', '', `${label} — ${b.valid ? b.count + ' notas' : 'danificado'}`));
    if (b.valid) {
      li.appendChild(
        confirmButton('Restaurar', 'Clique para confirmar', '', async () => {
          const r = await api.invoke('postit:restore-backup', b.name);
          $('backups').hidden = true;
          toast(r.ok ? `Backup de ${label} restaurado (${r.count} notas).` : 'Não foi possível restaurar: ' + r.error);
        })
      );
    }
    ul.appendChild(li);
  }
}

/* ---------- eventos ---------- */
for (const b of document.querySelectorAll('#tabs button[data-tab]')) {
  b.onclick = () => {
    tab = b.dataset.tab;
    render();
  };
}
$('search').oninput = () => {
  query = $('search').value;
  render();
};
$('new').onclick = async () => {
  await api.invoke('postit:new');
  tab = 'screen';
  render();
};
const emptyBtn = confirmButton('Esvaziar lixeira', 'Apagar todas de vez?', 'danger-link', async () => {
  const k = await api.invoke('postit:empty-trash');
  toast(`${k} nota(s) apagada(s) de vez.`);
});
emptyBtn.id = 'emptyTrash';
emptyBtn.hidden = true;
$('emptyTrash').replaceWith(emptyBtn);

$('backupsBtn').onclick = () => {
  renderBackups();
  $('backups').hidden = false;
};
$('closeBackups').onclick = () => ($('backups').hidden = true);
$('exportBtn').onclick = async () => {
  const r = await api.invoke('postit:export');
  if (r.ok) toast(`${r.count} nota(s) exportada(s).`);
};
$('importBtn').onclick = async () => {
  const r = await api.invoke('postit:import');
  if (r.ok) {
    tab = 'stored';
    toast(`${r.count} nota(s) importada(s) para "Guardadas".`);
  } else if (r.error) toast(r.error);
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') $('backups').hidden = true;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    $('search').focus();
  }
});

api.on('postit:central-refresh', (s) => {
  state = s;
  render();
});
api.invoke('postit:central-get').then((s) => {
  state = s;
  render();
});
