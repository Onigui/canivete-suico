'use strict';
// Preenchedor de documentos: biblioteca de modelos, fichas e formulário inteligente.
const api = window.canivete;
const L = window.DocfillLogic;
const $ = (x) => document.getElementById(x);
const ACCENTS = ['#4facfe', '#e5484d', '#9b59b6', '#27ae60', '#f39c12'];

let st = { templates: [], fichas: [], history: {}, settings: {}, last: {} };
let selected = []; // ids dos modelos marcados
let fields = []; // campos do formulário
let tplInfo = []; // [{ id, name, error }]
let values = {}; // nomeDoCampo → valor digitado
const auto = new Set(); // campos preenchidos por CEP/CNPJ/ficha (podem ser sobrescritos por outra busca)
const lookups = {}; // nomeDoCampo → { kind: 'cep'|'cnpj', data, open }
let saveTimer = null;

const PICK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M8 10h8M8 14h5"/></svg>';
const PICK_HINT = { cpf: 'o CPF', cnpj: 'o CNPJ', cep: 'o CEP', phone: 'o telefone', email: 'o e-mail', date: 'a data', money: 'o valor', rg: 'o RG' };

const ICON = {
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h6l2 2h10v11H3z"/></svg>',
  del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};

function toast(msg, err) {
  const t = $('toast');
  t.textContent = msg;
  t.className = err ? 'err' : '';
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), err ? 5000 : 2600);
}

function applyTheme() {
  document.body.className = st.settings.theme === 'light' ? 'light' : 'dark';
  document.body.style.setProperty('--accent', st.settings.accent || ACCENTS[0]);
}

/* ---------------- lateral: modelos e fichas ---------------- */

function twoClick(btn, label, fn) {
  btn.onclick = (e) => {
    e.stopPropagation();
    if (!btn.classList.contains('confirm')) {
      btn.classList.add('confirm');
      btn.title = label;
      setTimeout(() => btn.classList.remove('confirm'), 2500);
      return;
    }
    fn();
  };
}

function renderSide() {
  const box = $('tpls');
  box.innerHTML = '';
  $('noTpls').hidden = st.templates.length > 0 || (st.folders || []).length > 0;
  const collapsed = new Set(st.settings.collapsed || []);
  const tree = L.folderTree(st.folders || [], st.templates);
  const countIn = (node) => node.templates.length + node.folders.reduce((n, f) => n + countIn(f), 0);
  const idsIn = (node) => [...node.templates.map((t) => t.id), ...node.folders.flatMap(idsIn)];

  const folderRow = (node, depth) => {
    const row = document.createElement('div');
    row.className = 'item folder';
    row.style.paddingLeft = `${6 + depth * 14}px`;
    row.dataset.folder = node.path;
    const open = !collapsed.has(node.path);
    const caret = document.createElement('span');
    caret.className = 'caret';
    caret.textContent = open ? '▾' : '▸';
    const ic = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    ic.setAttribute('viewBox', '0 0 24 24');
    ic.classList.add('ficon');
    ic.innerHTML = '<path d="M3 6h6l2 2h10v11H3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>';
    const nm = document.createElement('span');
    nm.className = 'nm';
    nm.textContent = node.name;
    nm.title = node.path;
    const cnt = document.createElement('span');
    cnt.className = 'count';
    cnt.textContent = countIn(node);
    const acts = document.createElement('span');
    acts.className = 'acts';
    const mk = (html, title, fn, cls) => {
      const b = document.createElement('button');
      b.innerHTML = html;
      b.title = title;
      if (cls) b.className = cls;
      b.onclick = (e) => {
        e.stopPropagation();
        fn(b);
      };
      acts.appendChild(b);
      return b;
    };
    mk('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/></svg>', 'Marcar todos os modelos desta pasta', async () => {
      const ids = idsIn(node);
      const all = ids.every((id) => selected.includes(id));
      selected = all ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])];
      await loadFields();
    });
    mk('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 6v12M6 12h12"/></svg>', 'Nova subpasta', (b) =>
      askText(b, `Nova pasta dentro de "${node.name}"`, '', async (v) => {
        const r = await api.invoke('docfill:folder-new', `${node.path}/${v}`);
        if (r.error) return toast(r.error, true);
        st = r.state;
        renderSide();
      })
    );
    mk(ICON.edit, 'Renomear pasta', (b) =>
      askText(b, 'Novo nome da pasta', node.name, async (v) => {
        st = await api.invoke('docfill:folder-rename', node.path, v);
        renderSide();
      })
    );
    const del = mk(ICON.del, 'Apagar a pasta (os modelos dela sobem um nível)', () => {}, 'del');
    twoClick(del, 'Clique de novo: os modelos não são apagados, só saem da pasta', async () => {
      st = await api.invoke('docfill:folder-delete', node.path);
      renderSide();
    });
    row.append(caret, ic, nm, cnt, acts);
    row.onclick = async () => {
      const next = new Set(collapsed);
      if (open) next.add(node.path);
      else next.delete(node.path);
      st = await api.invoke('docfill:settings', { collapsed: [...next] });
      renderSide();
    };
    dropTarget(row, node.path);
    box.appendChild(row);
    if (open) {
      for (const f of node.folders) folderRow(f, depth + 1);
      for (const t of node.templates) templateRow(t, depth + 1);
    }
  };

  const templateRow = (t, depth) => {
    const row = document.createElement('div');
    row.className = 'item' + (selected.includes(t.id) ? ' on' : '');
    row.style.paddingLeft = `${6 + depth * 14}px`;
    row.draggable = true;
    row.dataset.tpl = t.id;
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = selected.includes(t.id);
    const nm = document.createElement('span');
    nm.className = 'nm';
    nm.textContent = t.name;
    nm.title = t.name;
    const acts = document.createElement('span');
    acts.className = 'acts';
    const b1 = document.createElement('button');
    b1.innerHTML = ICON.edit;
    b1.title = 'Renomear';
    b1.onclick = (e) => {
      e.stopPropagation();
      askText(b1, 'Novo nome do modelo', t.name, async (v) => {
        st = await api.invoke('docfill:rename', t.id, v);
        renderSide();
        renderChips();
      });
    };
    const bm = document.createElement('button');
    bm.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h6l2 2h10v11H3z"/><path d="M10 14h6M13 11l3 3-3 3"/></svg>';
    bm.title = 'Mover para outra pasta';
    bm.onclick = (e) => {
      e.stopPropagation();
      moveMenu(bm, t);
    };
    const b2 = document.createElement('button');
    b2.innerHTML = ICON.folder;
    b2.title = 'Mostrar o arquivo no Explorer (para editar no Word)';
    b2.onclick = (e) => {
      e.stopPropagation();
      api.invoke('docfill:reveal', t.id);
    };
    const b3 = document.createElement('button');
    b3.innerHTML = ICON.del;
    b3.className = 'del';
    b3.title = 'Tirar da lista';
    twoClick(b3, 'Clique de novo para tirar', async () => {
      st = await api.invoke('docfill:remove', t.id);
      selected = selected.filter((x) => x !== t.id);
      await loadFields();
    });
    acts.append(b1, bm, b2, b3);
    row.append(cb, nm, acts);
    row.onclick = () => toggleTemplate(t.id);
    row.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/x-canivete-tpl', t.id);
      e.dataTransfer.effectAllowed = 'move';
      row.classList.add('dragging');
    });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
    box.appendChild(row);
  };

  for (const f of tree.folders) folderRow(f, 0);
  for (const t of tree.templates) templateRow(t, 0);

  const fb = $('fichas');
  fb.innerHTML = '';
  $('noFichas').hidden = st.fichas.length > 0;
  for (const f of st.fichas) {
    const row = document.createElement('div');
    row.className = 'item';
    row.title = 'Clique para preencher com esta ficha';
    const nm = document.createElement('span');
    nm.className = 'nm';
    nm.textContent = f.name;
    row.appendChild(nm);
    if (f.group) {
      const tg = document.createElement('span');
      tg.className = 'tag';
      tg.textContent = L.humanize(f.group);
      row.appendChild(tg);
    }
    const acts = document.createElement('span');
    acts.className = 'acts';
    const del = document.createElement('button');
    del.innerHTML = ICON.del;
    del.className = 'del';
    del.title = 'Apagar ficha';
    twoClick(del, 'Clique de novo para apagar', async () => {
      st = await api.invoke('docfill:ficha-delete', f.id);
      renderSide();
    });
    acts.appendChild(del);
    row.appendChild(acts);
    row.onclick = () => chooseFichaTarget(row, f);
    fb.appendChild(row);
  }
}

/** Pasta da lateral que aceita: modelo arrastado (move) ou arquivos .docx do Explorer (adiciona nela). */
function dropTarget(el, folder) {
  const isTpl = (e) => [...(e.dataTransfer.types || [])].includes('text/x-canivete-tpl');
  const isFiles = (e) => [...(e.dataTransfer.types || [])].includes('Files');
  el.addEventListener('dragover', (e) => {
    if (!isTpl(e) && !isFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    el.classList.add('dropover');
  });
  el.addEventListener('dragleave', () => el.classList.remove('dropover'));
  el.addEventListener('drop', async (e) => {
    el.classList.remove('dropover');
    if (!isTpl(e) && !isFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepth = 0;
    $('dropzone').hidden = true;
    if (isTpl(e)) {
      st = await api.invoke('docfill:move', e.dataTransfer.getData('text/x-canivete-tpl'), folder);
      renderSide();
    } else {
      const payload = await DropCollect.collect(e.dataTransfer);
      afterAdd(await api.invoke('docfill:add', { paths: payload.paths, blobs: payload.blobs, folder }));
    }
  });
}

function moveMenu(anchor, t) {
  const pop = popAt(anchor);
  const title = document.createElement('div');
  title.className = 'ptitle';
  title.textContent = `Mover "${t.name}" para`;
  pop.appendChild(title);
  for (const f of ['', ...(st.folders || [])]) {
    const b = document.createElement('button');
    b.className = 'opt' + ((t.folder || '') === f ? ' on' : '');
    b.textContent = f ? f.split('/').join(' › ') : '(fora de pasta)';
    b.onclick = async () => {
      $('pop').hidden = true;
      st = await api.invoke('docfill:move', t.id, f);
      renderSide();
    };
    pop.appendChild(b);
  }
}

async function toggleTemplate(id) {
  selected = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
  await loadFields();
}

/* ---------------- formulário ---------------- */

async function loadFields() {
  renderSide();
  if (!selected.length) {
    fields = [];
    tplInfo = [];
    $('empty').hidden = false;
    $('form').hidden = true;
    $('foot').hidden = true;
    $('emptyHint').hidden = !st.templates.length;
    return;
  }
  const r = await api.invoke('docfill:fields', selected);
  fields = r.fields;
  tplInfo = r.templates;
  $('empty').hidden = true;
  $('form').hidden = false;
  $('foot').hidden = false;
  renderChips();
  renderFields();
  renderFoot();
}

function renderChips() {
  const box = $('chips');
  box.innerHTML = '';
  for (const t of tplInfo) {
    const c = document.createElement('span');
    c.className = 'chip' + (t.error ? ' err' : '');
    const name = (st.templates.find((x) => x.id === t.id) || t).name;
    c.textContent = t.error ? `⚠ ${name}` : name;
    c.title = t.error ? `Este modelo tem um problema: ${t.error}` : `${t.count} campo(s)`;
    box.appendChild(c);
  }
  const ok = tplInfo.filter((t) => !t.error).length;
  $('generate').textContent = ok > 1 ? `Gerar ${ok} documentos` : 'Gerar documento';
  $('generate').disabled = ok === 0;
  if (tplInfo.some((t) => t.error)) toast(`Modelo com problema: ${tplInfo.filter((t) => t.error).map((t) => t.error).join(' · ')}`, true);
}

const valueFields = () => fields.filter((f) => f.kind === 'value');
const inGroup = (g) => valueFields().filter((f) => f.group === g && !f.parent);

function groupsPresent() {
  const gs = [];
  for (const f of fields) if (!f.parent && !gs.includes(f.group)) gs.push(f.group);
  return gs;
}

function renderFields() {
  const box = $('fields');
  box.innerHTML = '';
  const gs = groupsPresent();
  const named = gs.filter((g) => g);
  for (const g of gs) {
    const list = fields.filter((f) => f.group === g && !f.parent);
    if (!list.length) continue;
    const block = document.createElement('div');
    block.className = 'block';
    const head = document.createElement('div');
    head.className = 'bhead';
    const h = document.createElement('h3');
    h.textContent = g ? L.humanize(g) : named.length ? 'Outros campos' : 'Campos';
    const saveB = document.createElement('button');
    saveB.className = 'mini';
    saveB.textContent = 'Guardar ficha';
    saveB.title = 'Guarda os dados deste bloco para preencher de novo depois';
    saveB.onclick = () => saveFicha(saveB, g);
    const useB = document.createElement('button');
    useB.className = 'mini';
    useB.textContent = 'Usar ficha ▾';
    useB.hidden = !st.fichas.length;
    useB.onclick = () => pickFicha(useB, g);
    const pickB = document.createElement('button');
    pickB.className = 'mini';
    pickB.textContent = 'Pegar da tela';
    pickB.title = 'Marque uma área da tela (ficha, PDF, sistema): CPF, CNPJ, CEP, telefone, e-mail, datas e valores vão para os campos vazios deste bloco';
    pickB.onclick = () => pickForBlock(g);
    head.append(h, pickB, useB, saveB);
    block.appendChild(head);
    const grid = document.createElement('div');
    grid.className = 'grid';
    for (const f of list.filter((x) => x.kind === 'value')) grid.appendChild(fieldCard(f));
    if (grid.children.length) block.appendChild(grid);
    for (const c of list.filter((x) => x.kind === 'condition')) block.appendChild(conditionCard(c));
    box.appendChild(block);
  }
}

function conditionCard(c) {
  const wrap = document.createElement('div');
  wrap.className = 'cond' + (values[c.name] ? '' : ' off');
  const lab = document.createElement('label');
  lab.className = 'switch';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = !!values[c.name];
  cb.onchange = () => {
    values[c.name] = cb.checked;
    wrap.classList.toggle('off', !cb.checked);
    queueRemember();
  };
  lab.append(cb, document.createTextNode(`Incluir a parte "${L.humanize(c.name.replace(/^(tem|com|incluir|mostrar)_/i, ''))}"`));
  wrap.appendChild(lab);
  const kids = valueFields().filter((f) => f.parent === c.name);
  if (kids.length) {
    const inner = document.createElement('div');
    inner.className = 'inner';
    for (const k of kids) inner.appendChild(fieldCard(k));
    wrap.appendChild(inner);
  }
  return wrap;
}

const UPPERABLE = (t) => !['email', 'date', 'money'].includes(t);
const isUpper = (f) => st.settings.upper[f.name] !== false;

function fieldCard(f) {
  const card = document.createElement('div');
  card.className = 'field';
  card.dataset.name = f.name;
  const head = document.createElement('div');
  head.className = 'fhead';
  const lab = document.createElement('span');
  lab.className = 'flabel';
  lab.textContent = L.humanize(f.group && f.base ? f.base : f.name);
  const code = document.createElement('span');
  code.className = 'fcode';
  code.textContent = f.raws.map((r) => `{{${r.trim()}}}`).join(' ');
  code.title = code.textContent;
  const badge = document.createElement('button');
  badge.className = 'badge' + (st.settings.types[f.name] ? ' forced' : '');
  badge.textContent = L.TYPE_LABEL[f.type] || f.type;
  badge.title = 'Tipo do campo (clique para trocar)';
  badge.onclick = () => pickType(badge, f);
  head.append(lab, code);
  if (UPPERABLE(f.type)) {
    const up = document.createElement('button');
    up.className = 'upper' + (isUpper(f) ? ' on' : '');
    up.textContent = isUpper(f) ? 'AA' : 'Aa';
    up.title = isUpper(f) ? 'MAIÚSCULAS ligadas neste campo (clique para desligar)' : 'Escrever como digitado (clique para MAIÚSCULAS)';
    up.onclick = async () => {
      st = await api.invoke('docfill:settings', { upper: { [f.name]: !isUpper(f) } });
      const card2 = fieldCard(f);
      card.replaceWith(card2);
    };
    head.appendChild(up);
  }
  head.appendChild(badge);
  card.appendChild(head);

  const row = document.createElement('div');
  row.className = 'frow';
  const input = document.createElement('input');
  input.id = 'f_' + f.name;
  input.dataset.name = f.name;
  input.value = values[f.name] || '';
  input.spellcheck = f.type === 'text';
  if (f.type === 'date') input.type = 'date';
  else if (f.type === 'email') input.type = 'email';
  else input.type = 'text';
  input.placeholder = { cpf: '000.000.000-00', cnpj: '00.000.000/0000-00', cep: '00000-000', phone: '(00) 00000-0000', money: '0,00', rg: '00.000.000-0', email: 'nome@email.com' }[f.type] || '';
  if (f.type === 'money') input.inputMode = 'numeric';
  if (UPPERABLE(f.type) && isUpper(f)) input.classList.add('up');
  if (auto.has(f.name)) input.classList.add('auto');
  const hist = (st.history[f.name] || []).filter(Boolean);
  if (hist.length && f.type !== 'date') {
    const dl = document.createElement('datalist');
    dl.id = 'dl_' + f.name;
    for (const h of hist) {
      const o = document.createElement('option');
      o.value = h;
      dl.appendChild(o);
    }
    card.appendChild(dl);
    input.setAttribute('list', dl.id);
  }
  input.addEventListener('input', () => {
    const formatted = L.formatInput(f.type, input.value);
    if (formatted !== input.value && f.type !== 'text' && f.type !== 'date') {
      const atEnd = input.selectionStart === input.value.length;
      input.value = formatted;
      if (atEnd) input.setSelectionRange(formatted.length, formatted.length);
    }
    values[f.name] = input.value;
    auto.delete(f.name);
    input.classList.remove('auto');
    updateMsg(card, f);
    updateOut(card, f);
    if (f.type === 'cep' && L.formatInput('cep', input.value).length === 9 && !lookups[f.name]) doLookup(f, card, true);
    renderNamePreview();
    queueRemember();
  });
  input.addEventListener('blur', () => updateMsg(card, f, true));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (f.type === 'cep' || f.type === 'cnpj')) doLookup(f, card);
  });
  row.appendChild(input);
  if (f.type === 'date') {
    const today = document.createElement('button');
    today.className = 'soft';
    today.textContent = 'Hoje';
    today.onclick = () => {
      const d = new Date();
      input.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      input.dispatchEvent(new Event('input'));
    };
    row.appendChild(today);
  }
  if (f.type === 'cep' || f.type === 'cnpj') {
    const btn = document.createElement('button');
    btn.className = 'soft';
    btn.textContent = 'Buscar';
    btn.title = f.type === 'cep' ? 'Buscar o endereço deste CEP' : 'Buscar os dados da empresa na Receita';
    btn.onclick = () => doLookup(f, card);
    row.appendChild(btn);
  }
  const pick = document.createElement('button');
  pick.className = 'soft pick';
  pick.innerHTML = PICK_ICON;
  pick.title = 'Pegar da tela: marque onde está ' + (PICK_HINT[f.type] || 'o texto') + ' (num PDF, sistema, site...)';
  pick.onclick = () => pickForField(f, input, pick);
  row.appendChild(pick);
  card.appendChild(row);
  const msg = document.createElement('div');
  msg.className = 'fmsg';
  card.appendChild(msg);
  const out = document.createElement('div');
  out.className = 'fout';
  card.appendChild(out);
  updateMsg(card, f);
  updateOut(card, f);
  renderLookup(card, f);
  return card;
}

/** Aviso de formato (CPF inválido etc.) — mostra depois que a pessoa sai do campo ou completa. */
function updateMsg(card, f, blurred) {
  const msg = card.querySelector('.fmsg');
  const input = card.querySelector('input[data-name]');
  const p = L.problem(f.type, values[f.name]);
  const complete = { cpf: 14, cnpj: 18, cep: 9 }[f.type];
  const show = p && (blurred || (complete && String(values[f.name] || '').length >= complete) || input.classList.contains('bad'));
  input.classList.toggle('bad', !!show);
  if (show) {
    msg.textContent = p;
    msg.className = 'fmsg bad';
  } else if (!lookups[f.name] || !lookups[f.name].msg) {
    const ok = (f.type === 'cpf' && L.validCPF(values[f.name])) || (f.type === 'cnpj' && L.validCNPJ(values[f.name]));
    msg.textContent = ok ? `${f.type.toUpperCase()} válido` : '';
    msg.className = 'fmsg' + (ok ? ' ok' : '');
  }
}

/** "No documento: R$ 1.500,00 (mil e quinhentos reais)" para campos que mudam ao entrar no documento. */
function updateOut(card, f) {
  const out = card.querySelector('.fout');
  const v = values[f.name];
  const interesting = f.mods.length || ['date', 'money', 'state'].includes(f.type);
  if (!interesting || !String(v || '').trim()) {
    out.textContent = '';
    return;
  }
  const finals = [...new Set(f.raws.map((r) => L.finalValue(f, v, L.parseTag(r).mods, { upper: isUpper(f) })))];
  out.innerHTML = '';
  out.append('No documento: ');
  finals.forEach((x, i) => {
    if (i) out.append('  ·  ');
    const b = document.createElement('b');
    b.textContent = x;
    out.appendChild(b);
  });
  out.title = out.textContent;
}

/* ---------------- pegar da tela ---------------- */

async function readScreen(hint) {
  const r = await api.invoke('docfill:pick-screen', hint);
  if (!r) return null;
  if (r.error) {
    toast(r.error, true);
    return null;
  }
  return r;
}

function setField(f, value) {
  const el = document.getElementById('f_' + f.name);
  if (!el) return;
  el.value = value;
  el.dispatchEvent(new Event('input')); // máscara, aviso, busca de CEP...
  el.classList.add('auto');
}

async function pickForField(f, input, anchor) {
  const r = await readScreen(PICK_HINT[f.type] || 'o texto');
  if (!r) return;
  const opts = L.screenCandidates(f.type, r.text);
  if (!opts.length) {
    const seen = r.text.replace(/\s+/g, ' ').trim().slice(0, 60);
    return toast(seen ? `Não achei ${PICK_HINT[f.type] || 'texto'} nessa área (li: "${seen}")` : 'Não consegui ler texto nessa área', true);
  }
  if (opts.length === 1) return setField(f, f.type === 'date' ? opts[0] : opts[0]);
  const pop = popAt(anchor);
  const t = document.createElement('div');
  t.className = 'ptitle';
  t.textContent = 'Qual destes?';
  pop.appendChild(t);
  for (const o of opts.slice(0, 12)) {
    const b = document.createElement('button');
    b.className = 'opt';
    b.textContent = f.type === 'date' ? L.finalValue(f, o) : o;
    b.onclick = () => {
      $('pop').hidden = true;
      setField(f, o);
    };
    pop.appendChild(b);
  }
}

async function pickForBlock(g) {
  const r = await readScreen('a ficha, documento ou tela com os dados');
  if (!r) return;
  const fill = L.screenFill(fields, g, r.text, values);
  const names = Object.keys(fill);
  if (!names.length) return toast('Não achei CPF, CNPJ, CEP, telefone, e-mail, data ou valor nessa área para os campos vazios deste bloco', true);
  for (const name of names) {
    values[name] = fill[name];
    auto.add(name);
  }
  renderFields();
  renderNamePreview();
  queueRemember();
  toast(`${names.length} campo(s) preenchido(s) pela tela`);
  // CEP e CNPJ achados já buscam o resto do endereço/empresa
  for (const name of names) {
    const f = fields.find((x) => x.name === name);
    const card = document.querySelector(`.field[data-name="${CSS.escape(name)}"]`);
    if (f && card && (f.type === 'cep' || f.type === 'cnpj')) await doLookup(f, card, true);
  }
}

/* ---------------- CEP / CNPJ ---------------- */

async function doLookup(f, card, quiet) {
  const v = values[f.name] || '';
  const msg = card.querySelector('.fmsg');
  if (f.type === 'cnpj' && !L.validCNPJ(v)) {
    if (!quiet) toast('CNPJ inválido: confira os dígitos antes de buscar', true);
    return;
  }
  msg.className = 'fmsg';
  msg.textContent = 'Buscando…';
  const r = f.type === 'cep' ? await api.invoke('docfill:cep', v) : await api.invoke('docfill:cnpj', v);
  if (r.error) {
    lookups[f.name] = { msg: r.error };
    msg.className = 'fmsg bad';
    msg.textContent = r.error;
    return;
  }
  const fill = f.type === 'cep' ? L.cepFill(fields, f, r.address) : L.cnpjFill(fields, f, r.company);
  lookups[f.name] = { kind: f.type, data: r.address || r.company, open: false };
  let n = 0;
  for (const [name, val] of Object.entries(fill)) {
    const target = fields.find((x) => x.name === name);
    if (!target || !val) continue;
    // não apaga o que a pessoa digitou; troca o que veio de uma busca anterior
    if (String(values[name] || '').trim() && !auto.has(name)) continue;
    values[name] = L.normalizeForInput(target, val);
    auto.add(name);
    n++;
    const el = document.getElementById('f_' + name);
    if (el) {
      el.value = values[name];
      el.classList.add('auto');
      const c = el.closest('.field');
      updateMsg(c, target);
      updateOut(c, target);
    }
  }
  msg.className = 'fmsg ok';
  msg.textContent = f.type === 'cep'
    ? `${[r.address.logradouro, r.address.bairro, `${r.address.cidade}/${r.address.uf}`].filter(Boolean).join(', ')}${n ? ` · ${n} campo(s) preenchido(s)` : ''}`
    : `${r.company.razaoSocial}${r.company.situacao ? ' · ' + r.company.situacao : ''}${n ? ` · ${n} campo(s) preenchido(s)` : ''}`;
  renderLookup(card, f);
  renderNamePreview();
  queueRemember();
}

/** Botão "ver tudo" com todos os dados que a busca trouxe (como na ferramenta antiga). */
function renderLookup(card, f) {
  card.querySelectorAll('.lk').forEach((x) => x.remove());
  const lk = lookups[f.name];
  if (!lk || !lk.data) return;
  const d = lk.data;
  const rows = lk.kind === 'cep'
    ? [['CEP', d.cep], ['Logradouro', d.logradouro], ['Bairro', d.bairro], ['Cidade', d.cidade], ['Estado', d.estado]]
    : [['Razão social', d.razaoSocial], ['Nome fantasia', d.nomeFantasia], ['Atividade', d.atividadePrincipal], ['Situação', d.situacao],
      ['Abertura', d.dataAbertura], ['Natureza jurídica', d.naturezaJuridica], ['Porte', d.porte], ['Capital social', d.capitalSocial],
      ['Telefone', d.telefone], ['E-mail', d.email], ['Endereço', L.enderecoCompleto(d)], ['Bairro', d.bairro], ['Cidade', d.cidade && `${d.cidade}/${d.uf}`], ['CEP', d.cep]];
  const t = document.createElement('button');
  t.className = 'mini lk';
  t.style.alignSelf = 'flex-start';
  t.textContent = lk.open ? 'Esconder detalhes' : 'Ver todos os dados';
  t.onclick = () => {
    lk.open = !lk.open;
    renderLookup(card, f);
  };
  card.appendChild(t);
  if (lk.open) {
    const box = document.createElement('div');
    box.className = 'details lk';
    for (const [k, v] of rows) {
      if (!v) continue;
      const a = document.createElement('span');
      a.textContent = k;
      const b = document.createElement('span');
      b.textContent = v;
      box.append(a, b);
    }
    card.appendChild(box);
  }
}

/* ---------------- tipo do campo ---------------- */

function popAt(anchor) {
  const pop = $('pop');
  pop.innerHTML = '';
  pop.hidden = false;
  const r = anchor.getBoundingClientRect();
  pop.style.left = `${Math.min(r.left, window.innerWidth - 240)}px`;
  pop.style.top = `${r.bottom + 4}px`;
  setTimeout(() => document.addEventListener('mousedown', closePop, { once: true }), 0);
  return pop;
}
function closePop(e) {
  if (e && $('pop').contains(e.target)) {
    document.addEventListener('mousedown', closePop, { once: true });
    return;
  }
  $('pop').hidden = true;
}

function pickType(anchor, f) {
  const pop = popAt(anchor);
  const t = document.createElement('div');
  t.className = 'ptitle';
  t.textContent = 'Tipo do campo';
  pop.appendChild(t);
  const forced = st.settings.types[f.name];
  const opts = [['auto', `Automático (${L.TYPE_LABEL[L.detectType(f.name)]})`], ...L.TYPES.map((x) => [x, L.TYPE_LABEL[x]])];
  for (const [v, label] of opts) {
    const b = document.createElement('button');
    b.className = 'opt' + ((forced || 'auto') === v ? ' on' : '');
    b.textContent = label;
    b.onclick = async () => {
      $('pop').hidden = true;
      st = await api.invoke('docfill:settings', { types: { [f.name]: v } });
      await loadFields();
    };
    pop.appendChild(b);
  }
}

function askText(anchor, title, initial, cb) {
  const pop = popAt(anchor);
  const t = document.createElement('div');
  t.className = 'ptitle';
  t.textContent = title;
  const row = document.createElement('div');
  row.className = 'prow';
  const inp = document.createElement('input');
  inp.value = initial || '';
  const ok = document.createElement('button');
  ok.className = 'primary';
  ok.textContent = 'OK';
  const go = () => {
    const v = inp.value.trim();
    if (!v) return;
    $('pop').hidden = true;
    cb(v);
  };
  ok.onclick = go;
  inp.onkeydown = (e) => {
    if (e.key === 'Enter') go();
    if (e.key === 'Escape') $('pop').hidden = true;
  };
  row.append(inp, ok);
  pop.append(t, row);
  setTimeout(() => {
    inp.focus();
    inp.select();
  }, 0);
}

/* ---------------- fichas ---------------- */

function saveFicha(anchor, g) {
  const list = inGroup(g);
  const vals = {};
  for (const f of list) if (String(values[f.name] || '').trim()) vals[g ? f.base : f.name] = values[f.name];
  if (!Object.keys(vals).length) return toast('Preencha o bloco antes de guardar a ficha', true);
  const guess = list.find((f) => /razao|fantasia|^nome/.test(f.base || f.name) && values[f.name]);
  askText(anchor, 'Nome da ficha (ex.: cliente, empresa)', guess ? values[guess.name] : '', async (name) => {
    const r = await api.invoke('docfill:ficha-save', { name, group: g, values: vals });
    if (r.error) return toast(r.error, true);
    st = r.state;
    renderSide();
    renderFields();
    toast(`Ficha "${name}" guardada`);
  });
}

function pickFicha(anchor, g) {
  const pop = popAt(anchor);
  const t = document.createElement('div');
  t.className = 'ptitle';
  t.textContent = 'Preencher este bloco com a ficha';
  pop.appendChild(t);
  for (const f of st.fichas) {
    const b = document.createElement('button');
    b.className = 'opt';
    b.textContent = f.name + (f.group ? `  (${L.humanize(f.group)})` : '');
    b.onclick = () => {
      $('pop').hidden = true;
      applyFicha(f.id, g);
    };
    pop.appendChild(b);
  }
}

/** Clique na ficha da lateral: se há vários blocos, pergunta em qual preencher. */
function chooseFichaTarget(anchor, ficha) {
  if (!fields.length) return toast('Escolha um modelo primeiro', true);
  const gs = groupsPresent().filter((g) => inGroup(g).length);
  if (gs.length <= 1) return applyFicha(ficha.id, gs[0] || '');
  const pop = popAt(anchor);
  const t = document.createElement('div');
  t.className = 'ptitle';
  t.textContent = `Preencher com "${ficha.name}" em:`;
  pop.appendChild(t);
  const sorted = gs.slice().sort((a, b) => (b === ficha.group) - (a === ficha.group));
  for (const g of sorted) {
    const b = document.createElement('button');
    b.className = 'opt';
    b.textContent = g ? L.humanize(g) : 'Outros campos';
    b.onclick = () => {
      $('pop').hidden = true;
      applyFicha(ficha.id, g);
    };
    pop.appendChild(b);
  }
}

async function applyFicha(id, g) {
  const ficha = await api.invoke('docfill:ficha-get', id);
  if (!ficha) return;
  let n = 0;
  for (const f of inGroup(g)) {
    const key = g ? f.base : f.name;
    let v = ficha.values[key];
    if (v == null && !g) v = ficha.values[f.base];
    if (v == null) continue;
    values[f.name] = v;
    auto.delete(f.name);
    n++;
  }
  renderFields();
  renderNamePreview();
  queueRemember();
  toast(n ? `${n} campo(s) preenchido(s) com "${ficha.name}"` : `A ficha "${ficha.name}" não tem campos com esses nomes`, !n);
}

/* ---------------- gerar e pré-visualizar ---------------- */

function issues() {
  const out = [];
  for (const f of valueFields()) {
    const parentOff = f.parent && !values[f.parent];
    if (parentOff) continue;
    const label = (f.group ? L.humanize(f.group) + ' › ' : '') + L.humanize(f.group ? f.base : f.name);
    const p = L.problem(f.type, values[f.name]);
    if (p) out.push(`${label}: ${p}`);
    else if (!String(values[f.name] || '').trim()) out.push(`${label}: vazio`);
  }
  return out;
}

async function generate(force) {
  const list = issues();
  if (list.length && !force) {
    $('cTitle').textContent = list.length === 1 ? 'Um campo precisa de atenção:' : `${list.length} campos precisam de atenção:`;
    const ul = $('cList');
    ul.innerHTML = '';
    for (const x of list.slice(0, 40)) {
      const li = document.createElement('li');
      li.textContent = x;
      ul.appendChild(li);
    }
    $('confirm').hidden = false;
    return;
  }
  $('confirm').hidden = true;
  const btn = $('generate');
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Gerando…';
  try {
    const r = await api.invoke('docfill:generate', { ids: selected, values });
    st = await api.invoke('docfill:get');
    const n = r.files.length;
    let msg = n === 1 ? 'Arquivo gerado' : `${n} arquivos gerados`;
    if (r.pdfEngine === 'word') msg += ' (PDF pelo Word)';
    else if (r.pdfEngine === 'libreoffice') msg += ' (PDF pelo LibreOffice)';
    if (n) toast(msg);
    if (r.pdfEngine === 'html') toast('PDF aproximado: este computador não tem Word nem LibreOffice. O .docx tem a formatação completa.', true);
    if (r.errors.length) toast(r.errors.join(' · '), true);
    renderFields();
  } catch (e) {
    toast('Não deu para gerar: ' + e.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

let previews = [];
async function preview() {
  const btn = $('previewBtn');
  btn.disabled = true;
  btn.textContent = 'Montando…';
  try {
    previews = await api.invoke('docfill:preview', { ids: selected, values });
    const tabs = $('ptabs');
    tabs.innerHTML = '';
    previews.forEach((p, i) => {
      const b = document.createElement('button');
      b.textContent = p.name;
      b.onclick = () => showPreview(i);
      tabs.appendChild(b);
    });
    $('prevModal').hidden = false;
    showPreview(0);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Pré-visualizar';
  }
}

function showPreview(i) {
  [...$('ptabs').children].forEach((b, k) => b.classList.toggle('on', k === i));
  const p = previews[i];
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const body = p.error ? `<p style="color:#c0392b"><b>Problema no modelo:</b> ${esc(p.error)}</p>` : p.html;
  $('pframe').srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body{font:15px/1.55 Calibri,'Segoe UI',sans-serif;color:#222;max-width:780px;margin:0 auto;padding:36px 44px;background:#fff}
    table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}img{max-width:100%}p{margin:0 0 10px}</style></head><body>${body}</body></html>`;
}

/* ---------------- rodapé: pasta e nome ---------------- */

function renderFormat() {
  for (const b of $('format').children) b.classList.toggle('on', b.dataset.v === (st.settings.format || 'docx'));
}
for (const b of $('format').children)
  b.onclick = async () => {
    st = await api.invoke('docfill:settings', { format: b.dataset.v });
    renderFormat();
  };

function renderFoot() {
  renderFormat();
  $('outDir').textContent = st.settings.outDir;
  $('outDir').title = `${st.settings.outDir}\n(clique para trocar)`;
  if (document.activeElement !== $('pattern')) $('pattern').value = st.settings.pattern;
  renderNamePreview();
}

function renderNamePreview() {
  const first = tplInfo.find((t) => !t.error);
  if (!first) return ($('namePrev').textContent = '');
  const name = (st.templates.find((x) => x.id === first.id) || first).name;
  const data = L.buildData(fields, values, st.settings.upper);
  $('namePrev').textContent = '→ ' + L.fileName($('pattern').value, name, data) + '.docx';
  $('namePrev').title = $('namePrev').textContent;
}

function queueRemember() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => api.invoke('docfill:settings', { lastValues: values }), 600);
}

/* ---------------- soltar arquivos ---------------- */

let dragDepth = 0;
document.addEventListener('dragenter', (e) => {
  if (![...(e.dataTransfer.types || [])].includes('Files') || !$('batch').hidden) return;
  dragDepth++;
  $('dropzone').hidden = false;
});
document.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) $('dropzone').hidden = true;
});
document.addEventListener('dragover', (e) => {
  if ([...(e.dataTransfer.types || [])].includes('Files')) e.preventDefault();
});
document.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('dropzone').hidden = true;
  if (!$('batch').hidden || ![...(e.dataTransfer.types || [])].includes('Files')) return;
  const payload = await DropCollect.collect(e.dataTransfer);
  await addFiles(payload);
});

async function addFiles(payload) {
  const r = await api.invoke('docfill:add', { paths: payload.paths, blobs: payload.blobs });
  afterAdd(r);
}

function afterAdd(r) {
  st = r.state;
  if (r.errors.length) toast(r.errors.join(' · '), true);
  if (r.added.length) {
    selected = [...new Set([...selected, ...r.added])];
    toast(r.added.length === 1 ? 'Modelo adicionado' : `${r.added.length} modelos adicionados`);
  }
  loadFields();
}

/* ---------------- botões ---------------- */

$('addTpl').onclick = async () => afterAdd(await api.invoke('docfill:pick'));
$('newFolder').onclick = () =>
  askText($('newFolder'), 'Nome da nova pasta (ex.: Contratos, Aluguel)', '', async (v) => {
    const r = await api.invoke('docfill:folder-new', v);
    if (r.error) return toast(r.error, true);
    st = r.state;
    renderSide();
  });
dropTarget($('rootHead'), '');
$('pickTpl').onclick = $('addTpl').onclick;
$('generate').onclick = () => generate(false);
$('cGo').onclick = () => generate(true);
$('cBack').onclick = () => {
  $('confirm').hidden = true;
  const first = document.querySelector('input.bad') || [...document.querySelectorAll('input[data-name]')].find((i) => !i.value);
  if (first) first.focus();
};
$('previewBtn').onclick = preview;
$('pClose').onclick = () => ($('prevModal').hidden = true);
$('clear').onclick = () => {
  const b = $('clear');
  if (!b.classList.contains('armed')) {
    b.classList.add('armed');
    b.textContent = 'Apagar tudo?';
    setTimeout(() => {
      b.classList.remove('armed');
      b.textContent = 'Limpar';
    }, 2500);
    return;
  }
  b.classList.remove('armed');
  b.textContent = 'Limpar';
  values = {};
  auto.clear();
  for (const k of Object.keys(lookups)) delete lookups[k];
  renderFields();
  renderNamePreview();
  queueRemember();
};
$('outDir').onclick = async () => {
  st = await api.invoke('docfill:outdir');
  renderFoot();
};
$('openDir').onclick = () => api.invoke('docfill:opendir');
$('pattern').oninput = () => {
  renderNamePreview();
  clearTimeout($('pattern').t);
  $('pattern').t = setTimeout(async () => (st = await api.invoke('docfill:settings', { pattern: $('pattern').value })), 500);
};
$('close').onclick = () => api.invoke('docfill:close');
$('pin').onclick = async () => {
  const on = !$('pin').classList.contains('on');
  await api.invoke('docfill:pin', on);
  $('pin').classList.toggle('on', on);
};
$('gear').onclick = () => ($('panel').hidden = !$('panel').hidden);
$('panelClose').onclick = () => ($('panel').hidden = true);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    $('panel').hidden = true;
    $('prevModal').hidden = true;
    $('confirm').hidden = true;
    $('pop').hidden = true;
    $('batch').hidden = true;
  }
  if (e.key === 'Enter' && e.ctrlKey && !$('form').hidden) generate(false);
});

function renderSettings() {
  $('openAfter').checked = !!st.settings.openAfter;
  $('toShelf').checked = !!st.settings.toShelf;
  for (const b of $('theme').children) b.classList.toggle('on', b.dataset.v === st.settings.theme);
  const box = $('accent');
  box.innerHTML = '';
  for (const c of ACCENTS) {
    const b = document.createElement('button');
    b.style.background = c;
    b.classList.toggle('on', c === st.settings.accent);
    b.onclick = () => setting({ accent: c });
    box.appendChild(b);
  }
  applyTheme();
}
async function setting(patch) {
  st = await api.invoke('docfill:settings', patch);
  renderSettings();
}
$('openAfter').onchange = () => setting({ openAfter: $('openAfter').checked });
$('toShelf').onchange = () => setting({ toShelf: $('toShelf').checked });
for (const b of $('theme').children) b.onclick = () => setting({ theme: b.dataset.v });

/* ---------------- lote (planilha) ---------------- */

let sheet = null; // { file, name, sheets, sheet, headers, rows }
let bmap = {}; // campo → índice da coluna

const batchFields = () => fields.filter((f) => f.kind === 'value' || f.kind === 'condition');

function openBatch() {
  if (!selected.length) return toast('Escolha um modelo primeiro', true);
  $('batch').hidden = false;
  $('bSub').checked = st.settings.batchSubfolder !== false;
  renderBatch();
}

async function loadSheet(r) {
  if (!r) return;
  if (r.error) return toast(r.error, true);
  sheet = r;
  // ligação: a última usada (pelo nome da coluna) ou adivinhada pelo nome
  const saved = st.settings.batchMap || {};
  const guess = L.matchColumns(batchFields(), sheet.headers);
  bmap = {};
  for (const f of batchFields()) {
    const h = saved[f.name];
    if (h === '') continue;
    const i = h ? sheet.headers.indexOf(h) : -1;
    if (i >= 0) bmap[f.name] = i;
    else if (guess[f.name] != null) bmap[f.name] = guess[f.name];
  }
  renderBatch();
}

function batchList() {
  return sheet ? L.rowsToValues(fields, sheet.rows, bmap, values) : [];
}

function renderBatch() {
  const has = !!sheet;
  $('bMain').hidden = !has;
  $('bSheet').hidden = !has || sheet.sheets.length < 2;
  if (!has) {
    $('bGo').disabled = true;
    return;
  }
  $('bInfo').textContent = `${sheet.name} · ${sheet.rows.length} linha(s) · ${sheet.headers.length} coluna(s)`;
  const sel = $('bSheet');
  sel.innerHTML = '';
  for (const n of sheet.sheets) {
    const o = document.createElement('option');
    o.value = n;
    o.textContent = `Aba: ${n}`;
    o.selected = n === sheet.sheet;
    sel.appendChild(o);
  }
  const tb = $('bMap').querySelector('tbody');
  tb.innerHTML = '';
  const first = sheet.rows.find((r) => r.some((c) => c != null && String(c).trim() !== '')) || [];
  for (const f of batchFields()) {
    const tr = document.createElement('tr');
    tr.className = bmap[f.name] != null ? 'linked' : '';
    const a = document.createElement('td');
    a.textContent = (f.group ? L.humanize(f.group) + ' › ' : '') + L.humanize(f.group ? f.base : f.name) + (f.kind === 'condition' ? ' (sim/não)' : '');
    const b = document.createElement('td');
    const s = document.createElement('select');
    const none = document.createElement('option');
    none.value = '';
    none.textContent = '— valor do formulário —';
    s.appendChild(none);
    sheet.headers.forEach((h, i) => {
      const o = document.createElement('option');
      o.value = String(i);
      o.textContent = h;
      o.selected = bmap[f.name] === i;
      s.appendChild(o);
    });
    s.onchange = () => {
      if (s.value === '') delete bmap[f.name];
      else bmap[f.name] = Number(s.value);
      api.invoke('docfill:settings', { batchMap: { [f.name]: s.value === '' ? '' : sheet.headers[Number(s.value)] } }).then((x) => (st = x));
      renderBatch();
    };
    b.appendChild(s);
    const c = document.createElement('td');
    c.className = 'ex';
    if (bmap[f.name] != null) {
      const v = L.cellValue(f, first[bmap[f.name]]);
      c.textContent = f.kind === 'condition' ? (v ? 'sim' : 'não') : v === '' ? '(vazio)' : L.finalValue(f, v, f.mods, { upper: isUpper(f) });
    } else c.textContent = f.kind === 'condition' ? (values[f.name] ? 'sim' : 'não') : values[f.name] ? `(formulário) ${values[f.name]}` : '';
    c.title = c.textContent;
    tr.append(a, b, c);
    tb.appendChild(tr);
  }
  const list = batchList();
  const okTpl = tplInfo.filter((t) => !t.error);
  const total = list.length * okTpl.length;
  const prev = $('bPrev');
  prev.innerHTML = '';
  const head = document.createElement('div');
  head.textContent = list.length
    ? `${list.length} linha(s) com dados × ${okTpl.length} modelo(s) = ${total} documento(s)${st.settings.format === 'both' ? ' em Word e PDF' : st.settings.format === 'pdf' ? ' em PDF' : ''}. Primeiros nomes:`
    : 'Nenhuma linha com dados nas colunas ligadas.';
  prev.appendChild(head);
  if (list.length && okTpl.length) {
    const ol = document.createElement('ol');
    const tname = (st.templates.find((x) => x.id === okTpl[0].id) || okTpl[0]).name;
    for (const item of list.slice(0, 5)) {
      const li = document.createElement('li');
      li.textContent = `${L.fileName(st.settings.pattern, tname, L.buildData(fields, item.values, st.settings.upper))}.docx  (linha ${item.row})`;
      ol.appendChild(li);
    }
    prev.appendChild(ol);
    const bad = [];
    for (const item of list) {
      for (const f of fields.filter((x) => x.kind === 'value' && ['cpf', 'cnpj'].includes(x.type))) {
        if (L.problem(f.type, item.values[f.name])) bad.push(`linha ${item.row}: ${L.humanize(f.group ? f.base : f.name)} inválido`);
      }
    }
    const pattern = st.settings.pattern || '';
    const repeats = !/\{\{/.test(pattern) && list.length > 1;
    if (bad.length || repeats) {
      const w = document.createElement('div');
      w.className = 'warn';
      w.textContent = [
        bad.length ? `Atenção: ${bad.slice(0, 4).join('; ')}${bad.length > 4 ? ` e mais ${bad.length - 4}` : ''}.` : '',
        repeats ? 'Dica: ponha um {{campo}} no nome do arquivo (rodapé) para cada documento ter um nome diferente; senão saem "(2)", "(3)"…' : ''
      ].filter(Boolean).join(' ');
      prev.appendChild(w);
    }
  }
  $('bGo').disabled = !total;
  $('bGo').textContent = total ? `Gerar ${total} documento(s)` : 'Gerar';
}

$('batchBtn').onclick = openBatch;
$('bClose').onclick = () => ($('batch').hidden = true);
$('bPick').onclick = async () => loadSheet(await api.invoke('docfill:sheet-pick'));
$('bSheet').onchange = async () => loadSheet(await api.invoke('docfill:sheet-open', sheet.file, $('bSheet').value));
$('bSub').onchange = async () => (st = await api.invoke('docfill:settings', { batchSubfolder: $('bSub').checked }));
$('batch').addEventListener('dragover', (e) => e.preventDefault());
$('batch').addEventListener('drop', async (e) => {
  e.preventDefault();
  e.stopPropagation();
  const payload = await DropCollect.collect(e.dataTransfer);
  if (payload.paths[0]) loadSheet(await api.invoke('docfill:sheet-open', payload.paths[0]));
  else toast('Escolha a planilha pelo botão (o arquivo solto não tem caminho)', true);
});
$('bGo').onclick = async () => {
  const list = batchList();
  if (!list.length) return;
  $('bGo').disabled = true;
  $('bProgress').textContent = 'Começando…';
  try {
    const r = await api.invoke('docfill:batch', { ids: selected, rows: list, subfolder: $('bSub').checked });
    $('bProgress').textContent = `${r.files.length} arquivo(s) em ${r.outDir}`;
    if (r.errors.length) toast(r.errors.slice(0, 5).join(' · ') + (r.errors.length > 5 ? ` (+${r.errors.length - 5})` : ''), true);
    else toast(`${r.files.length} arquivo(s) gerado(s)${r.pdfEngine === 'html' ? ' (PDF aproximado)' : ''}`);
  } catch (e) {
    toast('Não deu para gerar o lote: ' + e.message, true);
  } finally {
    $('bGo').disabled = false;
  }
};
api.on('docfill:progress', (p) => {
  $('bProgress').textContent = p.phase === 'pdf' ? `Convertendo ${p.total} arquivo(s) para PDF…` : `Gerando ${p.done} de ${p.total}…`;
});

async function showPdfEngine() {
  const e = await api.invoke('docfill:pdf-engine');
  const el = $('pdfEngine');
  el.textContent = e.engine === 'html' ? 'Sem Word nem LibreOffice neste computador: o PDF sai aproximado (texto e estrutura).' : `PDF feito pelo ${e.label}: fica igual ao documento.`;
  el.className = 'small ' + (e.engine === 'html' ? 'warn' : 'ok');
}
$('gear').addEventListener('click', showPdfEngine);

(async () => {
  st = await api.invoke('docfill:get');
  renderSettings();
  values = { ...(st.last.values || {}) };
  selected = (st.last.selected || []).filter((id) => st.templates.some((t) => t.id === id));
  await loadFields();
  CaniveteTip.show('docfill', 'Solte seus modelos <b>.docx</b> com <b>{{campos}}</b> aqui. O que você digitar fica guardado, e cada bloco pode virar uma <b>ficha</b> para usar de novo.');
})();
