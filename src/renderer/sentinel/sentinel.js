'use strict';
// Janela de uma Sentinela: desenha a moldura e a etiqueta, captura a tela (ou a janela) e compara.
const api = window.canivete;
const id = new URLSearchParams(location.search).get('id');
const $ = (x) => document.getElementById(x);
const BORDER = 3;
const TAG_H = 26;

const video = $('video');
const canvas = $('canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const detector = SentinelLogic.createDetector();

let cfg = null;
let stream = null;
let streamId = null;
let timer = null;
let extra = ''; // aviso temporário na etiqueta (ex.: mouse em cima da área)
let tipText = ''; // dica de primeiro uso (fica na etiqueta, fora da área vigiada)
let captureError = false;
let loop = 0; // garante um único ciclo de verificação rodando
let warmupUntil = 0; // espera a tela "assentar" antes de pegar a referência
const WARMUP_MS = 1500;
const warmup = () => (warmupUntil = Date.now() + WARMUP_MS);

/* ---------- desenho ---------- */

function hhmm(iso) {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function statusText() {
  if (cfg.status === 'marking') return 'marque a área na janela da página';
  if (cfg.status === 'watching' && cfg.keepAliveMsg) return cfg.keepAliveMsg;
  if (cfg.kind === 'page' && cfg.status === 'watching') {
    if (cfg.pageState) return cfg.pageState;
    if (tipText) return tipText;
    const last = cfg.alertedAt ? ` · mudou às ${hhmm(cfg.alertedAt)}` : '';
    return `vigiando ${cfg.pageHost || 'a página'} em 2º plano${last}`;
  }
  if (tipText && cfg.status === 'watching') return tipText; // o aviso sempre tem prioridade sobre a dica
  if (captureError) return 'não consegui capturar a tela';
  switch (cfg.status) {
    case 'paused':
      return 'pausada';
    case 'closed':
      return 'janela fechada';
    case 'alerted':
      return `⚠ ${cfg.settings.mode === 'still' ? 'parou' : 'mudou'} às ${hhmm(cfg.alertedAt)}`;
    case 'watching': {
      if (extra) return extra;
      const last = cfg.alertedAt ? ` · mudou às ${hhmm(cfg.alertedAt)}` : '';
      if (cfg.settings.mode === 'still') return (detector.moving ? 'mudando… espero parar' : 'esperando mudar e parar') + last;
      return `vigiando · a cada ${cfg.settings.interval}s${last}`;
    }
    default:
      return '';
  }
}

function render() {
  if (!cfg) return;
  document.body.className = `${cfg.status} tag-${cfg.tagPos}${cfg.kind === 'page' ? ' page' : ''}`;
  $('view').hidden = cfg.kind !== 'page';
  const frame = $('frame');
  frame.style.width = cfg.region.width + BORDER * 2 + 'px';
  frame.style.height = cfg.region.height + BORDER * 2 + 'px';
  const tag = $('tag');
  if (cfg.tagPos === 'below') {
    frame.style.top = '0px';
    tag.style.top = cfg.region.height + BORDER * 2 + 'px';
  } else {
    frame.style.top = TAG_H + 'px';
    tag.style.top = '0px';
  }
  $('name').textContent = cfg.name;
  $('status').textContent = statusText();
  const running = cfg.status === 'watching' || cfg.status === 'waiting';
  $('toggle').textContent = running ? '❚❚' : '▶';
  $('toggle').title = running ? 'Pausar' : cfg.status === 'alerted' ? 'Continuar vigiando (nova referência)' : 'Continuar';
  $('toggle').disabled = cfg.status === 'closed' || cfg.status === 'marking';
}

/* ---------- captura ---------- */

async function ensureStream() {
  if (!cfg.sourceId) {
    captureError = true;
    return false;
  }
  if (stream && streamId === cfg.sourceId) return true;
  stopStream();
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: cfg.sourceId, maxFrameRate: 4 } }
    });
    streamId = cfg.sourceId;
    video.srcObject = stream;
    await video.play();
    warmup(); // os primeiros quadros podem ser antigos
    captureError = false;
    return true;
  } catch (e) {
    console.warn('Sentinela: captura indisponível', e && e.name);
    if (cfg.kind === 'window') {
      // captura só da janela falhou: o processo principal troca para a captura da tela
      api.invoke('sentinel:capture-failed', id);
      stream = null;
      streamId = null;
      return false;
    }
    captureError = true;
    stream = null;
    streamId = null;
    return false;
  }
}

function stopStream() {
  if (stream) for (const t of stream.getTracks()) t.stop();
  stream = null;
  streamId = null;
  video.srcObject = null;
}

/** Recorta a área do quadro capturado, reduz e guarda as cores. */
function grab() {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  const c = cfg.crop;
  const sx = Math.max(0, c.x * vw);
  const sy = Math.max(0, c.y * vh);
  const sw = Math.min(vw - sx, c.w * vw);
  const sh = Math.min(vh - sy, c.h * vh);
  if (sw < 2 || sh < 2) return null;
  const size = SentinelLogic.sampleSize(sw, sh);
  if (canvas.width !== size.width || canvas.height !== size.height) {
    canvas.width = size.width;
    canvas.height = size.height;
  }
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, size.width, size.height);
  return SentinelLogic.toSample(ctx.getImageData(0, 0, size.width, size.height).data);
}

async function check() {
  clearTimeout(timer);
  if (!cfg) return;
  const my = ++loop;
  try {
    // na sentinela de página quem captura é o navegador interno (processo principal)
    if (cfg.status === 'watching' && cfg.kind !== 'page') {
      const can = await api.invoke('sentinel:can-sample', id);
      extra = can.ok ? '' : can.reason === 'cursor' ? 'tire o mouse de cima da área' : '';
      if (can.ok && (await ensureStream())) {
        // logo depois de marcar a área a tela ainda está escurecida pela marcação: não usar como referência
        const sample = Date.now() < warmupUntil ? null : grab();
        if (sample) {
          const r = detector.step(sample, Date.now());
          if (r.alert) {
            await api.invoke('sentinel:alert', id, { changed: r.changed });
            if (cfg.settings.sound) beep();
          }
        }
      }
    }
  } catch (e) {
    console.warn('Sentinela: falha na verificação', e);
  }
  if (my !== loop) return; // outro ciclo começou enquanto este esperava
  render();
  timer = setTimeout(check, (cfg.settings.interval || 2) * 1000);
}

/* ---------- som do aviso (gerado aqui, sem arquivo) ---------- */
let audio = null;
function beep() {
  try {
    audio = audio || new AudioContext();
    const t0 = audio.currentTime;
    [0, 0.22, 0.44].forEach((d, i) => {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = 'sine';
      o.frequency.value = i === 2 ? 1175 : 880;
      g.gain.setValueAtTime(0.0001, t0 + d);
      g.gain.exponentialRampToValueAtTime(0.25, t0 + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.18);
      o.connect(g).connect(audio.destination);
      o.start(t0 + d);
      o.stop(t0 + d + 0.2);
    });
  } catch {
    /* sem áudio */
  }
}

/* ---------- etiqueta: mouse, arrastar, botões ---------- */

const tag = $('tag');
let overTag = false;
document.addEventListener('mousemove', (e) => {
  const r = tag.getBoundingClientRect();
  const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  if (inside !== overTag) {
    overTag = inside;
    api.invoke('sentinel:hover', id, inside);
  }
});
document.addEventListener('mouseleave', () => {
  if (overTag) {
    overTag = false;
    api.invoke('sentinel:hover', id, false);
  }
});
tag.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.target.closest('button')) return;
  tag.setPointerCapture(e.pointerId);
  api.invoke('sentinel:drag-start', id);
});
const endDrag = () => api.invoke('sentinel:drag-end');
tag.addEventListener('pointerup', endDrag);
tag.addEventListener('lostpointercapture', endDrag);

$('toggle').addEventListener('click', () => api.invoke('sentinel:toggle', id));
$('view').addEventListener('click', () => api.invoke('sentinel:view-page', id));
$('gear').addEventListener('click', () => api.invoke('sentinel:open-settings', id));
$('close').addEventListener('click', () => api.invoke('sentinel:remove', id));

/* ---------- mensagens do processo principal ---------- */

api.on('sentinel:config', (c) => {
  if (c.id !== id) return;
  const first = !cfg;
  const sourceChanged = cfg && cfg.sourceId !== c.sourceId;
  // sentinela de página: o aviso vem do processo principal; o som toca aqui
  if (cfg && c.kind === 'page' && c.alertedAt && c.alertedAt !== cfg.alertedAt && c.settings.sound) beep();
  if (c.kind === 'page') stopStream();
  cfg = c;
  // nova referência só quando a área, a janela ou as opções mudaram
  if (c.reset || first) {
    detector.configure({ mode: c.settings.mode, sensitivity: c.settings.sensitivity, stillSeconds: c.settings.stillSeconds });
    warmup();
  }
  if (sourceChanged) stopStream();
  render();
  if (first) {
    api.invoke('tips:should-show', 'sentinel').then((yes) => {
      if (!yes) return;
      tipText = 'dica: arraste por aqui · ⚙️ opções';
      render();
      setTimeout(() => {
        tipText = '';
        render();
        api.invoke('tips:dismiss', 'sentinel');
      }, 9000);
    });
  }
  check();
});
// pede a configuração ao terminar de carregar (caso o primeiro aviso tenha chegado antes de estarmos prontos)
api.invoke('sentinel:hello', id);

api.on('sentinel:flash', () => {
  const f = $('frame');
  f.classList.remove('flash');
  void f.offsetWidth;
  f.classList.add('flash');
});
