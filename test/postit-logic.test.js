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
