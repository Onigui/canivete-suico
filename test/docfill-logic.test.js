'use strict';
const test = require('node:test');
const assert = require('node:assert');
const D = require('../src/shared/docfill-logic');

test('tipo pelo nome inteiro, não por pedaço de palavra', () => {
  const t = (n) => D.detectType(n);
  assert.strictEqual(t('cargo'), 'text', 'cargo não é RG');
  assert.strictEqual(t('organizacao'), 'text');
  assert.strictEqual(t('candidata'), 'text', 'candidata não é data');
  assert.strictEqual(t('estado_civil'), 'text');
  assert.strictEqual(t('hotel'), 'text', 'hotel não é telefone');
  assert.strictEqual(t('excepcional'), 'text');
  assert.strictEqual(t('rg_contratante'), 'rg');
  assert.strictEqual(t('data_assinatura'), 'date');
  assert.strictEqual(t('dataNascimento'), 'date');
  assert.strictEqual(t('vencimento'), 'date');
  assert.strictEqual(t('contratante_cpf'), 'cpf');
  assert.strictEqual(t('CNPJ'), 'cnpj');
  assert.strictEqual(t('telefone_fixo'), 'phone');
  assert.strictEqual(t('e-mail'), 'email');
  assert.strictEqual(t('valor_total'), 'money');
  assert.strictEqual(t('endereco'), 'address');
  assert.strictEqual(t('uf'), 'state');
  assert.strictEqual(t('contratante_estado'), 'state');
  assert.strictEqual(t('município'), 'city');
});

test('grupos por prefixo', () => {
  const g = D.groupFields(['contratante_nome', 'contratante_cep', 'contratada_cnpj', 'contratada_cidade', 'data_assinatura', 'data_inicio', 'cargo', 'razao_social', 'nome']);
  assert.deepStrictEqual(g.contratante_nome, { group: 'contratante', base: 'nome' });
  assert.deepStrictEqual(g.contratada_cidade, { group: 'contratada', base: 'cidade' });
  assert.strictEqual(g.data_assinatura.group, '', '"data" descreve o dado, não é dono');
  assert.strictEqual(g.razao_social.group, '');
  assert.strictEqual(g.cargo.group, '');
});

test('campos de vários modelos: únicos, modificadores, parte opcional, ordem', () => {
  const tags1 = [
    { value: 'numero_contrato' }, { value: 'contratante_nome' }, { value: 'contratante_cpf' }, { value: 'contratante_cep' },
    { value: 'contratante_estado|sigla' }, { value: 'contratada_razao_social' }, { value: 'contratada_cnpj' },
    { value: 'valor|reais' }, { value: 'tem_fiador', loop: true, children: [{ value: 'fiador_nome' }, { value: 'fiador_telefone' }] }, { value: ' observacao ' }
  ];
  const tags2 = [{ value: 'contratante_nome' }, { value: 'valor' }];
  const f = D.buildFields([tags1, tags2]);
  const names = f.map((x) => x.name);
  assert.strictEqual(new Set(names).size, names.length, 'sem repetidos');
  assert.ok(names.indexOf('contratante_cep') < names.indexOf('contratante_nome'), 'CEP vem antes dentro do grupo');
  assert.ok(names.indexOf('contratada_cnpj') < names.indexOf('contratada_razao_social'), 'CNPJ vem antes');
  assert.ok(names.indexOf('numero_contrato') > names.indexOf('contratada_cnpj'), 'sem grupo fica depois dos grupos');
  const valor = f.find((x) => x.name === 'valor');
  assert.deepStrictEqual(valor.raws, ['valor|reais', 'valor']);
  assert.deepStrictEqual(valor.mods, ['reais']);
  const fiador = f.find((x) => x.name === 'tem_fiador');
  assert.strictEqual(fiador.kind, 'condition');
  assert.strictEqual(f.find((x) => x.name === 'fiador_nome').parent, 'tem_fiador');
  assert.ok(f.find((x) => x.name === 'observacao'), 'espaços em volta da tag não atrapalham');
});

test('máscaras enquanto digita', () => {
  assert.strictEqual(D.formatInput('cpf', '1234567'), '123.456.7');
  assert.strictEqual(D.formatInput('cpf', '52998224725'), '529.982.247-25');
  assert.strictEqual(D.formatInput('cnpj', '11222333000181'), '11.222.333/0001-81');
  assert.strictEqual(D.formatInput('cep', '18600000'), '18600-000');
  assert.strictEqual(D.formatInput('phone', '14988887777'), '(14) 98888-7777');
  assert.strictEqual(D.formatInput('phone', '1438821234'), '(14) 3882-1234');
  assert.strictEqual(D.formatInput('rg', '12345678x'), '12.345.678-X');
  assert.strictEqual(D.formatInput('money', '150000'), '1.500,00');
  assert.strictEqual(D.formatInput('money', '5'), '0,05');
  assert.strictEqual(D.formatInput('email', ' Fulano@Mail.COM '), 'fulano@mail.com');
});

test('validação de CPF, CNPJ e avisos', () => {
  assert.ok(D.validCPF('529.982.247-25'));
  assert.ok(!D.validCPF('529.982.247-26'));
  assert.ok(!D.validCPF('111.111.111-11'));
  assert.ok(D.validCNPJ('11.222.333/0001-81'));
  assert.ok(!D.validCNPJ('11.222.333/0001-82'));
  assert.strictEqual(D.problem('cpf', '123'), 'CPF inválido (confira os dígitos)');
  assert.strictEqual(D.problem('cpf', ''), null, 'vazio não é erro de formato');
  assert.strictEqual(D.problem('email', 'a@b'), 'E-mail parece incompleto');
});

test('por extenso: números, reais e datas', () => {
  assert.strictEqual(D.numberWords(1500), 'mil e quinhentos');
  assert.strictEqual(D.numberWords(1999), 'mil, novecentos e noventa e nove');
  assert.strictEqual(D.numberWords(100), 'cem');
  assert.strictEqual(D.numberWords(101), 'cento e um');
  assert.strictEqual(D.numberWords(2300001), 'dois milhões, trezentos mil e um');
  assert.strictEqual(D.numberWords(1000000), 'um milhão');
  assert.strictEqual(D.moneyWords(1500), 'mil e quinhentos reais');
  assert.strictEqual(D.moneyWords(1), 'um real');
  assert.strictEqual(D.moneyWords(0.5), 'cinquenta centavos');
  assert.strictEqual(D.moneyWords(2350.01), 'dois mil, trezentos e cinquenta reais e um centavo');
  assert.strictEqual(D.moneyWords(1000000), 'um milhão de reais');
  assert.strictEqual(D.dateWords(D.parseDate('2026-12-16')), '16 de dezembro de 2026');
  assert.strictEqual(D.dateWords(D.parseDate('01/03/2027')), '1º de março de 2027');
});

test('valor final de cada campo no documento', () => {
  const f = (type) => ({ type, kind: 'value' });
  assert.strictEqual(D.finalValue(f('text'), 'joão da silva'), 'JOÃO DA SILVA', 'maiúsculas por padrão');
  assert.strictEqual(D.finalValue(f('text'), 'joão da silva', [], { upper: false }), 'joão da silva', 'desligável por campo');
  assert.strictEqual(D.finalValue(f('text'), 'JOÃO DA SILVA', ['titulo']), 'João da Silva');
  assert.strictEqual(D.finalValue(f('email'), 'a@b.com'), 'a@b.com', 'e-mail nunca em maiúsculas');
  assert.strictEqual(D.finalValue(f('date'), '2026-12-16'), '16/12/2026');
  assert.strictEqual(D.finalValue(f('date'), '2026-12-16', ['extenso']), '16 de dezembro de 2026');
  assert.strictEqual(D.finalValue(f('money'), '1.500,00'), 'R$ 1.500,00');
  assert.strictEqual(D.finalValue(f('money'), '1.500,00', ['reais']), 'R$ 1.500,00 (mil e quinhentos reais)');
  assert.strictEqual(D.finalValue(f('money'), '1.500,00', ['extenso']), 'mil e quinhentos reais');
  assert.strictEqual(D.finalValue(f('state'), 'São Paulo', ['sigla']), 'SP');
  assert.strictEqual(D.finalValue(f('state'), 'sp'), 'SÃO PAULO');
  assert.strictEqual(D.finalValue(f('text'), '12', ['extenso']), 'DOZE');
  assert.strictEqual(D.finalValue(f('text'), '   '), '');
});

test('dados para o documento e nome do arquivo', () => {
  const fields = D.buildFields([[{ value: 'nome' }, { value: 'valor|reais' }, { value: 'valor' }, { value: 'tem_fiador', loop: true, children: [] }]]);
  const data = D.buildData(fields, { nome: 'maria', valor: '10,00', tem_fiador: false }, {});
  assert.deepStrictEqual(data, { nome: 'MARIA', 'valor|reais': 'R$ 10,00 (dez reais)', valor: 'R$ 10,00', tem_fiador: false });
  assert.strictEqual(D.fileName('{modelo} - {{nome}}', 'Contrato', data), 'Contrato - MARIA');
  assert.strictEqual(D.fileName('{modelo} - {{nome}}', 'Contrato', { nome: '' }), 'Contrato', 'campo vazio não deixa " - " sobrando');
  assert.strictEqual(D.fileName('', 'Recibo', {}), 'Recibo_preenchido', 'padrão igual ao da ferramenta antiga');
  assert.strictEqual(D.fileName('{{nome}}/{{x}}', 'M', { nome: 'A:B' }), 'A_B_');
});

test('CEP e CNPJ preenchem só o próprio grupo', () => {
  const fields = D.buildFields([[
    { value: 'contratante_cep' }, { value: 'contratante_endereco' }, { value: 'contratante_cidade' }, { value: 'contratante_estado' },
    { value: 'contratada_cep' }, { value: 'contratada_cidade' }, { value: 'contratada_cnpj' }, { value: 'contratada_razao_social' },
    { value: 'contratada_nome_fantasia' }, { value: 'contratada_telefone' }, { value: 'contratada_endereco' }
  ]]);
  const cep = fields.find((f) => f.name === 'contratante_cep');
  const addr = D.fromViaCep({ cep: '18600-000', logradouro: 'Rua Amando de Barros', bairro: 'Centro', localidade: 'Botucatu', uf: 'SP' });
  assert.deepStrictEqual(D.cepFill(fields, cep, addr), {
    contratante_endereco: 'Rua Amando de Barros', contratante_cidade: 'Botucatu', contratante_estado: 'SÃO PAULO'
  });
  const company = D.fromBrasilApi({
    cnpj: '11222333000181', razao_social: 'ACME LTDA', nome_fantasia: 'ACME', ddd_telefone_1: '1438821234', descricao_tipo_de_logradouro: 'RUA',
    logradouro: 'DAS FLORES', numero: '10', complemento: 'SALA 2', municipio: 'BOTUCATU', uf: 'SP', cep: '18600000', capital_social: 50000
  });
  assert.strictEqual(company.telefone, '(14) 3882-1234');
  assert.strictEqual(company.capitalSocial, 'R$ 50.000,00');
  const fill = D.cnpjFill(fields, fields.find((f) => f.name === 'contratada_cnpj'), company);
  assert.strictEqual(fill.contratada_razao_social, 'ACME LTDA');
  assert.strictEqual(fill.contratada_nome_fantasia, 'ACME');
  assert.strictEqual(fill.contratada_endereco, 'RUA DAS FLORES, 10 - SALA 2');
  assert.strictEqual(fill.contratada_cep, '18600-000');
  assert.strictEqual(fill.contratante_cidade, undefined, 'não mexe no outro grupo');
  const rws = D.fromReceitaWs({ cnpj: '11.222.333/0001-81', nome: 'X', logradouro: 'AVENIDA BRASIL', numero: '5', municipio: 'BAURU', uf: 'SP', atividade_principal: [{ text: 'Comércio' }] });
  assert.strictEqual(rws.tipoLogradouro, 'AVENIDA');
  assert.strictEqual(rws.logradouro, 'BRASIL');
  assert.strictEqual(rws.atividadePrincipal, 'Comércio');
  assert.strictEqual(D.fromReceitaWs({ status: 'ERROR' }), null);
});

test('nomes amigáveis dos campos', () => {
  assert.strictEqual(D.humanize('cep'), 'CEP');
  assert.strictEqual(D.humanize('contratante_cpf'), 'Contratante CPF');
  assert.strictEqual(D.humanize('endereco'), 'Endereço');
  assert.strictEqual(D.humanize('razao_social'), 'Razão social');
  assert.strictEqual(D.humanize('data_emissao'), 'Data emissão');
  assert.strictEqual(D.humanize('nomeFantasia'), 'Nome fantasia');
});
