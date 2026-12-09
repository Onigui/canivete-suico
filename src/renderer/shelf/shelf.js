'use strict';
// Prateleira: solte coisas aqui, navegue até o destino e arraste de volta para fora.
const api = window.canivete;
const $ = (x) => document.getElementById(x);
const list = $('list');

let st = { items: [], settings: {} };
let selected = new Set();
let anchor = null; // para Shift+clique
let draggingOut = false; // arraste que começou aqui dentro (não é para guardar de novo)
let toastTimer = null;

const ICONS = {
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h6l2 2h10v11H3z"/></svg>',
  text: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 6h14M5 10h14M5 14h10M5 18h7"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>'
};
const ACT = {
  open: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v6H4V6h6"/></svg>',
  reveal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h6l2 2h10v11H3z"/><circle cx="12" cy="13.5" r="2.3"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/></svg>',
  del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};

function toast(msg) {
  clearTimeout(toastTimer);
  $('toast').textContent = msg;
  toastTimer = setTimeout(() => ($('toast').textContent = ''), 1800);
}

/* ---------- desenhar ---------- */

function subLine(it) {
  if (it.missing) return 'não está mais nesse lugar';
  if (it.kind === 'folder') return 'pasta';
  if (it.kind === 'file') return [ShelfLogic.formatSize(it.size), it.owned ? 'guardado pela prateleira' : ''].filter(Boolean).join(' · ');
  if (it.kind === 'link') return 'link';
  const lines = it.text.split('\n').length;
  return lines > 1 ? `texto · ${lines} linhas` : `texto · ${it.text.length} caracteres`;
}

function render(flash) {
  document.body.className = st.settings.theme === 'light' ? 'light' : 'dark';
  const ids = new Set(st.items.map((i) => i.id));
  selected = new Set([...selected].filter((id) => ids.has(id)));
  list.innerHTML = '';
  for (const it of st.items) {
    const row = document.createElement('div');
    row.className = 'item' + (selected.has(it.id) ? ' sel' : '') + (it.missing ? ' missing' : '') + (flash && flash.includes(it.id) ? ' flash' : '');
    row.dataset.id = it.id;
    row.draggable = !it.missing;
    row.title = it.text != null ? it.text.slice(0, 400) : it.path;

    const th = document.createElement('div');
    th.className = 'thumb';
    th.innerHTML = ICONS[it.kind] || ICONS.file; // ícones fixos do app
    if (it.path && !it.missing) {
      api.invoke('shelf:icon', it.id).then((url) => {
        if (!url) return;
        const img = document.createElement('img');
        img.src = url;
        th.replaceChildren(img);
      });
    }
    const info = document.createElement('div');
    info.className = 'info';
    const nm = document.createElement('div');
    nm.className = 'name';
    nm.textContent = it.name;
    const sub = document.createElement('div');
    sub.className = 'sub';
    sub.textContent = subLine(it);
    info.append(nm, sub);

    const acts = document.createElement('div');
    acts.className = 'acts';
    const add = (key, title, fn, cls) => {
      const b = document.createElement('button');
      b.innerHTML = ACT[key];
      b.title = title;
      if (cls) b.className = cls;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        fn();
      });
      b.addEventListener('dblclick', (e) => e.stopPropagation());
      acts.appendChild(b);
    };
    if (!it.missing && (it.path || it.kind === 'link')) add('open', 'Abrir', () => api.invoke('shelf:open-item', it.id));
    if (!it.missing && it.path) add('reveal', 'Mostrar na pasta', () => api.invoke('shelf:reveal', it.id));
    add('copy', it.path ? 'Copiar (imagem ou caminho)' : 'Copiar', async () => {
      await api.invoke('shelf:copy', it.id);
      toast('Copiado');
    });
    add('del', 'Tirar da prateleira (o original não é apagado)', () => removeIds([it.id]), 'del');

    row.append(th, info, acts);
    list.appendChild(row);
  }
  const n = st.items.length;
  $('empty').hidden = n > 0;
  $('clear').hidden = n === 0;
  $('all').hidden = st.items.filter((i) => i.path && !i.missing).length < 2;
  $('sum').textContent = ShelfLogic.summary(st.items);
  $('clearMissing').hidden = !st.items.some((i) => i.missing);
  renderSettings();
}

function renderSettings() {
  const s = st.settings;
  const on = (id, v) => {
    for (const b of $(id).children) b.classList.toggle('on', b.dataset.v === v);
  };
  on('afterDrag', s.afterDrag);
  on('iconDrop', s.iconDrop === false ? 'off' : 'on');
  on('place', s.place);
  on('theme', s.theme);
  $('opacity').value = s.opacity || 1;
}

/* ---------- escolher ---------- */

function idsInOrder() {
  return st.items.map((i) => i.id);
}

list.addEventListener('click', (e) => {
  const row = e.target.closest('.item');
  if (!row) {
    selected.clear();
    render();
    return;
  }
  const id = row.dataset.id;
  if (e.shiftKey && anchor) {
    const ids = idsInOrder();
    const [a, b] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y);
    selected = new Set(ids.slice(a, b + 1));
  } else if (e.ctrlKey || e.metaKey) {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    anchor = id;
  } else {
    selected = new Set([id]);
    anchor = id;
  }
  render();
});

list.addEventListener('dblclick', (e) => {
  const row = e.target.closest('.item');
  if (row) api.invoke('shelf:open-item', row.dataset.id);
});

async function removeIds(ids) {
  st = await api.invoke('shelf:remove', ids);
  ids.forEach((id) => selected.delete(id));
  render();
}

document.addEventListener('keydown', async (e) => {
  if (e.target.closest && e.target.closest('#panel') && e.key !== 'Escape') return;
  if (e.key === 'Escape') {
    if (!$('panel').hidden) $('panel').hidden = true;
    else if (selected.size) {
      selected.clear();
      render();
    }
  } else if (e.key === 'Delete' && selected.size) {
    removeIds([...selected]);
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
    e.preventDefault();
    selected = new Set(idsInOrder());
    render();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
    e.preventDefault();
    const r = await api.invoke('shelf:paste');
    if (!r.added) toast('Nada para colar');
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selected.size === 1) {
    await api.invoke('shelf:copy', [...selected][0]);
    toast('Copiado');
  }
});

/* ---------- arrastar para fora ---------- */

list.addEventListener('dragstart', (e) => {
  const row = e.target.closest('.item');
  if (!row) return;
  const id = row.dataset.id;
  if (!selected.has(id)) {
    selected = new Set([id]);
    anchor = id;
    for (const r of list.children) r.classList.toggle('sel', r.dataset.id === id);
  }
  const chosen = st.items.filter((i) => selected.has(i.id) && !i.missing);
  const files = chosen.filter((i) => i.path);
  draggingOut = true;
  if (files.length) {
    // arquivos: quem arrasta é o Windows (funciona no Explorer, e-mail, WhatsApp, navegador...)
    e.preventDefault();
    api.send('shelf:drag-out', files.map((i) => i.id));
    setTimeout(() => (draggingOut = false), 300);
    return;
  }
  // textos e links: arraste de texto comum
  const text = chosen.map((i) => i.text).join('\n\n');
  e.dataTransfer.effectAllowed = 'copy';
  e.dataTransfer.setData('text/plain', text);
  if (chosen.length === 1 && chosen[0].kind === 'link') e.dataTransfer.setData('text/uri-list', chosen[0].text);
  row.dataset.dragIds = JSON.stringify(chosen.map((i) => i.id));
});

list.addEventListener('dragend', (e) => {
  const row = e.target.closest('.item');
  draggingOut = false;
  if (row && row.dataset.dragIds && e.dataTransfer.dropEffect !== 'none') {
    api.invoke('shelf:after-drag', JSON.parse(row.dataset.dragIds));
  }
  if (row) delete row.dataset.dragIds;
});

$('all').addEventListener('dragstart', (e) => {
  e.preventDefault();
  const ids = st.items.filter((i) => i.path && !i.missing).map((i) => i.id);
  draggingOut = true;
  api.send('shelf:drag-out', ids);
  setTimeout(() => (draggingOut = false), 300);
});

/* ---------- soltar aqui ---------- */

let dragDepth = 0;
document.addEventListener('dragenter', (e) => {
  if (draggingOut || !DropCollect.accepts(e.dataTransfer)) return;
  dragDepth++;
  $('dropzone').hidden = false;
});
document.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) $('dropzone').hidden = true;
});
document.addEventListener('dragover', (e) => {
  if (draggingOut || !DropCollect.accepts(e.dataTransfer)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});
document.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('dropzone').hidden = true;
  if (draggingOut) return;
  const payload = await DropCollect.collect(e.dataTransfer);
  const r = await api.invoke('shelf:drop', payload);
  if (r && r.added) toast(r.added === 1 ? 'Guardado' : `${r.added} guardados`);
});

/* ---------- topo, rodapé e configurações ---------- */

$('close').onclick = () => api.invoke('shelf:close');
$('gear').onclick = () => ($('panel').hidden = !$('panel').hidden);
$('panelClose').onclick = () => ($('panel').hidden = true);

let clearTimer = null;
$('clear').onclick = async () => {
  const b = $('clear');
  if (!b.classList.contains('confirm')) {
    b.classList.add('confirm');
    b.textContent = 'Clique de novo';
    clearTimer = setTimeout(() => {
      b.classList.remove('confirm');
      b.textContent = 'Esvaziar';
    }, 3000);
    return;
  }
  clearTimeout(clearTimer);
  b.classList.remove('confirm');
  b.textContent = 'Esvaziar';
  st = await api.invoke('shelf:clear');
  render();
};
$('clearMissing').onclick = async () => {
  st = await api.invoke('shelf:clear-missing');
  render();
};

const setting = async (patch) => {
  st = await api.invoke('shelf:settings', patch);
  render();
};
for (const b of $('afterDrag').children) b.onclick = () => setting({ afterDrag: b.dataset.v });
for (const b of $('iconDrop').children) b.onclick = () => setting({ iconDrop: b.dataset.v === 'on' });
for (const b of $('place').children) b.onclick = () => setting({ place: b.dataset.v });
for (const b of $('theme').children) b.onclick = () => setting({ theme: b.dataset.v });
$('opacity').oninput = () => setting({ opacity: +$('opacity').value });

api.on('shelf:state', (s, flash) => {
  st = s;
  render(flash);
});
api.invoke('shelf:get').then((s) => {
  st = s;
  render();
  CaniveteTip.show('shelf', 'Solte coisas aqui e arraste para o destino depois. Também dá para soltar direto no <b>ícone do canivete</b>.');
});
