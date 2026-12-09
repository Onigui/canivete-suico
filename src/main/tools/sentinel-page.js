'use strict';
/**
 * Sentinela de página: vigia uma área de um SITE num navegador interno invisível.
 * Funciona com a aba do usuário em segundo plano, fechada ou com o navegador minimizado
 * (o navegador do usuário para de desenhar abas escondidas; o nosso desenha sempre).
 *
 * 1) openMarker: abre o site numa janela nossa, com uma barra "Marcar a área".
 *    Login feito ali fica salvo (sessão própria e persistente da Sentinela).
 * 2) startMonitor: carrega a página numa janela invisível do mesmo tamanho e compara a área marcada.
 */
const path = require('path');
const { BrowserWindow, session, screen } = require('electron');
const S = require('../../shared/sentinel-logic');

const PARTITION = 'persist:sentinela';
const BAR_H = 52; // barra flutuante da janela de marcar
const WARMUP_MS = 3000; // espera a página "assentar" depois de carregar

let sessionReady = false;

/** Sessão própria da Sentinela: guarda logins, nega permissões (notificações, câmera...) e se identifica como Chrome. */
function pageSession() {
  const ses = session.fromPartition(PARTITION);
  if (!sessionReady) {
    sessionReady = true;
    ses.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'fullscreen'));
    // alguns sites (ex.: login do Google) recusam navegadores que se identificam como "Electron"
    ses.setUserAgent(ses.getUserAgent().replace(/\s?Electron\/\S+/, '').replace(/\s?canivete-suico\/\S+/i, ''));
  }
  return ses;
}

/* ---------------- janela para marcar a área na página ---------------- */

const BAR_W = 640;

/**
 * Abre o SITE direto numa janela comum (sem nada embutido, que no Windows pode ficar preto)
 * e uma barra pequena flutuando no topo com "Marcar a área / Recarregar / Cancelar".
 * @param s sentinela
 * @param opts { url, bounds (onde abrir), onClose() }
 */
function openMarker(s, opts) {
  closeMarker(s);
  const b = opts.bounds || { width: 1200, height: 820 };
  const area = screen.getDisplayMatching(b.x != null ? b : screen.getPrimaryDisplay().bounds).workArea;
  const width = Math.min(Math.max(b.width || 1200, 700), area.width);
  const height = Math.min(Math.max(b.height || 820, 480), area.height);
  const host = (() => {
    try {
      return new URL(opts.url).host;
    } catch {
      return '';
    }
  })();
  const pageWin = new BrowserWindow({
    width,
    height,
    x: b.x != null ? Math.max(area.x, Math.min(b.x, area.x + area.width - width)) : undefined,
    y: b.y != null ? Math.max(area.y, Math.min(b.y, area.y + area.height - height)) : undefined,
    title: `Sentinela de página — ${host || 'marque a área'}`,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    show: false,
    webPreferences: { session: pageSession(), backgroundThrottling: false, contextIsolation: true, sandbox: true }
  });
  pageWin.setMenu(null);
  const wc = pageWin.webContents;
  wc.setAudioMuted(true);
  wc.setWindowOpenHandler(({ url }) => {
    wc.loadURL(url); // links que abririam outra janela abrem aqui mesmo
    return { action: 'deny' };
  });
  wc.on('page-title-updated', (e) => e.preventDefault()); // mantém o título da Sentinela
  wc.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') closeMarker(s); // saída de emergência
  });

  // barra flutuante (fica por cima da página e acompanha a janela)
  const bar = new BrowserWindow({
    width: BAR_W,
    height: BAR_H,
    parent: pageWin,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: true,
    show: false,
    backgroundColor: '#1d1f24',
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  bar.loadFile(path.join(__dirname, '..', '..', 'renderer', 'sentinel-page', 'index.html'), { query: { id: s.id } });
  const placeBar = () => {
    if (pageWin.isDestroyed() || bar.isDestroyed()) return;
    const cb = pageWin.getContentBounds();
    const w = Math.min(BAR_W, cb.width - 16);
    bar.setBounds({ x: Math.round(cb.x + (cb.width - w) / 2), y: cb.y + 8, width: w, height: BAR_H });
  };
  pageWin.on('move', placeBar);
  pageWin.on('resize', placeBar);
  pageWin.on('minimize', () => !bar.isDestroyed() && bar.hide());
  pageWin.on('restore', () => {
    placeBar();
    if (!bar.isDestroyed()) bar.showInactive();
  });

  const sendUrl = () => {
    if (!bar.isDestroyed()) bar.webContents.send('sentinel-page:url', wc.getURL());
  };
  wc.on('did-navigate', sendUrl);
  wc.on('did-navigate-in-page', sendUrl);
  wc.on('did-fail-load', (_e, code, desc, url, isMain) => {
    if (isMain && code !== -3 && !bar.isDestroyed()) bar.webContents.send('sentinel-page:url', `Não consegui abrir: ${url} (${desc})`);
  });

  pageWin.once('ready-to-show', () => {
    pageWin.show();
    placeBar();
  });
  bar.once('ready-to-show', () => {
    placeBar();
    bar.showInactive();
    sendUrl();
  });
  // se a página demorar para "ficar pronta", mostra a janela assim mesmo
  setTimeout(() => {
    if (!pageWin.isDestroyed() && !pageWin.isVisible()) {
      pageWin.show();
      placeBar();
    }
  }, 2500);
  pageWin.on('closed', () => {
    if (!bar.isDestroyed()) bar.destroy();
    if (s.marker && s.marker.win === pageWin) s.marker = null;
    if (opts.onClose) opts.onClose();
  });
  wc.loadURL(opts.url).catch(() => {});
  s.marker = { win: pageWin, bar };
  return s.marker;
}

/** Retângulo da página na tela (área do site), para a sobreposição de marcar. */
function viewScreenRect(s) {
  if (!s.marker || s.marker.win.isDestroyed()) return null;
  return s.marker.win.getContentBounds();
}

/** Converte a área marcada (na tela) para coordenadas da página e guarda endereço, tamanho e rolagem. */
async function captureMark(s, screenRect) {
  const vr = viewScreenRect(s);
  if (!vr) return null;
  const wc = s.marker.win.webContents;
  let scroll = [0, 0];
  try {
    scroll = await wc.executeJavaScript('[window.scrollX, window.scrollY]');
  } catch {
    /* página sem acesso a script: assume topo */
  }
  const rect = {
    x: Math.max(0, Math.round(screenRect.x - vr.x)),
    y: Math.max(0, Math.round(screenRect.y - vr.y)),
    width: Math.round(Math.min(screenRect.width, vr.width)),
    height: Math.round(Math.min(screenRect.height, vr.height))
  };
  return { url: wc.getURL(), width: vr.width, height: vr.height, rect, scrollX: scroll[0] || 0, scrollY: scroll[1] || 0 };
}

function reloadMarker(s) {
  if (s.marker && !s.marker.win.isDestroyed()) s.marker.win.webContents.reload();
}

/** Esconde a barra enquanto o usuário marca a área (para ela não atrapalhar). */
function setBarVisible(s, v) {
  if (!s.marker || s.marker.bar.isDestroyed()) return;
  if (v) s.marker.bar.showInactive();
  else s.marker.bar.hide();
}

function closeMarker(s) {
  const m = s.marker;
  s.marker = null;
  if (m && !m.win.isDestroyed()) m.win.destroy();
  if (m && m.bar && !m.bar.isDestroyed()) m.bar.destroy();
}

/* ---------------- vigilância invisível ---------------- */

/**
 * @param s sentinela com s.page = { url, width, height, rect, scrollX, scrollY }
 * @param hooks { onAlert(changed), onState(text) }
 */
function startMonitor(s, hooks) {
  stopMonitor(s);
  const p = s.page;
  const win = new BrowserWindow({
    show: false,
    width: p.width,
    height: p.height,
    useContentSize: true,
    webPreferences: { session: pageSession(), offscreen: true, backgroundThrottling: false }
  });
  win.webContents.setFrameRate(4);
  win.webContents.setAudioMuted(true);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const mon = { win, detector: S.createDetector(s.settings), timer: null, reloadTimer: null, readyAt: Infinity, loop: 0 };
  s.monitor = mon;

  const scrollBack = async () => {
    if (!p.scrollX && !p.scrollY) return;
    for (let i = 0; i < 6; i++) {
      try {
        const [x, y] = await win.webContents.executeJavaScript(`window.scrollTo(${p.scrollX}, ${p.scrollY}); [scrollX, scrollY]`);
        if (Math.abs(x - p.scrollX) < 2 && Math.abs(y - p.scrollY) < 2) return;
      } catch {
        return;
      }
      await new Promise((r) => setTimeout(r, 700));
    }
  };
  win.webContents.on('did-finish-load', async () => {
    mon.readyAt = Date.now() + WARMUP_MS;
    hooks.onState('carregando a página…');
    await scrollBack();
  });
  win.webContents.on('did-fail-load', (_e, code, desc, _url, isMain) => {
    if (isMain && code !== -3) hooks.onState('não consegui abrir a página');
  });
  win.loadURL(p.url).catch(() => {});

  const minutes = s.settings.reloadMinutes || 0;
  if (minutes > 0) mon.reloadTimer = setInterval(() => !win.isDestroyed() && win.webContents.reload(), minutes * 60000);

  const tick = async () => {
    const my = ++mon.loop;
    try {
      if (s.status === 'watching' && Date.now() >= mon.readyAt && !win.isDestroyed()) {
        const sample = await grab(win, p.rect);
        if (sample) {
          hooks.onState('');
          const r = mon.detector.step(sample, Date.now());
          if (r.alert) hooks.onAlert(r.changed);
        }
      }
    } catch {
      /* página ocupada: tenta na próxima */
    }
    if (my === mon.loop && s.monitor === mon) mon.timer = setTimeout(tick, (s.settings.interval || 2) * 1000);
  };
  mon.timer = setTimeout(tick, 1000);
  return mon;
}

/** Tira "foto" só da área marcada, reduz e devolve as cores (mesmo formato da Sentinela de tela). */
async function grab(win, rect) {
  const img = await win.webContents.capturePage({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
  if (img.isEmpty()) return null;
  const size = S.sampleSize(rect.width, rect.height);
  const small = img.resize({ width: size.width, height: size.height });
  const bgra = small.toBitmap(); // B, G, R, A por ponto
  const { width, height } = small.getSize();
  const out = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; i < width * height * 4; i += 4, j += 3) {
    out[j] = bgra[i + 2];
    out[j + 1] = bgra[i + 1];
    out[j + 2] = bgra[i];
  }
  return out;
}

/** Nova referência (depois de ▶ continuar ou mudar as opções). */
function resetMonitor(s) {
  if (!s.monitor) return;
  s.monitor.detector.configure(s.settings);
  s.monitor.readyAt = Math.min(s.monitor.readyAt, Date.now() + 1000);
}

function stopMonitor(s) {
  const m = s.monitor;
  if (!m) return;
  clearTimeout(m.timer);
  clearInterval(m.reloadTimer);
  m.loop++;
  if (!m.win.isDestroyed()) m.win.destroy();
  s.monitor = null;
}

module.exports = { openMarker, viewScreenRect, captureMark, reloadMarker, closeMarker, setBarVisible, startMonitor, resetMonitor, stopMonitor, PARTITION };
