'use strict';
// Gera as capturas de tela da Microsoft Store (1920x1080) com as ferramentas abertas sobre uma área de trabalho.
// Uso: xvfb-run -s "-screen 0 1920x1080x24" electron --no-sandbox scripts/store-screenshots.js  → loja/prints/*.png
const { app, BrowserWindow, ipcMain, desktopCapturer } = require('electron');
const fs = require('fs');
const path = require('path');
require('../src/main/main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const invoke = (ch, ...a) => ipcMain._invokeHandlers.get(ch)({}, ...a);
const OUT = path.join(__dirname, '..', 'loja', 'prints');
const FX = path.join(__dirname, '..', 'test', 'fixtures');
fs.mkdirSync(OUT, { recursive: true });

const DESK = `<body style="margin:0;height:100vh;overflow:hidden;font-family:'Segoe UI',sans-serif;
  background:radial-gradient(circle at 75% 30%,#3a6fd8 0%,#22408f 40%,#141f45 100%)">
  <div id="app" style="position:absolute;left:330px;top:90px;width:1060px;height:760px;background:#fff;border-radius:8px;box-shadow:0 20px 60px rgba(0,0,0,.45);overflow:hidden">
    <div style="height:38px;background:#f3f3f3;border-bottom:1px solid #ddd;display:flex;align-items:center;padding:0 14px;font-size:13px;color:#333">Orçamento 2027 — Planilha</div>
    <div style="padding:18px 22px;font-size:14px;color:#222">
      <h2 style="margin:0 0 12px;font-weight:600">Orçamento da reforma</h2>
      <table style="border-collapse:collapse;width:100%;font-size:14px">
        <tr style="background:#eef3fb"><th style="text-align:left;padding:8px;border:1px solid #d6dfec">Item</th><th style="text-align:right;padding:8px;border:1px solid #d6dfec">Qtd</th><th style="text-align:right;padding:8px;border:1px solid #d6dfec">Valor</th></tr>
        ${[['Piso porcelanato 60x60', '42 m²', 'R$ 3.150,00'], ['Argamassa AC-III', '18 sacos', 'R$ 486,00'], ['Rodapé', '36 m', 'R$ 612,00'], ['Mão de obra', '1', 'R$ 2.800,00'], ['Pintura', '1', 'R$ 1.350,00'], ['Iluminação LED', '12', 'R$ 720,00']].map((r) => `<tr><td style="padding:8px;border:1px solid #e3e8ef">${r[0]}</td><td style="padding:8px;border:1px solid #e3e8ef;text-align:right">${r[1]}</td><td style="padding:8px;border:1px solid #e3e8ef;text-align:right">${r[2]}</td></tr>`).join('')}
      </table>
      <p style="margin-top:16px;color:#555">Cliente: Maria Souza · CPF 529.982.247-25 · CEP 18600-000</p>
    </div>
  </div>
  <div style="position:absolute;left:0;right:0;bottom:0;height:48px;background:rgba(20,22,30,.92);display:flex;align-items:center;justify-content:center;gap:14px">
    ${['#f25022', '#7fba00', '#00a4ef', '#ffb900', '#8a8f99', '#8a8f99'].map((c) => `<div style="width:30px;height:30px;border-radius:6px;background:${c};opacity:.85"></div>`).join('')}
  </div>
</body>`;

async function shot(name, withLauncher) {
  const launcher = byUrl('/launcher/');
  await wait(900);
  const sunPng = withLauncher ? (await launcher.webContents.capturePage()).toPNG() : null;
  const lb = launcher.getBounds();
  launcher.hide();
  await wait(500);
  const [src] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1920, height: 1080 } });
  launcher.showInactive();
  const file = path.join(OUT, name);
  fs.writeFileSync(file, src.thumbnail.toPNG());
  if (sunPng) {
    const sunFile = path.join(require('os').tmpdir(), 'sun-shot.png');
    fs.writeFileSync(sunFile, sunPng);
    require('child_process').execFileSync('python3', ['-c', `
from PIL import Image
b=Image.open(${JSON.stringify(file)}).convert('RGBA'); s=Image.open(${JSON.stringify(sunFile)}).convert('RGBA')
b.alpha_composite(s,(${lb.x},${lb.y})); b.convert('RGB').save(${JSON.stringify(file)})`]);
  }
  console.log('print', name, src.thumbnail.getSize());
}
const all = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
const byUrl = (part) => all().find((w) => w.webContents.getURL().includes(part));

app.whenReady().then(async () => {
  await wait(2500);
  ipcMain.removeHandler('tips:should-show');
  ipcMain.handle('tips:should-show', () => false); // prints sem as dicas de primeiro uso
  const desk = new BrowserWindow({ x: 0, y: 0, width: 1920, height: 1080, frame: false, show: true, skipTaskbar: true });
  await desk.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(DESK));
  desk.setAlwaysOnTop(false);
  const launcher = byUrl('/launcher/');

  // 1) sol aberto + Post-it + Calculadora
  launcher.setBounds({ x: 1560, y: 330, width: 300, height: 300 });
  const id = (await invoke('postit:new')) || null;
  await wait(800);
  const note = require('../src/main/tools/postit');
  const pw = byUrl('/postit/');
  if (pw) {
    const nid = new URL(pw.webContents.getURL()).searchParams.get('id');
    note.setText(nid, { text: 'Ligar para a Maria às 15h\n✔ Conferir medidas do piso\n✔ Pedir 2 orçamentos de pintura', html: '<b>Ligar para a Maria às 15h</b><br>✔ Conferir medidas do piso<br>✔ Pedir 2 orçamentos de pintura' });
    pw.setBounds({ x: 1100, y: 140, width: 300, height: 220 });
    pw.webContents.reload();
  }
  void id;
  await invoke('tools:open', 'calculator');
  await wait(1200);
  const calc = byUrl('/calculator/');
  if (calc) calc.setBounds({ x: 40, y: 380, width: 470, height: 520 });
  await invoke('launcher:set-expanded', true);
  await shot('1-sol-de-ferramentas.png', true);
  await invoke('launcher:set-expanded', false);
  if (calc) calc.close();
  if (pw) pw.hide();

  // 2) Preenchedor de documentos com um contrato
  await invoke('docfill:add', { paths: [path.join(FX, 'contrato.docx'), path.join(FX, 'recibo.docx')] });
  await invoke('tools:open', 'docfill');
  await wait(1500);
  const df = byUrl('/docfill/');
  df.setBounds({ x: 260, y: 60, width: 1400, height: 900 });
  await df.webContents.executeJavaScript(`(async () => { st = await api.invoke('docfill:get'); selected = st.templates.map(t => t.id); await loadFields();
    const set = (n, v) => { const i = document.getElementById('f_' + n); if (i) { i.value = v; i.dispatchEvent(new Event('input')); } };
    set('contratante_nome', 'Maria Souza'); set('contratante_cpf', '52998224725'); set('contratante_endereco', 'Rua Amando de Barros, 1200');
    set('contratante_bairro', 'Centro'); set('contratante_cidade', 'Botucatu'); set('contratante_estado', 'São Paulo'); set('contratante_cep', '');
    set('contratada_cnpj', '11222333000181'); set('contratada_razao_social', 'Reformas Rápidas Ltda'); set('contratada_cidade', 'Bauru'); set('contratada_estado', 'São Paulo');
    set('valor', '1215000'); set('data_assinatura', '2026-12-17'); set('numero_contrato', '2026/015');
    const p = document.getElementById('pattern'); p.value = '{modelo} - {{contratante_nome}}'; p.dispatchEvent(new Event('input'));
    document.getElementById('outDir').textContent = 'C:\\\\Users\\\\Maria\\\\Documents\\\\Canivete - Documentos'; })()`);
  await wait(800);
  await shot('2-preenchedor-de-documentos.png');
  df.close();

  // 3) Gravador de passo a passo (guia com prints da "planilha")
  await invoke('steps:settings', { countdown: false, mode: 'window' });
  await invoke('steps:start');
  await wait(600);
  const steps = require('../src/main/tools/steps');
  const img = (await desk.webContents.capturePage()).toPNG();
  const dir = path.join(app.getPath('userData'), 'guias', fs.readdirSync(path.join(app.getPath('userData'), 'guias')).sort().pop());
  const ev = (seq, o) => {
    const file = path.join(dir, `passo-00${seq}.png`);
    fs.writeFileSync(file, img);
    steps.onEvent({ t: 'step', seq, kind: 'click', button: 'left', key: '', file, w: 1920, h: 1080, win: [330, 90, 1390, 850], title: 'Orçamento 2027 — Planilha', app: 'Planilha', at: seq * 3000, ...o });
  };
  ev(1, { x: 420, y: 160, el: 'Orçamento da reforma', ct: 'ControlType.Text' });
  ev(2, { x: 1250, y: 230, el: 'Valor', ct: 'ControlType.HeaderItem' });
  ev(3, { x: 600, y: 470, el: 'Cliente', ct: 'ControlType.Edit' });
  steps.onEvent({ t: 'type' });
  ev(4, { kind: 'key', key: 'Ctrl+S', x: -1, y: -1 });
  await wait(300);
  await steps.finish();
  await wait(1800);
  const ed = byUrl('/steps/index.html');
  ed.setBounds({ x: 300, y: 50, width: 1320, height: 940 });
  await ed.webContents.executeJavaScript(`(() => { const i = document.getElementById('title'); i.value = 'Como registrar um orçamento'; i.dispatchEvent(new Event('input')); })()`);
  await shot('3-gravador-de-passo-a-passo.png');
  ed.close();

  // 4) Prateleira + Régua sobre a planilha
  const sample = path.join(FX, 'contrato.docx');
  await invoke('shelf:drop', { paths: [sample, path.join(FX, 'clientes.xlsx')] });
  await invoke('shelf:drop', { texts: ['https://onigui.github.io/canivete/'] });
  await invoke('shelf:drop', { texts: ['Rua Amando de Barros, 1200 — Centro, Botucatu/SP'] });
  await invoke('tools:open', 'shelf');
  await wait(1200);
  const sh = byUrl('/shelf/');
  if (sh) sh.setBounds({ x: 1450, y: 160, width: 330, height: 420 });
  await invoke('tools:open', 'ruler');
  await wait(1200);
  const ru = byUrl('/ruler/');
  if (ru) {
    const b = ru.getBounds();
    ru.setBounds({ x: 520, y: 520, width: b.width, height: b.height });
  }
  await shot('4-prateleira-e-regua.png');
  app.exit(0);
});
