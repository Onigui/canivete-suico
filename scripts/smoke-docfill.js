'use strict';
// Teste do Preenchedor de documentos: soltar modelos, campos/tipos/grupos, máscaras, CEP/CNPJ (respostas simuladas),
// maiúsculas por campo, parte opcional, pré-visualização, gerar (conteúdo conferido no .docx), fichas e reabrir.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const PizZip = require('pizzip');
const out = process.env.SMOKE_OUT || path.join(os.tmpdir(), 'canivete-smoke');
fs.mkdirSync(out, { recursive: true });
let errors = 0;
app.on('web-contents-created', (_e, wc) => wc.on('console-message', (_ev, l, m) => { if (l >= 2 && !/Security Warning/.test(m)) { errors++; console.log('[console]', m); } }));
require('../src/main/main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const invoke = (ch, ...a) => ipcMain._invokeHandlers.get(ch)({}, ...a);
const assert = (c, m) => { console.log((c ? '✔ ' : '✘ ') + m); if (!c) errors++; };
setTimeout(() => { console.log('FALHOU (tempo esgotado)'); app.exit(1); }, 200000);
const FX = path.join(__dirname, '..', 'test', 'fixtures');

function docText(file, part = 'word/document.xml') {
  const xml = new PizZip(fs.readFileSync(file)).file(part).asText();
  return xml.replace(/<w:tab\/>/g, '\t').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

app.whenReady().then(async () => {
  await wait(2500);
  // CEP/CNPJ sem internet no teste: respostas simuladas no formato real dos serviços
  ipcMain.removeHandler('docfill:cep');
  ipcMain.handle('docfill:cep', (_e, cep) => ({ address: require('../src/shared/docfill-logic').fromViaCep({ cep: '18600-000', logradouro: 'Rua Amando de Barros', bairro: 'Centro', localidade: 'Botucatu', uf: 'SP', _pedido: cep }) }));
  ipcMain.removeHandler('docfill:cnpj');
  ipcMain.handle('docfill:cnpj', () => ({ company: require('../src/shared/docfill-logic').fromBrasilApi({ cnpj: '11222333000181', razao_social: 'ACME COMERCIO LTDA', nome_fantasia: 'ACME', descricao_situacao_cadastral: 'ATIVA', municipio: 'BAURU', uf: 'SP', cep: '17010000', logradouro: 'DAS FLORES', descricao_tipo_de_logradouro: 'RUA', numero: '10' }) }));
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-'));
  await invoke('docfill:settings', { outDir, openAfter: false });

  assert((await invoke('tools:list')).some((t) => t.id === 'docfill' && t.name === 'Preenchedor de documentos'), 'Preenchedor aparece como raio do sol');
  await invoke('tools:open', 'docfill');
  await wait(1300);
  const W = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('/docfill/'));
  const js = (c) => W().webContents.executeJavaScript(c);
  assert(!!W() && (await js(`!document.getElementById('empty').hidden`)), 'abre na tela "Solte seus modelos"');
  fs.writeFileSync(path.join(out, 'd1-vazio.png'), (await W().webContents.capturePage()).toPNG());

  // soltar dois .docx de verdade na janela (sem caminho, como vindo do navegador) + um quebrado pelo caminho
  const b64 = (f) => fs.readFileSync(path.join(FX, f)).toString('base64');
  await js(`(() => {
    const dt = new DataTransfer();
    const mk = (b, n) => new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], n);
    dt.items.add(mk('${b64('contrato.docx')}', 'Contrato.docx'));
    dt.items.add(mk('${b64('recibo.docx')}', 'Recibo.docx'));
    document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  })()`);
  await wait(1500);
  const names = await js(`[...document.querySelectorAll('#tpls .nm')].map(e => e.textContent)`);
  assert(names.join() === 'Contrato,Recibo', `modelos soltos entram na biblioteca (${names})`);
  assert(await js(`!document.getElementById('form').hidden`), 'formulário aparece com os modelos marcados');
  const blocks = await js(`[...document.querySelectorAll('.bhead h3')].map(e => e.textContent)`);
  assert(blocks.join('|') === 'Contratante|Contratada|Outros campos', `blocos por grupo (${blocks.join(' | ')})`);
  const types = await js(`Object.fromEntries([...document.querySelectorAll('.field')].map(c => [c.dataset.name, c.querySelector('.badge').textContent]))`);
  assert(types.cargo === 'Texto' && types.candidata === 'Texto' && types.estado_civil === 'Texto' && types.hotel === 'Texto', 'cargo/candidata/estado civil/hotel continuam texto');
  assert(types.data_assinatura === 'Data' && types.valor === 'Valor (R$)' && types.contratante_cpf === 'CPF' && types.numero_contrato === 'Texto', 'data, valor e CPF reconhecidos (inclusive campo do cabeçalho)');
  assert(types.contratante_nome && types.observacao, 'campo quebrado pelo Word ("contratante_" + "nome") e com espaços ("{{ observacao }}") aparecem');
  assert(await js(`!!document.querySelector('.cond') && document.querySelectorAll('.cond .field').length === 2`), 'parte opcional {{#tem_fiador}} vira caixinha com os 2 campos dentro');

  const type = (name, v) => js(`(() => { const i = document.getElementById('f_${name}'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('blur')); return i.value; })()`);
  assert((await type('contratante_cpf', '52998224726')) === '529.982.247-26', 'máscara do CPF');
  assert(await js(`document.getElementById('f_contratante_cpf').classList.contains('bad')`), 'CPF com dígito errado fica vermelho');
  await type('contratante_cpf', '52998224725');
  assert(!(await js(`document.getElementById('f_contratante_cpf').classList.contains('bad')`)), 'CPF certo deixa de avisar');
  await type('contratante_nome', 'joão da silva');
  assert((await type('valor', '150000')) === '1.500,00', 'máscara de valor');
  await type('data_assinatura', '2026-12-16');
  const outTxt = await js(`[...document.querySelectorAll('.field')].filter(c => ['valor','data_assinatura'].includes(c.dataset.name)).map(c => c.querySelector('.fout').textContent).join(' || ')`);
  console.log('  prévia:', outTxt);
  assert(outTxt.includes('R$ 1.500,00 (mil e quinhentos reais)') && outTxt.includes('16 de dezembro de 2026'), 'mostra como o campo vai sair no documento');

  // CEP completo busca sozinho e preenche só o grupo dele
  await type('contratante_cep', '18600000');
  await wait(600);
  const v = (n) => js(`document.getElementById('f_${n}').value`);
  assert((await v('contratante_cidade')) === 'Botucatu' && (await v('contratante_bairro')) === 'Centro' && (await v('contratante_endereco')) === 'Rua Amando de Barros', 'CEP preenche endereço, bairro e cidade do contratante');
  assert((await v('contratada_cidade')) === '', 'CEP do contratante não mexe na contratada');
  // CNPJ
  await type('contratada_cnpj', '11222333000181');
  await js(`[...document.querySelectorAll('.field')].find(c => c.dataset.name === 'contratada_cnpj').querySelector('.frow .soft').click()`);
  await wait(600);
  assert((await v('contratada_razao_social')) === 'ACME COMERCIO LTDA' && (await v('contratada_cidade')) === 'BAURU' && (await v('contratada_cep')) === '17010-000', 'CNPJ preenche razão social, cidade e CEP da contratada');
  await js(`[...document.querySelectorAll('.field')].find(c => c.dataset.name === 'contratada_cnpj').querySelector('.lk').click()`);
  await wait(150);
  assert(await js(`!!document.querySelector('.details') && document.querySelector('.details').textContent.includes('ATIVA')`), '"Ver todos os dados" mostra o que a Receita trouxe');

  // maiúsculas por campo e parte opcional
  await type('observacao', 'Entregar na portaria');
  await js(`[...document.querySelectorAll('.field')].find(c => c.dataset.name === 'observacao').querySelector('.upper').click()`);
  await wait(300);
  await js(`document.querySelector('.cond input[type=checkbox]').click()`);
  await type('fiador_nome', 'maria souza');
  await type('numero_contrato', '2026/015');
  fs.writeFileSync(path.join(out, 'd2-form.png'), (await W().webContents.capturePage()).toPNG());

  // pré-visualizar
  await js(`document.getElementById('previewBtn').click()`);
  await wait(1500);
  const pv = await js(`({ open: !document.getElementById('prevModal').hidden, tabs: document.querySelectorAll('#ptabs button').length, html: document.getElementById('pframe').srcdoc })`);
  assert(pv.open && pv.tabs === 2 && pv.html.includes('JOÃO DA SILVA') && pv.html.includes('mil e quinhentos reais'), 'pré-visualização com os 2 documentos preenchidos');
  fs.writeFileSync(path.join(out, 'd3-previa.png'), (await W().webContents.capturePage()).toPNG());
  await js(`document.getElementById('pClose').click()`);

  // gerar: avisa dos vazios, "gerar mesmo assim"
  await js(`(() => { const p = document.getElementById('pattern'); p.value = '{modelo} - {{contratante_nome}}'; p.dispatchEvent(new Event('input')); })()`);
  await wait(700);
  assert((await js(`document.getElementById('namePrev').textContent`)) === '→ Contrato - JOÃO DA SILVA.docx', 'mostra o nome que o arquivo vai ter');
  await js(`document.getElementById('generate').click()`);
  await wait(400);
  const conf = await js(`({ open: !document.getElementById('confirm').hidden, n: document.querySelectorAll('#cList li').length, txt: document.getElementById('cList').textContent })`);
  assert(conf.open && conf.txt.includes('Cargo: vazio') && !conf.txt.includes('Contratante › Nome'), `avisa os campos vazios antes de gerar (${conf.n})`);
  await js(`document.getElementById('cGo').click()`);
  await wait(2000);
  const files = fs.readdirSync(outDir).sort();
  assert(files.join() === 'Contrato - JOÃO DA SILVA.docx,Recibo - JOÃO DA SILVA.docx', `arquivos gerados com o nome escolhido (${files})`);
  const txt = docText(path.join(outDir, files[0]));
  const head = docText(path.join(outDir, files[0]), 'word/header1.xml');
  console.log('  ' + txt.trim().split('\n').join('\n  '));
  assert(txt.includes('CONTRATANTE: JOÃO DA SILVA, CPF 529.982.247-25, CEP 18600-000, RUA AMANDO DE BARROS, CENTRO, BOTUCATU/SP.'), 'contratante completo, estado como sigla');
  assert(txt.includes('ACME COMERCIO LTDA, CNPJ 11.222.333/0001-81, CEP 17010-000, BAURU - SÃO PAULO.'), 'contratada completa, estado por extenso');
  assert(txt.includes('Valor: R$ 1.500,00 (mil e quinhentos reais). Assinado em 16 de dezembro de 2026 (16/12/2026).'), 'valor e data nos dois formatos');
  assert(txt.includes('Fiador: MARIA SOUZA'), 'parte opcional incluída');
  assert(txt.includes('Observação: Entregar na portaria'), 'campo com maiúsculas desligadas sai como digitado');
  assert(!txt.includes('{{') && !head.includes('{{'), 'nenhum {{campo}} sobrando');
  assert(head.includes('2026/015') && head.includes('BOTUCATU'), 'cabeçalho preenchido');
  assert(docText(path.join(outDir, files[1])).includes('Recibo de JOÃO DA SILVA – R$ 1.500,00 (mil e quinhentos reais) – 16/12/2026'), 'segundo modelo com os mesmos dados');

  // de novo, mudando o nome e desligando a parte opcional: parte do modelo original (não "gasta")
  await type('contratante_nome', 'pedro alves');
  await js(`document.querySelector('.cond input[type=checkbox]').click()`);
  await js(`document.getElementById('generate').click()`);
  await wait(400);
  await js(`document.getElementById('cGo').click()`);
  await wait(1800);
  const t2 = docText(path.join(outDir, 'Contrato - PEDRO ALVES.docx'));
  assert(t2.includes('CONTRATANTE: PEDRO ALVES') && !t2.includes('Fiador'), 'segunda geração usa o modelo original (nome novo, parte opcional fora)');

  // PDF: só PDF (sem sobrar .docx) e depois Word + PDF
  await js(`document.querySelector('#format button[data-v="pdf"]').click()`);
  await wait(300);
  await type('contratante_nome', 'ana lima');
  await js(`document.getElementById('generate').click()`);
  await wait(400);
  await js(`document.getElementById('cGo').click()`);
  await wait(5000);
  const pdfs = fs.readdirSync(outDir).filter((f) => f.includes('ANA LIMA'));
  console.log('  arquivos:', pdfs.join(', '));
  assert(pdfs.length === 2 && pdfs.every((f) => f.endsWith('.pdf')), 'formato PDF gera só PDFs');
  const pdfTxt = require('child_process').execFileSync('pdftotext', [path.join(outDir, 'Contrato - ANA LIMA.pdf'), '-']).toString();
  assert(pdfTxt.includes('ANA LIMA') && pdfTxt.includes('mil e quinhentos reais'), 'PDF com o texto preenchido');
  const engine = await require('../src/main/pdf-convert').detect();
  const toastTxt = await js(`document.getElementById('toast').textContent`);
  console.log('  conversor:', engine, '| aviso:', toastTxt);
  assert(engine === 'libreoffice' ? /LibreOffice/.test(toastTxt) : /aproximado/.test(toastTxt), 'aviso diz qual conversor fez o PDF');
  // a versão aproximada (computador sem Word nem LibreOffice) também funciona
  const ap = await require('../src/main/pdf-convert').convert([{ docx: path.join(outDir, 'Contrato - PEDRO ALVES.docx'), pdf: path.join(outDir, 'aproximado.pdf') }], { prefer: 'html' });
  const apTxt = require('child_process').execFileSync('pdftotext', [path.join(outDir, 'aproximado.pdf'), '-']).toString();
  assert(ap.engine === 'html' && ap.results[0].ok && apTxt.includes('PEDRO ALVES'), 'PDF aproximado (sem Word nem LibreOffice) com o texto');
  await js(`document.querySelector('#format button[data-v="both"]').click()`);
  await wait(300);
  await js(`document.getElementById('generate').click()`);
  await wait(400);
  await js(`document.getElementById('cGo').click()`);
  await wait(5000);
  const both = fs.readdirSync(outDir).filter((f) => f.startsWith('Contrato - ANA LIMA (2)'));
  assert(both.sort().join() === 'Contrato - ANA LIMA (2).docx,Contrato - ANA LIMA (2).pdf', `Word + PDF com o mesmo nome (${both.join(', ')})`);
  await js(`document.querySelector('#format button[data-v="docx"]').click()`);
  await js(`document.getElementById('gear').click()`);
  await wait(800);
  assert(new RegExp(engine === 'libreoffice' ? 'LibreOffice' : 'aproximado').test(await js(`document.getElementById('pdfEngine').textContent`)), 'configurações dizem qual conversor de PDF existe');
  await js(`document.getElementById('panelClose').click()`);
  await type('contratante_nome', 'pedro alves');

  // ficha: guardar o contratante e usar na contratada
  await js(`[...[...document.querySelectorAll('.block')][0].querySelectorAll('.bhead .mini')].find(b => b.textContent === 'Guardar ficha').click()`);
  await wait(200);
  await js(`(() => { const i = document.querySelector('#pop input'); i.value = 'Cliente Pedro'; document.querySelector('#pop .primary').click(); })()`);
  await wait(500);
  assert((await js(`[...document.querySelectorAll('#fichas .nm')].map(e => e.textContent).join()`)) === 'Cliente Pedro', 'ficha guardada aparece na lateral');
  await js(`document.querySelector('#fichas .item').click()`);
  await wait(200);
  const targets = await js(`[...document.querySelectorAll('#pop .opt')].map(b => b.textContent)`);
  assert(targets[0] === 'Contratante' && targets.includes('Contratada'), `pergunta em qual bloco preencher (${targets.join(', ')})`);
  await js(`[...document.querySelectorAll('#pop .opt')].find(b => b.textContent === 'Contratada').click()`);
  await wait(400);
  assert((await v('contratada_cidade')) === 'Botucatu' && (await v('contratada_cep')) === '18600-000', 'ficha do contratante preenche a contratada (mesmos nomes de campo)');

  // trocar o tipo de um campo
  await js(`[...document.querySelectorAll('.field')].find(c => c.dataset.name === 'hotel').querySelector('.badge').click()`);
  await wait(150);
  await js(`[...document.querySelectorAll('#pop .opt')].find(b => b.textContent === 'Telefone').click()`);
  await wait(900);
  assert((await js(`[...document.querySelectorAll('.field')].find(c => c.dataset.name === 'hotel').querySelector('.badge').textContent`)) === 'Telefone', 'tipo do campo trocado na mão fica guardado');

  // modelo com erro: avisa em português, os outros continuam
  await invoke('docfill:add', { paths: [path.join(FX, 'quebrado.docx')] });
  const st = await invoke('docfill:get');
  const bad = st.templates.find((t) => t.name === 'quebrado');
  const fr = require('../src/main/tools/docfill').fieldsFor([bad.id]);
  console.log('  erro:', fr.templates[0].error);
  assert(/não foi fechado/.test(fr.templates[0].error || '') && !/\{\{\{/.test(fr.templates[0].error), 'modelo com {{ sem fechar avisa em português');
  await invoke('docfill:remove', bad.id);

  // ---------- pegar da tela ----------
  // 1) caminho real: marcar a área (sobreposição de verdade) + foto + OCR de uma "ficha" na tela
  const ficha = new BrowserWindow({ x: 20, y: 40, width: 760, height: 260, frame: false, show: true, alwaysOnTop: true });
  await ficha.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<body style="margin:0;padding:24px;background:#fff;color:#111;font:30px Arial">Cliente: MARIA SOUZA<br>CPF: 529.982.247-25<br>CEP 18600-000 · maria@exemplo.com</body>'));
  await wait(800);
  W().setBounds({ x: 820, y: 40, width: 1080, height: 900 });
  const picking = invoke('docfill:pick-screen', 'o CPF');
  await wait(1200);
  const overlay = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('mode=pick'));
  assert(!!overlay && !W().isVisible(), 'a janela sai da frente e abre a marcação de área');
  const hint = overlay ? await overlay.webContents.executeJavaScript(`document.getElementById('hint').textContent`) : '';
  assert(/Arraste sobre o CPF/.test(hint), `dica da marcação fala do campo (${hint})`);
  const fb = ficha.getContentBounds();
  await invoke('pick:selected', { x: fb.x, y: fb.y, width: fb.width, height: fb.height });
  const read = await picking;
  console.log('  lido:', JSON.stringify(read && read.text));
  const found = require('../src/shared/docfill-logic').extractAll(read ? read.text : '');
  assert(found.cpf[0] === '529.982.247-25' && found.cep[0] === '18600-000' && found.email[0] === 'maria@exemplo.com', 'OCR leu CPF, CEP e e-mail da tela');
  assert(W().isVisible(), 'a janela volta depois de ler');
  ficha.destroy();
  // cancelar (Esc) não muda nada
  const cancel = invoke('docfill:pick-screen', 'o CEP');
  await wait(900);
  await invoke('pick:cancel-select');
  assert((await cancel) === null && W().isVisible(), 'Esc cancela e a janela volta');

  // 2) botões na tela (texto lido simulado, para não depender da posição das janelas)
  ipcMain.removeHandler('docfill:pick-screen');
  let fake = '';
  ipcMain.handle('docfill:pick-screen', () => ({ text: fake, lines: fake.split('\n') }));
  fake = 'Dados do cliente\nCPF 111.444.777-35 e CPF 529.982.247-25\nTel (14) 3882-1234';
  await js(`(() => { const i = document.getElementById('f_contratante_cpf'); i.value=''; i.dispatchEvent(new Event('input')); })()`);
  await js(`[...document.querySelectorAll('.field')].find(c => c.dataset.name === 'contratante_cpf').querySelector('.pick').click()`);
  await wait(400);
  const opts = await js(`[...document.querySelectorAll('#pop .opt')].map(b => b.textContent)`);
  assert(opts.join() === '111.444.777-35,529.982.247-25', `dois CPFs na área: pergunta qual (${opts})`);
  await js(`[...document.querySelectorAll('#pop .opt')][1].click()`);
  await wait(300);
  assert((await v('contratante_cpf')) === '529.982.247-25', 'CPF escolhido vai para o campo');
  fake = 'Observação: entregar só pela manhã';
  await js(`[...document.querySelectorAll('.field')].find(c => c.dataset.name === 'observacao').querySelector('.pick').click()`);
  await wait(400);
  assert((await v('observacao')) === 'Observação: entregar só pela manhã', 'campo de texto recebe a linha lida');
  fake = 'nada aqui';
  await js(`[...document.querySelectorAll('.field')].find(c => c.dataset.name === 'contratante_cpf').querySelector('.pick').click()`);
  await wait(400);
  assert(/Não achei o CPF/.test(await js(`document.getElementById('toast').textContent`)), 'avisa quando não acha o dado');
  // bloco inteiro: só os campos vazios, e o CEP achado já busca o endereço
  await js(`(() => { for (const n of ['contratante_cep','contratante_endereco','contratante_bairro','contratante_cidade','contratante_estado']) { const i = document.getElementById('f_' + n); if (i) { i.value=''; i.dispatchEvent(new Event('input')); } } })()`);
  fake = 'Ficha\nCPF 111.444.777-35\nCEP: 18600-000';
  await js(`[...document.querySelectorAll('.block')][0].querySelector('.bhead .mini').click()`);
  await wait(1200);
  assert((await v('contratante_cpf')) === '529.982.247-25', 'campo já preenchido não é trocado');
  assert((await v('contratante_cep')) === '18600-000' && (await v('contratante_cidade')) === 'Botucatu', 'CEP pego da tela já busca e preenche a cidade');

  // ---------- pastas ----------
  const ask = async (btnSel, text) => {
    await js(`${btnSel}.click()`);
    await wait(150);
    await js(`(() => { const i = document.querySelector('#pop input'); i.value = ${JSON.stringify(text)}; document.querySelector('#pop .primary').click(); })()`);
    await wait(400);
  };
  await ask(`document.getElementById('newFolder')`, 'Contratos');
  await ask(`document.querySelector('.folder[data-folder="Contratos"] .acts button:nth-child(2)')`, 'Aluguel');
  let tree = await js(`[...document.querySelectorAll('#tpls .item')].map(r => (r.dataset.folder != null ? '📁' + r.dataset.folder : r.querySelector('.nm').textContent))`);
  assert(tree.join('|') === '📁Contratos|📁Contratos/Aluguel|Contrato|Recibo', `pasta e subpasta criadas (${tree.join(' | ')})`);
  const contratoId = (await invoke('docfill:get')).templates.find((t) => t.name === 'Contrato').id;
  await js(`(() => {
    const dt = new DataTransfer(); dt.setData('text/x-canivete-tpl', '${contratoId}');
    const row = document.querySelector('.folder[data-folder="Contratos/Aluguel"]');
    row.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    row.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  })()`);
  await wait(500);
  assert((await invoke('docfill:get')).templates.find((t) => t.id === contratoId).folder === 'Contratos/Aluguel', 'arrastar o modelo para a pasta move ele');
  tree = await js(`[...document.querySelectorAll('#tpls .item')].map(r => (r.dataset.folder != null ? '📁' + r.dataset.folder : r.querySelector('.nm').textContent))`);
  assert(tree.join('|') === '📁Contratos|📁Contratos/Aluguel|Contrato|Recibo', 'modelo aparece dentro da pasta');
  // soltar um .docx do Explorer direto numa pasta
  await js(`(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob('${b64('recibo.docx')}'), c => c.charCodeAt(0))], 'Recibo aluguel.docx'));
    const row = document.querySelector('.folder[data-folder="Contratos"]');
    row.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  })()`);
  await wait(900);
  const ra = (await invoke('docfill:get')).templates.find((t) => t.name === 'Recibo aluguel');
  assert(ra && ra.folder === 'Contratos', 'arquivo solto numa pasta entra nela');
  // recolher a pasta esconde o que está dentro
  await js(`document.querySelector('.folder[data-folder="Contratos"]').click()`);
  await wait(400);
  assert((await js(`document.querySelectorAll('#tpls .item').length`)) === 2, 'pasta recolhida esconde o conteúdo');
  await js(`document.querySelector('.folder[data-folder="Contratos"]').click()`);
  await wait(400);
  // marcar todos da pasta "Aluguel" (só o Contrato) depois de desmarcar tudo
  await js(`[...document.querySelectorAll('#tpls .item[data-tpl]')].filter(r => r.classList.contains('on')).forEach(r => r.click())`);
  await wait(900);
  await js(`document.querySelector('.folder[data-folder="Contratos/Aluguel"] .acts button').click()`);
  await wait(900);
  assert((await js(`[...document.querySelectorAll('#tpls .item.on .nm')].map(e => e.textContent).join()`)) === 'Contrato', '☑ da pasta marca os modelos dela');
  // renomear a pasta leva tudo junto
  await ask(`document.querySelector('.folder[data-folder="Contratos"] .acts button:nth-child(3)')`, 'Jurídico');
  let stt = await invoke('docfill:get');
  assert(stt.templates.find((t) => t.id === contratoId).folder === 'Jurídico/Aluguel' && stt.folders.includes('Jurídico/Aluguel'), 'renomear pasta leva subpastas e modelos');
  // apagar a pasta "Aluguel": o modelo sobe para "Jurídico" (não é apagado)
  await js(`(() => { const b = document.querySelector('.folder[data-folder="Jurídico/Aluguel"] .acts .del'); b.click(); b.click(); })()`);
  await wait(500);
  stt = await invoke('docfill:get');
  assert(stt.templates.find((t) => t.id === contratoId).folder === 'Jurídico' && !stt.folders.includes('Jurídico/Aluguel'), 'apagar a pasta só tira o modelo dela');
  // remarcar Contrato + Recibo para o lote; tirar o "Recibo aluguel"
  await invoke('docfill:remove', ra.id);
  const reciboId = stt.templates.find((t) => t.name === 'Recibo').id;
  await js(`(async () => { selected = ['${contratoId}', '${reciboId}']; st = await api.invoke('docfill:get'); await loadFields(); })()`);
  await wait(900);
  fs.writeFileSync(path.join(out, 'd5-pastas.png'), (await W().webContents.capturePage()).toPNG());

  // ---------- lote ----------
  await js(`document.getElementById('batchBtn').click()`);
  await js(`(async () => loadSheet(await api.invoke('docfill:sheet-open', ${JSON.stringify(path.join(FX, 'clientes.xlsx'))})))()`);
  await wait(700);
  const info = await js(`document.getElementById('bInfo').textContent`);
  const linked = await js(`[...document.querySelectorAll('#bMap tr.linked td:first-child')].map(td => td.textContent)`);
  console.log('  planilha:', info, '| ligados:', linked.join(', '));
  assert(/clientes\.xlsx · 4 linha/.test(info) && !(await js(`document.getElementById('bSheet').hidden`)), 'lê a planilha e mostra as abas');
  assert(['Contratante › Nome', 'Contratante › CPF', 'Valor', 'Data assinatura', 'Tem fiador (sim/não)'].every((x) => linked.includes(x)), 'colunas ligadas sozinhas pelo nome');
  assert(!linked.includes('Contratante › CEP'), '"CEP" com dois campos de CEP no documento fica para a pessoa escolher');
  // ligar na mão: CEP → contratante_cep
  await js(`(() => { const tr = [...document.querySelectorAll('#bMap tbody tr')].find(t => t.firstChild.textContent === 'Contratante › CEP'); const s = tr.querySelector('select'); s.value = '2'; s.dispatchEvent(new Event('change')); })()`);
  await wait(400);
  assert((await js(`[...document.querySelectorAll('#bMap tr.linked td:first-child')].map(td => td.textContent)`)).includes('Contratante › CEP'), 'coluna escolhida na mão');
  const prevTxt = await js(`document.getElementById('bPrev').textContent`);
  console.log('  ' + prevTxt.slice(0, 260));
  assert(/3 linha\(s\) com dados × 2 modelo\(s\) = 6 documento/.test(prevTxt) && prevTxt.includes('Contrato - ANA LIMA.docx'), 'prévia: 3 linhas (vazia pulada) e os nomes dos arquivos');
  assert(!/inválido/.test(prevTxt), 'sem aviso falso (os CPFs da planilha são válidos)');
  await js(`document.getElementById('bGo').click()`);
  await wait(4000);
  const loteDir = fs.readdirSync(outDir).find((f) => f.startsWith('Lote '));
  const lote = loteDir ? fs.readdirSync(path.join(outDir, loteDir)).sort() : [];
  console.log('  lote:', loteDir, lote.join(', '));
  assert(lote.length === 6, '6 documentos numa pasta "Lote ..."');
  const ana = docText(path.join(outDir, loteDir, 'Contrato - ANA LIMA.docx'));
  const bruno = docText(path.join(outDir, loteDir, 'Contrato - BRUNO COSTA.docx'));
  assert(ana.includes('CONTRATANTE: ANA LIMA, CPF 012.345.678-90, CEP 18600-000') && ana.includes('R$ 1.500,00 (mil e quinhentos reais)') && ana.includes('16 de dezembro de 2026'), 'linha 1: CPF com zero na frente, valor e data do Excel');
  assert(ana.includes('Fiador:') && !bruno.includes('Fiador:'), 'coluna sim/não liga e desliga a parte opcional');
  assert(bruno.includes('CEP 18603-970') && bruno.includes('R$ 2.350,01 (dois mil, trezentos e cinquenta reais e um centavo)') && bruno.includes('1º de março de 2027'), 'linha 2: CEP numérico, valor em texto e data em texto');
  assert(ana.includes('ACME COMERCIO LTDA') && bruno.includes('ACME COMERCIO LTDA'), 'campos sem coluna usam o valor do formulário em todos');
  // CSV salvo pelo Excel em português (acentos do Windows, ";" e aspas)
  await js(`(async () => loadSheet(await api.invoke('docfill:sheet-open', ${JSON.stringify(path.join(FX, 'clientes.csv'))})))()`);
  await wait(600);
  const csvHeads = await js(`[...document.querySelectorAll('#bMap select')][0].textContent`);
  assert(csvHeads.includes('Observação'), 'CSV com acentos do Windows lido certo');
  assert((await js(`[...document.querySelectorAll('#bMap tr.linked td:first-child')].map(td => td.textContent)`)).includes('Observação'), 'coluna "Observação" ligada ao campo observacao');
  await js(`document.getElementById('bSub').click()`);
  await js(`document.getElementById('bGo').click()`);
  await wait(3000);
  const lima = docText(path.join(outDir, 'Contrato - LIMA; ANA.docx'));
  assert(lima.includes('Observação: linha com "aspas"') && lima.includes('CPF 529.982.247-25'), 'CSV: aspas, ";" dentro do nome e maiúsculas desligadas respeitados');
  assert(fs.existsSync(path.join(outDir, 'Contrato - ZÉ.docx')), 'sem a pasta "Lote", salva direto na pasta de saída');
  fs.writeFileSync(path.join(out, 'd6-lote.png'), (await W().webContents.capturePage()).toPNG());
  await js(`document.getElementById('bClose').click()`);

  // fechar e abrir: volta como estava
  W().webContents.executeJavaScript(`setTimeout(() => document.getElementById('close').click(), 0)`).catch(() => {});
  await wait(800);
  await invoke('tools:open', 'docfill');
  await wait(1800);
  assert((await v('contratante_nome')) === 'pedro alves' && (await js(`document.querySelectorAll('#tpls input:checked').length`)) === 2, 'reabre com os modelos marcados e o que foi digitado');
  assert((await js(`[...document.querySelectorAll('#tpls .folder')].map(r => r.dataset.folder).join()`)) === 'Jurídico', 'pastas continuam depois de reabrir');
  fs.writeFileSync(path.join(out, 'd4-reaberto.png'), (await W().webContents.capturePage()).toPNG());

  console.log(errors ? `FALHOU (${errors})` : 'TUDO OK');
  app.exit(errors ? 1 : 0);
});
