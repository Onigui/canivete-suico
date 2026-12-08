'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/shared/postit-logic');

test('nomes amigáveis de programas', () => {
  assert.strictEqual(P.friendlyProcess('chrome'), 'Chrome');
  assert.strictEqual(P.friendlyProcess('WINWORD.EXE'), 'Word');
  assert.strictEqual(P.friendlyProcess('meuapp'), 'Meuapp');
});

test('sugestão de título: site, arquivo, notificações', () => {
  assert.strictEqual(P.suggestTitleMatch('WhatsApp - Google Chrome'), 'WhatsApp');
  assert.strictEqual(P.suggestTitleMatch('orcamento.xlsx - Excel'), 'orcamento.xlsx');
  assert.strictEqual(P.suggestTitleMatch('(3) Caixa de entrada - Gmail - Google Chrome'), 'Caixa de entrada - Gmail');
  assert.strictEqual(P.suggestTitleMatch('Calculadora'), 'Calculadora');
  assert.strictEqual(P.suggestTitleMatch('● main.js — canivete-suico — Visual Studio Code'), 'main.js — canivete-suico');
});

test('não deixa fixar na barra de tarefas, área de trabalho ou no próprio app', () => {
  const ok = { pid: 10, process: 'chrome', className: 'Chrome_WidgetWin_1', title: 'Google' };
  assert.ok(P.isPickable(ok, 99));
  assert.ok(!P.isPickable({ ...ok, pid: 99 }, 99));
  assert.ok(!P.isPickable({ ...ok, process: 'explorer', className: 'Shell_TrayWnd' }, 99));
  assert.ok(!P.isPickable({ ...ok, title: '' }, 99));
  assert.ok(!P.isPickable({ ...ok, process: 'searchhost' }, 99));
});

test('fixação por programa e por título', () => {
  const fg = { process: 'chrome', title: 'WhatsApp - Google Chrome', minimized: false };
  assert.ok(P.matchesPin({ process: 'chrome', mode: 'program' }, fg));
  assert.ok(P.matchesPin({ process: 'chrome', mode: 'title', match: 'whatsapp' }, fg));
  assert.ok(!P.matchesPin({ process: 'chrome', mode: 'title', match: 'Gmail' }, fg));
  assert.ok(!P.matchesPin({ process: 'msedge', mode: 'program' }, fg));
  assert.ok(!P.matchesPin({ process: 'chrome', mode: 'program' }, { ...fg, minimized: true }));
});

test('lembrete diário: dispara uma vez por dia', () => {
  const s = { time: '14:00', repeat: 'daily', lastFired: new Date(2026, 11, 4, 9, 0).toISOString() };
  assert.ok(!P.isDue(s, new Date(2026, 11, 4, 13, 59)));
  assert.ok(P.isDue(s, new Date(2026, 11, 4, 14, 0)));
  s.lastFired = new Date(2026, 11, 4, 14, 0, 5).toISOString();
  assert.ok(!P.isDue(s, new Date(2026, 11, 4, 18, 0)));
  assert.ok(P.isDue(s, new Date(2026, 11, 5, 14, 1)));
});

test('lembrete único com data', () => {
  const s = { time: '08:30', repeat: 'once', date: '2026-12-10', lastFired: new Date(2026, 11, 4).toISOString() };
  assert.ok(!P.isDue(s, new Date(2026, 11, 10, 8, 29)));
  assert.ok(P.isDue(s, new Date(2026, 11, 10, 8, 30)));
  assert.strictEqual(P.nextOccurrence(s, new Date(2026, 11, 11)), null);
});

test('dias úteis pula sábado e domingo', () => {
  const s = { time: '09:00', repeat: 'weekdays' };
  // 2026-12-05 é sábado → próxima é segunda 07/12
  const next = P.nextOccurrence(s, new Date(2026, 11, 5, 10, 0));
  assert.strictEqual(next.getDay(), 1);
  assert.strictEqual(next.getDate(), 7);
});

test('horário inválido não dispara', () => {
  assert.ok(!P.isDue({ time: '25:00', repeat: 'daily' }, new Date()));
  assert.strictEqual(P.parseTime('7:05').h, 7);
});

test('várias notas fixadas aparecem juntas: cada uma acompanha sua janela', () => {
  const chrome = { hwnd: '1', process: 'chrome', title: 'WhatsApp - Google Chrome', minimized: false };
  const pasta = { hwnd: '2', process: 'explorer', title: 'Projetos', minimized: false };
  const wins = [pasta, chrome];
  const fg = pasta; // a pasta está em uso, mas a nota do Chrome continua aparecendo
  assert.strictEqual(P.chooseTarget({ process: 'chrome', mode: 'program' }, wins, fg, null), chrome);
  assert.strictEqual(P.chooseTarget({ process: 'explorer', mode: 'title', match: 'Projetos' }, wins, fg, null), pasta);
});

test('janela minimizada ou fechada: a nota some', () => {
  const chrome = { hwnd: '1', process: 'chrome', title: 'Gmail', minimized: true };
  assert.strictEqual(P.chooseTarget({ process: 'chrome', mode: 'program' }, [chrome], null, null), null);
  assert.strictEqual(P.chooseTarget({ process: 'chrome', mode: 'program' }, [], null, null), null);
});

test('duas janelas do mesmo programa: prefere a em uso, depois a que já acompanhava', () => {
  const a = { hwnd: 'a', process: 'chrome', title: 'A', minimized: false };
  const b = { hwnd: 'b', process: 'chrome', title: 'B', minimized: false };
  const pin = { process: 'chrome', mode: 'program' };
  assert.strictEqual(P.chooseTarget(pin, [a, b], b, 'a'), b);
  assert.strictEqual(P.chooseTarget(pin, [a, b], { hwnd: 'x' }, 'b'), b);
  assert.strictEqual(P.chooseTarget(pin, [a, b], null, null), a);
});

test('endereços: site e página, ignorando http/https, www e #', () => {
  assert.deepStrictEqual(P.parseUrl('youtube.com/watch?v=abc'), { host: 'youtube.com', page: 'youtube.com/watch?v=abc' });
  assert.deepStrictEqual(P.parseUrl('https://www.YouTube.com/watch?v=abc#t=10'), { host: 'youtube.com', page: 'youtube.com/watch?v=abc' });
  assert.strictEqual(P.parseUrl('https://facebook.com/').page, 'facebook.com');
  assert.strictEqual(P.parseUrl('localhost:3000/app').host, 'localhost:3000');
  assert.strictEqual(P.parseUrl('pesquisar receita de bolo'), null, 'texto digitado não é endereço');
  assert.strictEqual(P.parseUrl('chrome://settings'), null);
});

test('pelo endereço: só o site = qualquer página dele', () => {
  const pin = { process: 'chrome', mode: 'address', address: 'youtube.com' };
  const tab = (url) => ({ process: 'chrome', minimized: false, url, title: 'x' });
  assert.ok(P.matchesPin(pin, tab('youtube.com/watch?v=1')));
  assert.ok(P.matchesPin(pin, tab('https://www.youtube.com/@canal/videos')));
  assert.ok(P.matchesPin(pin, tab('m.youtube.com/watch?v=2')), 'subdomínio também');
  assert.ok(!P.matchesPin(pin, tab('facebook.com')));
  assert.ok(!P.matchesPin(pin, tab('notyoutube.com')), 'não confunde com outro domínio');
  assert.ok(!P.matchesPin(pin, tab('')), 'sem endereço lido: não aparece');
  assert.ok(P.matchesPin({ ...pin, address: 'https://www.YouTube.com/' }, tab('youtube.com/shorts/x')), 'aceita com https e www');
});

test('pelo endereço: endereço completo = só aquele vídeo', () => {
  const pin = { process: 'chrome', mode: 'address', address: 'https://www.youtube.com/watch?v=abc' };
  const tab = (url) => ({ process: 'chrome', url, title: '' });
  assert.ok(P.matchesPin(pin, tab('youtube.com/watch?v=abc')));
  assert.ok(P.matchesPin(pin, tab('youtube.com/watch?v=abc&t=30s')), 'mesmo vídeo com tempo no fim');
  assert.ok(!P.matchesPin(pin, tab('youtube.com/watch?v=abcd')), 'outro vídeo com id parecido');
  assert.ok(!P.matchesPin(pin, tab('youtube.com/watch?v=xyz')));
  const canal = { process: 'chrome', mode: 'address', address: 'youtube.com/@meucanal' };
  assert.ok(P.matchesPin(canal, tab('youtube.com/@meucanal/videos')), 'parte do caminho vale para as páginas de dentro');
});

test('as duas fixações antigas continuam iguais', () => {
  const fg = { process: 'chrome', title: 'WhatsApp - Google Chrome', url: 'web.whatsapp.com' };
  assert.ok(P.matchesPin({ process: 'chrome', mode: 'program' }, fg));
  assert.ok(P.matchesPin({ process: 'chrome', mode: 'title', match: 'WhatsApp' }, fg));
  assert.ok(!P.matchesPin({ process: 'chrome', mode: 'title', match: 'Gmail' }, fg));
});

test('pastas: pelo caminho da aba ativa', () => {
  assert.strictEqual(P.fileUrlToPath('file:///C:/Users/Gui/Meus%20Projetos'), 'C:\\Users\\Gui\\Meus Projetos');
  assert.strictEqual(P.fileUrlToPath('file://servidor/compartilhado/docs'), '\\\\servidor\\compartilhado\\docs');
  const w = (folder) => ({ process: 'explorer', className: 'CabinetWClass', folder, title: 'x' });
  const pin = { process: 'explorer', mode: 'address', address: 'C:\\Projetos' };
  assert.ok(P.matchesPin(pin, w('c:\\projetos\\')));
  assert.ok(!P.matchesPin(pin, w('C:\\Projetos\\canivete')));
});

test('ao fixar: padrão continua sendo o programa, com o endereço já sugerido', () => {
  const b = { width: 1000, height: 700 };
  const chrome = P.buildPin({ process: 'chrome', className: 'Chrome_WidgetWin_1', title: 'Vídeo - YouTube - Google Chrome', url: 'youtube.com/watch?v=9', bounds: b }, 240);
  assert.strictEqual(chrome.mode, 'program');
  assert.strictEqual(chrome.address, 'youtube.com');
  assert.strictEqual(chrome.capturedPage, 'youtube.com/watch?v=9');
  const pasta = P.buildPin({ process: 'explorer', className: 'CabinetWClass', title: 'Projetos', folder: 'C:\\Projetos', bounds: b }, 240);
  assert.strictEqual(pasta.address, 'C:\\Projetos');
  const loja = P.buildPin({ process: 'applicationframehost', className: 'X', title: 'WhatsApp', bounds: b }, 240);
  assert.strictEqual(loja.mode, 'title');
});

test('nota se esconde quando outra janela cobre a janela dela', () => {
  const chrome = { hwnd: 'c', bounds: { x: 0, y: 0, width: 1000, height: 800 } };
  const note = { x: 700, y: 60, width: 240, height: 200 };
  const word = { hwnd: 'w', bounds: { x: 500, y: 0, width: 900, height: 700 } };
  const longe = { hwnd: 'l', bounds: { x: 1200, y: 0, width: 600, height: 600 } };
  assert.ok(!P.isCovered(note, chrome, [chrome, word]), 'Chrome na frente: aparece');
  assert.ok(P.isCovered(note, chrome, [word, chrome]), 'Word na frente, por cima da nota: esconde');
  assert.ok(!P.isCovered(note, chrome, [longe, chrome]), 'janela na frente mas longe da nota: aparece');
  assert.ok(!P.isCovered(note, chrome, [{ ...word, minimized: true }, chrome]), 'minimizada não cobre');
  assert.ok(!P.isCovered(note, chrome, [{ ...word, topmost: true }, chrome]), 'sempre-por-cima não conta');
  assert.ok(!P.isCovered(note, chrome, [{ ...word, clickThrough: true }, chrome]), 'camada transparente não conta');
});

test('marca-texto: nunca usa uma cor que some na cor da nota', () => {
  assert.strictEqual(P.HIGHLIGHTS.length, 6);
  const amarela = '#fff59d';
  assert.notStrictEqual(P.pickHighlight(amarela, '#ffe14d'), '#ffe14d', 'amarelo na nota amarela é trocado');
  assert.ok(P.colorDistance(P.pickHighlight(amarela), amarela) > 110);
  assert.strictEqual(P.pickHighlight('#37474f', '#ffe14d'), '#ffe14d', 'amarelo na nota grafite pode');
});
