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

/** A janela em primeiro plano corresponde à fixação da nota? */
function matchesPin(pin, fg) {
  if (!pin || !fg || fg.minimized) return false;
  if (String(fg.process).toLowerCase() !== String(pin.process).toLowerCase()) return false;
  if (pin.mode === 'title') {
    const m = String(pin.match || '').trim().toLowerCase();
    if (!m) return true;
    return String(fg.title || '').toLowerCase().includes(m);
  }
  return true;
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

module.exports = { friendlyProcess, suggestTitleMatch, isPickable, matchesPin, chooseTarget, lastOccurrence, nextOccurrence, isDue, parseTime };
