'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/shared/calc-engine');

const NOW = new Date(2026, 11, 9, 15, 0); // quarta, 09/12/2026
const calc = (line, opts = {}) => C.evaluateSheet([line], { now: NOW, ...opts })[0].text;
const sheet = (lines, opts = {}) => C.evaluateSheet(lines, { now: NOW, ...opts }).map((r) => r.text);

test('números no jeito brasileiro', () => {
  assert.strictEqual(C.parseNumber('1.200'), 1200);
  assert.strictEqual(C.parseNumber('1.200,50'), 1200.5);
  assert.strictEqual(C.parseNumber('3,5'), 3.5);
  assert.strictEqual(C.parseNumber('3.5'), 3.5);
  assert.strictEqual(C.parseNumber('1.234.567'), 1234567);
  assert.strictEqual(calc('1.200 + 180'), '1.380');
  assert.strictEqual(calc('10 / 4'), '2,5');
  assert.strictEqual(calc('2026'), '2026', 'ano não ganha ponto');
  assert.strictEqual(calc('12000 + 0'), '12.000');
});

test('rótulos com palavras são ignorados', () => {
  assert.strictEqual(calc('aluguel 1.200 + luz 180 + internet 99'), '1.479');
  assert.strictEqual(calc('aluguel: 1.200'), '1.200');
  assert.strictEqual(calc('reunião às 14h com 3 pessoas'), '', 'frase comum não vira conta');
  assert.strictEqual(calc('lembrar de ligar pro João'), '');
});

test('operadores, parênteses e potência', () => {
  assert.strictEqual(calc('(2 + 3) * 4'), '20');
  assert.strictEqual(calc('3 x 4'), '12');
  assert.strictEqual(calc('3 × 4 ÷ 2'), '6');
  assert.strictEqual(calc('2^10'), '1.024');
  assert.strictEqual(calc('-5 + 2'), '-3');
  assert.strictEqual(calc('10 / 0'), '', 'divisão por zero não mostra nada');
});

test('porcentagem', () => {
  assert.strictEqual(calc('15% de 200'), '30');
  assert.strictEqual(calc('200 + 10%'), '220');
  assert.strictEqual(calc('350 - 15%'), '297,5');
  assert.strictEqual(calc('200 * 10%'), '20');
  assert.strictEqual(calc('5% + 3%'), '8%');
});

test('dinheiro (R$)', () => {
  assert.strictEqual(calc('R$ 350 - 15%'), 'R$ 297,50');
  assert.strictEqual(calc('R$ 1.200,50 + R$ 99,90'), 'R$ 1.300,40');
  assert.strictEqual(calc('R$ 90 / 3'), 'R$ 30,00');
  assert.strictEqual(calc('500 reais + 20'), 'R$ 520,00');
  assert.strictEqual(calc('2 mil + 500'), '2.500');
});

test('horas', () => {
  assert.strictEqual(calc('8h30 até 17h45'), '9h15');
  assert.strictEqual(calc('8:30 -> 12:00'), '3h30');
  assert.strictEqual(calc('22h até 6h'), '8h', 'atravessa a meia-noite');
  assert.strictEqual(calc('2h30 + 45min'), '3h15');
  assert.strictEqual(calc('9h15 * 22'), '203h30');
  assert.strictEqual(calc('40h / 5'), '8h');
  assert.strictEqual(calc('1,5 horas + 20 minutos'), '1h50');
});

test('datas', () => {
  assert.strictEqual(calc('hoje'), '09/12/2026 (qua)');
  assert.strictEqual(calc('hoje + 45 dias'), '23/01/2027 (sáb)');
  assert.strictEqual(calc('hoje + 2 semanas'), '23/12/2026 (qua)');
  assert.strictEqual(calc('hoje + 3 meses'), '09/03/2027 (ter)');
  assert.strictEqual(calc('25/12 - hoje'), '16 dias');
  assert.strictEqual(calc('hoje até 01/01/2027'), '23 dias');
  assert.strictEqual(calc('amanhã'), '10/12/2026 (qui)');
  assert.strictEqual(calc('31/02/2026'), '', 'data que não existe');
});

test('parcelas', () => {
  assert.strictEqual(calc('1.200 em 10x'), '10x de 120,00');
  assert.strictEqual(calc('R$ 1.200 em 10x'), '10x de R$ 120,00');
  assert.strictEqual(calc('R$ 1.200 em 10x 2% a.m.'), '10x de R$ 133,59');
  assert.strictEqual(calc('R$ 3.000 em 12 vezes 1,5% ao mês'), '12x de R$ 275,04');
});

test('variáveis, anterior, total e média', () => {
  const r = sheet([
    '# Contas da casa',
    'aluguel = 1.200',
    'luz 180',
    'internet 99,90',
    'total',
    '',
    'salario = 3.500',
    'salario - aluguel',
    'anterior / 2',
    '',
    'nota 8',
    'nota 6',
    'nota 10',
    'média'
  ]);
  assert.deepStrictEqual(r, ['', '1.200', '180', '99,9', '1.479,9', '', '3.500', '2.300', '1.150', '', '8', '6', '10', '8']);
});

test('total de horas da semana', () => {
  const r = sheet(['seg 8h30 até 17h45', 'ter 9h até 18h', 'qua 8h até 12h', 'total']);
  assert.deepStrictEqual(r, ['9h15', '9h', '4h', '22h15']);
});

test('soma do rodapé ignora variáveis e totais', () => {
  const res = C.evaluateSheet(['aluguel = 1.200', 'R$ 180', 'R$ 99,90', 'total'], { now: NOW });
  assert.strictEqual(C.sheetSum(res).text, 'R$ 279,90');
});

test('duas casas decimais (opção)', () => {
  assert.strictEqual(calc('10 / 4', { decimals: 2 }), '2,50');
});
