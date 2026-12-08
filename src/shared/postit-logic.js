'use strict';
/** Regras puras do Post-it (sem Electron), testáveis com node --test. */

const FRIENDLY = {
  chrome: 'Chrome',
  msedge: 'Edge',
  firefox: 'Firefox',
  opera: 'Opera',
  brave: 'Brave',
  excel: 'Excel',
  winword: 'Word',
  powerpnt: 'PowerPoint',
  outlook: 'Outlook',
  olk: 'Outlook',
  onenote: 'OneNote',
  code: 'VS Code',
  cursor: 'Cursor',
  explorer: 'Explorador de Arquivos',
  notepad: 'Bloco de Notas',
  whatsapp: 'WhatsApp',
  'whatsapp.root': 'WhatsApp',
  telegram: 'Telegram',
  teams: 'Teams',
  'ms-teams': 'Teams',
  discord: 'Discord',
  spotify: 'Spotify',
  acrord32: 'Acrobat Reader',
  acrobat: 'Acrobat',
  photoshop: 'Photoshop',
  applicationframehost: 'App da Microsoft Store'
};

function friendlyProcess(proc) {
  const p = String(proc || '').toLowerCase().replace(/\.exe$/, '');
  if (FRIENDLY[p]) return FRIENDLY[p];
  return p ? p.charAt(0).toUpperCase() + p.slice(1) : 'Programa';
}

/**
 * Sugere o trecho do título que identifica a janela/site/arquivo.
 * "WhatsApp - Google Chrome" → "WhatsApp"; "orcamento.xlsx - Excel" → "orcamento.xlsx";
 * "(3) Caixa de entrada - Gmail - Google Chrome" → "Caixa de entrada - Gmail".
 */
function suggestTitleMatch(title) {
  let t = String(title || '').trim();
  t = t.replace(/^\(\d+\)\s*/, ''); // contador de notificações
  t = t.replace(/^[●•*]\s*/, ''); // marcador de "não salvo"
  const seps = [' - ', ' — ', ' – ', ' | '];
  for (const sep of seps) {
    const i = t.lastIndexOf(sep);
    if (i > 0) {
      t = t.slice(0, i);
      break;
    }
  }
  // navegadores com perfil: "... - Pessoal - Microsoft Edge" já cortado acima; remove "e mais N páginas"
  t = t.replace(/\s+e mais \d+ páginas?$/i, '').replace(/\s+and \d+ more pages?$/i, '');
  return t.trim();
}

/** Janelas que não fazem sentido como alvo (barra de tarefas, área de trabalho, menu Iniciar, o próprio app). */
function isPickable(fg, ownPid) {
  if (!fg || !fg.process) return false;
  if (fg.pid === ownPid) return false;
  const skipClasses = ['Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Progman', 'WorkerW', 'Windows.UI.Core.CoreWindow', 'XamlExplorerHostIslandWindow', 'TopLevelWindowForOverflowXamlIsland', 'NotifyIconOverflowWindow'];
  if (skipClasses.includes(fg.className)) return false;
  if (['searchhost', 'startmenuexperiencehost', 'shellexperiencehost', 'lockapp', 'searchapp'].includes(fg.process)) return false;
  if (!String(fg.title || '').trim()) return false;
  return true;
}

const BROWSERS = new Set(['chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi', 'arc', 'zen', 'librewolf', 'waterfox', 'chromium', 'yandex']);

/** Que tipo de janela é: navegador (tem endereço), pasta (tem caminho) ou programa comum. */
function windowKind(w) {
  if (!w) return 'app';
  if (BROWSERS.has(String(w.process).toLowerCase())) return 'browser';
  if (w.className === 'CabinetWClass') return 'folder';
  return 'app';
}

/**
 * Endereço digitado/lido da barra do navegador → { host, page }.
 * "youtube.com/watch?v=1" → host "youtube.com", page "youtube.com/watch?v=1".
 * Ignora http/https, "www." e o "#..." do fim; devolve null se não parecer um endereço.
 */
function parseUrl(raw) {
  let s = String(raw || '').trim();
  if (!s || /\s/.test(s)) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    if (!/^(localhost|[\w-]+(\.[\w-]+)+|\d{1,3}(\.\d{1,3}){3})(:\d+)?([/?#]|$)/i.test(s)) return null;
    s = 'https://' + s;
  }
  try {
    const u = new URL(s);
    if (!['http:', 'https:', 'file:'].includes(u.protocol)) return null;
    const host = u.host.toLowerCase().replace(/^www\./, '');
    let pathName = u.pathname.replace(/\/+$/, '');
    const page = (host + pathName + u.search).toLowerCase();
    return { host, page };
  } catch {
    return null;
  }
}

/** "file:///C:/Users/Gui/Downloads" → "C:\\Users\\Gui\\Downloads" */
function fileUrlToPath(url) {
  const s = String(url || '');
  if (!/^file:\/\//i.test(s)) return '';
  try {
    let rest = decodeURIComponent(s.replace(/^file:\/\//i, ''));
    if (/^\/[a-z]:/i.test(rest)) rest = rest.slice(1); // /C:/... → C:/...
    else if (!/^[a-z]:/i.test(rest)) rest = '//' + rest; // file://servidor/pasta → \\servidor\pasta
    return rest.replace(/\//g, '\\').replace(/\\+$/, '');
  } catch {
    return '';
  }
}

const normPath = (p) => String(p || '').replace(/[\\/]+$/, '').toLowerCase();

/**
 * Padrão de endereço escrito pelo usuário → forma comparável.
 * "https://www.YouTube.com/" → "youtube.com"; "youtube.com/watch?v=1#t=3" → "youtube.com/watch?v=1".
 */
function normalizeAddress(raw) {
  let s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^www\./, '').replace(/#.*$/, '').replace(/\/+$/, '');
  return s.replace(/\/+(?=[?])/, ''); // "youtube.com/?x" → "youtube.com?x"
}

/** Endereço da aba bate com o que o usuário escreveu? Só o site = qualquer página dele; endereço completo = só ele. */
function addressMatches(pattern, url) {
  const p = normalizeAddress(pattern);
  const u = parseUrl(url);
  if (!p || !u) return false;
  if (!/[/?]/.test(p)) return u.host === p || u.host.endsWith('.' + p); // só o site (inclui m.youtube.com etc.)
  if (u.page === p) return true;
  // começa igual e continua com outro trecho do mesmo endereço (ex.: &t=30s no fim do vídeo)
  return u.page.startsWith(p) && '/?&'.includes(u.page.charAt(p.length));
}

/** Pasta da aba bate com o caminho escrito? (só aquela pasta) */
function folderMatches(pattern, folder) {
  const p = normPath(pattern);
  return !!p && !!folder && normPath(folder) === p;
}

/** Fallback quando o endereço não pôde ser lido: compara pelo título. */
function titleHas(w, match) {
  const m = String(match || '').trim().toLowerCase();
  return !!m && String(w.title || '').toLowerCase().includes(m);
}

/**
 * A janela corresponde à fixação da nota?
 * Modos: program (qualquer janela do programa), title (título da janela contém),
 * address (endereço da aba do navegador, ou caminho da pasta no Explorador).
 */
function matchesPin(pin, w) {
  if (!pin || !w || w.minimized) return false;
  if (String(w.process).toLowerCase() !== String(pin.process).toLowerCase()) return false;
  switch (pin.mode) {
    case 'title': {
      const m = String(pin.match || '').trim();
      return !m || titleHas(w, m);
    }
    case 'address':
      if (windowKind(w) === 'folder') return folderMatches(pin.address, w.folder);
      return addressMatches(pin.address, w.url);
    default:
      return true;
  }
}

/** Monta a fixação a partir da janela escolhida. O padrão continua sendo o programa inteiro. */
function buildPin(w, noteWidth) {
  const kind = windowKind(w);
  const u = kind === 'browser' ? parseUrl(w.url) : null;
  const folder = kind === 'folder' ? w.folder || '' : '';
  const store = w.process === 'applicationframehost';
  return {
    process: w.process,
    kind,
    mode: store ? 'title' : 'program',
    match: store ? w.title : suggestTitleMatch(w.title),
    sampleTitle: w.title,
    // sugestão para o modo "Pelo endereço": o site (ou a pasta); a página completa fica guardada para um clique
    address: u ? u.host : folder,
    capturedPage: u ? u.page : '',
    offsetX: Math.max(8, w.bounds.width - noteWidth - 24),
    offsetY: 56
  };
}

/**
 * Entre as janelas abertas, qual a nota fixada deve acompanhar?
 * Some só se nenhuma janela compatível estiver aberta e não minimizada.
 * Com várias compatíveis (ex.: duas janelas do Chrome): a que está em uso; senão a que ela já
 * estava acompanhando; senão a mais à frente (a lista vem em ordem de empilhamento).
 */
function chooseTarget(pin, windows, foreground, lastHwnd) {
  if (!pin || !Array.isArray(windows)) return null;
  const candidates = windows.filter((w) => matchesPin(pin, w));
  if (!candidates.length) return null;
  if (foreground) {
    const fg = candidates.find((w) => w.hwnd === foreground.hwnd);
    if (fg) return fg;
  }
  if (lastHwnd) {
    const last = candidates.find((w) => w.hwnd === lastHwnd);
    if (last) return last;
  }
  return candidates[0];
}

/**
 * A nota fixada está coberta por outra janela que ficou na frente da janela dela?
 * `windows` vem em ordem de empilhamento (a primeira é a mais à frente).
 * Janelas "sempre por cima" e camadas transparentes não contam.
 */
function isCovered(noteRect, target, windows) {
  if (!noteRect || !target || !Array.isArray(windows)) return false;
  const idx = windows.findIndex((w) => w.hwnd === target.hwnd);
  if (idx <= 0) return false;
  for (let i = 0; i < idx; i++) {
    const w = windows[i];
    if (w.minimized || w.topmost || w.clickThrough || !w.bounds) continue;
    const ix = Math.min(noteRect.x + noteRect.width, w.bounds.x + w.bounds.width) - Math.max(noteRect.x, w.bounds.x);
    const iy = Math.min(noteRect.y + noteRect.height, w.bounds.y + w.bounds.height) - Math.max(noteRect.y, w.bounds.y);
    if (ix > 12 && iy > 12) return true; // encostar na borda não conta
  }
  return false;
}

/* ---------------- Marca-texto ---------------- */

const HIGHLIGHTS = [
  { id: 'amarelo', label: 'Amarelo', color: '#ffe14d' },
  { id: 'verde', label: 'Verde', color: '#8ef06b' },
  { id: 'azul', label: 'Azul', color: '#7cc8ff' },
  { id: 'rosa', label: 'Rosa', color: '#ff8fc8' },
  { id: 'laranja', label: 'Laranja', color: '#ffa94d' },
  { id: 'lilas', label: 'Lilás', color: '#c4a1ff' }
];

function rgb(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Distância entre duas cores (0 = iguais). */
function colorDistance(a, b) {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

/** Cor do marca-texto que aparece bem sobre a cor da nota (evita amarelo em nota amarela). */
function pickHighlight(noteColor, preferred) {
  const ok = (c) => colorDistance(c, noteColor) > 110;
  if (preferred && ok(preferred)) return preferred;
  const best = HIGHLIGHTS.find((h) => ok(h.color));
  return best ? best.color : HIGHLIGHTS[1].color;
}

/* ---------------- Lembrete por horário ---------------- */

function parseTime(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  if (!m) return null;
  const h = +m[1];
  const min = +m[2];
  if (h > 23 || min > 59) return null;
  return { h, min };
}

/** Última ocorrência agendada que já passou (ou null). */
function lastOccurrence(schedule, now = new Date()) {
  if (!schedule) return null;
  const t = parseTime(schedule.time);
  if (!t) return null;
  if (schedule.repeat === 'once') {
    if (!schedule.date) return null;
    const [y, mo, d] = schedule.date.split('-').map(Number);
    const occ = new Date(y, mo - 1, d, t.h, t.min, 0, 0);
    return occ <= now ? occ : null;
  }
  const occ = new Date(now.getFullYear(), now.getMonth(), now.getDate(), t.h, t.min, 0, 0);
  if (occ > now) occ.setDate(occ.getDate() - 1);
  if (schedule.repeat === 'weekdays') {
    while (occ.getDay() === 0 || occ.getDay() === 6) occ.setDate(occ.getDate() - 1);
  }
  return occ;
}

/** Próxima ocorrência futura (para mostrar "aparece às ..."). */
function nextOccurrence(schedule, now = new Date()) {
  if (!schedule) return null;
  const t = parseTime(schedule.time);
  if (!t) return null;
  if (schedule.repeat === 'once') {
    if (!schedule.date) return null;
    const [y, mo, d] = schedule.date.split('-').map(Number);
    const occ = new Date(y, mo - 1, d, t.h, t.min, 0, 0);
    return occ > now ? occ : null;
  }
  const occ = new Date(now.getFullYear(), now.getMonth(), now.getDate(), t.h, t.min, 0, 0);
  if (occ <= now) occ.setDate(occ.getDate() + 1);
  if (schedule.repeat === 'weekdays') {
    while (occ.getDay() === 0 || occ.getDay() === 6) occ.setDate(occ.getDate() + 1);
  }
  return occ;
}

/** Hora de mostrar? (passou uma ocorrência que ainda não disparou) */
function isDue(schedule, now = new Date()) {
  const occ = lastOccurrence(schedule, now);
  if (!occ) return false;
  const fired = schedule.lastFired ? new Date(schedule.lastFired) : null;
  return !fired || fired < occ;
}

module.exports = { HIGHLIGHTS, colorDistance, pickHighlight, friendlyProcess, suggestTitleMatch, isPickable, matchesPin, chooseTarget, windowKind, parseUrl, fileUrlToPath, buildPin, normalizeAddress, addressMatches, isCovered, lastOccurrence, nextOccurrence, isDue, parseTime };
