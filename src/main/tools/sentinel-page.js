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
const { BrowserWindow, WebContentsView, session, screen } = require('electron');
const S = require('../../shared/sentinel-logic');

const PARTITION = 'persist:sentinela';
const BAR_H = 52; // barra de cima da janela de marcar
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

/**
 * @param s sentinela
 * @param opts { url, bounds (onde abrir), onMarkRequest(viewScreenRect), onClose() }
 */
function openMarker(s, opts) {
  closeMarker(s);
  const b = opts.bounds || { width: 1200, height: 820 };
  const area = screen.getDisplayMatching(b.x != null ? b : screen.getPrimaryDisplay().bounds).workArea;
  const width = Math.min(Math.max(b.width || 1200, 640), area.width);
  const height = Math.min(Math.max((b.height || 820) + BAR_H, 480), area.height);
  const win = new BrowserWindow({
    width,
    height,
    x: b.x != null ? Math.max(area.x, Math.min(b.x, area.x + area.width - width)) : undefined,
    y: b.y != null ? Math.max(area.y, Math.min(b.y, area.y + area.height - height)) : undefined,
    title: 'Sentinela de página — marque a área',
    autoHideMenuBar: true,
    backgroundColor: '#1d1f24',
    show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  win.setMenu(null);
  win.setAlwaysOnTop(true, 'floating');
  win.loadFile(path.join(__dirname, '..', '..', 'renderer', 'sentinel-page', 'index.html'), { query: { id: s.id } });

  const view = new WebContentsView({ webPreferences: { session: pageSession(), backgroundThrottling: false } });
  win.contentView.addChildView(view);
  const fit = () => {
    const [w, h] = win.getContentSize();
    view.setBounds({ x: 0, y: BAR_H, width: w, height: Math.max(0, h - BAR_H) });
  };
  fit();
  win.on('resize', fit);
  view.webContents.setAudioMuted(true);
  view.webContents.setWindowOpenHandler(({ url }) => {
    view.webContents.loadURL(url); // links que abririam outra janela abrem aqui mesmo
    return { action: 'deny' };
  });
  view.webContents.loadURL(opts.url).catch(() => {});
  const sendUrl = () => {
    if (!win.isDestroyed()) win.webContents.send('sentinel-page:url', view.webContents.getURL());
  };
  view.webContents.on('did-navigate', sendUrl);
  view.webContents.on('did-navigate-in-page', sendUrl);

  win.once('ready-to-show', () => {
    win.show();
    sendUrl();
  });
  win.on('closed', () => {
    if (s.marker && s.marker.win === win) s.marker = null;
    if (opts.onClose) opts.onClose();
  });
  s.marker = { win, view };
  return s.marker;
}

/** Retângulo da página (área do site, sem a barra) na tela, para a sobreposição de marcar. */
function viewScreenRect(s) {
  if (!s.marker || s.marker.win.isDestroyed()) return null;
  const cb = s.marker.win.getContentBounds();
  const vb = s.marker.view.getBounds();
  return { x: cb.x + vb.x, y: cb.y + vb.y, width: vb.width, height: vb.height };
}

/** Converte a área marcada (na tela) para coordenadas da página e guarda endereço, tamanho e rolagem. */
async function captureMark(s, screenRect) {
  const vr = viewScreenRect(s);
  if (!vr) return null;
  const wc = s.marker.view.webContents;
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
  if (s.marker && !s.marker.win.isDestroyed()) s.marker.view.webContents.reload();
}

function closeMarker(s) {
  if (s.marker && !s.marker.win.isDestroyed()) s.marker.win.destroy();
  s.marker = null;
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

module.exports = { openMarker, viewScreenRect, captureMark, reloadMarker, closeMarker, startMonitor, resetMonitor, stopMonitor, PARTITION };
