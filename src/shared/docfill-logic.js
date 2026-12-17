'use strict';
/**
 * Regras puras do Preenchedor de documentos (sem Electron): tipo de cada campo, grupos por prefixo,
 * máscaras, validação de CPF/CNPJ, valores por extenso, datas, nome do arquivo e preenchimento
 * por CEP/CNPJ. Funciona no processo principal e na tela (window.DocfillLogic).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DocfillLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const ESTADOS = {
    AC: 'ACRE', AL: 'ALAGOAS', AP: 'AMAPÁ', AM: 'AMAZONAS', BA: 'BAHIA', CE: 'CEARÁ', DF: 'DISTRITO FEDERAL', ES: 'ESPÍRITO SANTO',
    GO: 'GOIÁS', MA: 'MARANHÃO', MT: 'MATO GROSSO', MS: 'MATO GROSSO DO SUL', MG: 'MINAS GERAIS', PA: 'PARÁ', PB: 'PARAÍBA',
    PR: 'PARANÁ', PE: 'PERNAMBUCO', PI: 'PIAUÍ', RJ: 'RIO DE JANEIRO', RN: 'RIO GRANDE DO NORTE', RS: 'RIO GRANDE DO SUL',
    RO: 'RONDÔNIA', RR: 'RORAIMA', SC: 'SANTA CATARINA', SP: 'SÃO PAULO', SE: 'SERGIPE', TO: 'TOCANTINS'
  };
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const TYPES = ['text', 'date', 'cpf', 'cnpj', 'rg', 'cep', 'phone', 'email', 'money', 'address', 'neighborhood', 'city', 'state'];
  const TYPE_LABEL = {
    text: 'Texto', date: 'Data', cpf: 'CPF', cnpj: 'CNPJ', rg: 'RG', cep: 'CEP', phone: 'Telefone', email: 'E-mail', money: 'Valor (R$)',
    address: 'Endereço', neighborhood: 'Bairro', city: 'Cidade', state: 'Estado', condition: 'Parte opcional'
  };
  const MODS = ['maiusculo', 'minusculo', 'titulo', 'extenso', 'reais', 'sigla'];

  const deaccent = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');

  /** "valor|reais" → { raw, name: 'valor', mods: ['reais'] } (espaços em volta não importam). */
  function parseTag(raw) {
    const parts = String(raw).split('|').map((p) => p.trim());
    const name = parts.shift();
    const mods = parts.map((m) => deaccent(m).toLowerCase()).filter(Boolean);
    return { raw: String(raw), name, mods };
  }

  /** Palavras do nome do campo: "contratanteNome_Fiador-2" → ['contratante','nome','fiador','2'] */
  function tokens(name) {
    return deaccent(String(name).replace(/([a-z])([A-Z])/g, '$1 $2'))
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  }

  const has = (tk, ...words) => words.some((w) => tk.includes(w));
  const DATE_WORDS = ['data', 'date', 'dt', 'nascimento', 'vencimento', 'emissao', 'validade', 'assinatura', 'admissao', 'demissao', 'expedicao'];
  const MONEY_WORDS = ['valor', 'preco', 'salario', 'quantia', 'mensalidade', 'aluguel', 'honorarios', 'multa', 'parcela', 'remuneracao', 'reais'];

  /** Tipo do campo pelas palavras inteiras do nome (cargo não é RG, candidata não é data, hotel não é telefone). */
  function detectType(name) {
    const tk = tokens(name);
    if (has(tk, 'cnpj')) return 'cnpj';
    if (has(tk, 'cpf')) return 'cpf';
    if (has(tk, 'rg', 'identidade')) return 'rg';
    if (has(tk, 'cep')) return 'cep';
    if (has(tk, 'email') || (tk.includes('e') && tk.includes('mail'))) return 'email';
    if (has(tk, 'telefone', 'celular', 'fone', 'tel', 'whatsapp', 'whats')) return 'phone';
    if (has(tk, ...DATE_WORDS)) return 'date';
    if (has(tk, ...MONEY_WORDS)) return 'money';
    if (has(tk, 'endereco', 'rua', 'logradouro', 'avenida')) return 'address';
    if (has(tk, 'bairro')) return 'neighborhood';
    if (has(tk, 'cidade', 'municipio')) return 'city';
    if (has(tk, 'uf') || (has(tk, 'estado') && !has(tk, 'civil'))) return 'state';
    return 'text';
  }

  // Primeiras palavras que descrevem o dado (não são "dono" de um grupo)
  const NOT_GROUP = new Set([
    'data', 'nome', 'numero', 'valor', 'cpf', 'cnpj', 'rg', 'cep', 'email', 'telefone', 'celular', 'endereco', 'rua', 'logradouro',
    'bairro', 'cidade', 'estado', 'uf', 'razao', 'tipo', 'dt', 'nr', 'num', 'total', 'quantidade', 'qtd', 'mes', 'ano', 'dia', 'hora', 'e'
  ]);

  /**
   * Grupos por prefixo: "contratante_nome", "contratante_cep" → grupo "contratante".
   * Só vira grupo se pelo menos 2 campos começam igual. Devolve { campo: { group, base } }.
   */
  function groupFields(names) {
    const first = new Map();
    for (const n of names) {
      const tk = tokens(n);
      if (tk.length < 2 || NOT_GROUP.has(tk[0]) || /^\d+$/.test(tk[0])) continue;
      first.set(tk[0], (first.get(tk[0]) || 0) + 1);
    }
    const out = {};
    for (const n of names) {
      const tk = tokens(n);
      if (tk.length >= 2 && (first.get(tk[0]) || 0) >= 2) out[n] = { group: tk[0], base: tk.slice(1).join('_') };
      else out[n] = { group: '', base: tk.join('_') || n };
    }
    return out;
  }

  const ACRONYMS = new Set(['cpf', 'cnpj', 'cep', 'rg', 'uf', 'cnae', 'ie', 'pis', 'nis', 'cnh', 'oab', 'crm', 'cei', 'nit']);
  const ACCENTS = {
    endereco: 'endereço', numero: 'número', razao: 'razão', municipio: 'município', observacao: 'observação', observacoes: 'observações',
    emissao: 'emissão', admissao: 'admissão', demissao: 'demissão', expedicao: 'expedição', descricao: 'descrição', situacao: 'situação',
    servico: 'serviço', servicos: 'serviços', preco: 'preço', salario: 'salário', orgao: 'órgão', funcao: 'função', profissao: 'profissão',
    nacionalidade: 'nacionalidade', responsavel: 'responsável', inicio: 'início', termino: 'término', periodo: 'período', codigo: 'código',
    titulo: 'título', mes: 'mês', referencia: 'referência', honorarios: 'honorários', fundacao: 'fundação', conjuge: 'cônjuge'
  };
  /** "contratante" → "Contratante"; "data_assinatura" → "Data assinatura"; "cep" → "CEP"; "endereco" → "Endereço" */
  function humanize(s) {
    const words = String(s).replace(/[_\-.]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    const t = words
      .map((w) => {
        const k = deaccent(w).toLowerCase();
        if (ACRONYMS.has(k)) return k.toUpperCase();
        return ACCENTS[k] || w.toLowerCase();
      })
      .join(' ');
    return t ? t[0].toUpperCase() + t.slice(1) : '';
  }

  /* ---------------- campos a partir das tags do documento ---------------- */

  /**
   * Junta as tags de vários modelos (getAllStructuredTags do docxtemplater, já simplificadas para
   * [{ value, loop, children }]) numa lista de campos únicos, na ordem em que aparecem.
   */
  function buildFields(tagLists) {
    const fields = [];
    const seen = new Map();
    const addTag = (raw, parent, isLoop) => {
      const t = parseTag(raw);
      if (!t.name) return;
      const key = isLoop ? '#' + t.name : t.name;
      let f = seen.get(key);
      if (!f) {
        f = { name: t.name, kind: isLoop ? 'condition' : 'value', mods: [], raws: [], parent: parent || '' };
        seen.set(key, f);
        fields.push(f);
      }
      if (!f.raws.includes(t.raw)) f.raws.push(t.raw);
      for (const m of t.mods) if (!f.mods.includes(m)) f.mods.push(m);
    };
    const walk = (list, parent) => {
      for (const tag of list || []) {
        if (tag.loop) {
          addTag(tag.value, parent, true);
          walk(tag.children, parseTag(tag.value).name);
        } else addTag(tag.value, parent, false);
      }
    };
    for (const l of tagLists) walk(l, '');
    const groups = groupFields(fields.filter((f) => f.kind === 'value').map((f) => f.name));
    for (const f of fields) {
      const g = groups[f.name] || { group: '', base: tokens(f.name).join('_') };
      f.group = g.group;
      f.base = g.base;
      f.type = f.kind === 'condition' ? 'condition' : detectType(f.name);
    }
    return orderFields(fields);
  }

  /** Ordem: por grupo (na ordem em que aparecem), CNPJ e CEP primeiro dentro de cada grupo. */
  function orderFields(fields) {
    const groupOrder = [];
    for (const f of fields) if (!groupOrder.includes(f.group)) groupOrder.push(f.group);
    // campos sem grupo por último, para os blocos "Contratante", "Contratada"... ficarem em cima
    groupOrder.sort((a, b) => (a === '' ? 1 : 0) - (b === '' ? 1 : 0));
    const rank = (f) => (f.type === 'cnpj' ? 0 : f.type === 'cep' ? 1 : f.type === 'condition' ? 3 : 2);
    const out = [];
    for (const g of groupOrder) {
      const inG = fields.filter((f) => f.group === g);
      inG.forEach((f, i) => (f._i = i));
      inG.sort((a, b) => rank(a) - rank(b) || a._i - b._i);
      inG.forEach((f) => delete f._i);
      out.push(...inG);
    }
    return out;
  }

  /* ---------------- máscaras (enquanto digita) ---------------- */

  const digits = (v) => String(v || '').replace(/\D/g, '');
  function mask(value, pattern) {
    const d = digits(value);
    let out = '';
    let i = 0;
    for (const c of pattern) {
      if (i >= d.length) break;
      if (c === '0') out += d[i++];
      else out += c;
    }
    return out;
  }

  function formatInput(type, value) {
    const v = String(value || '');
    switch (type) {
      case 'cpf':
        return mask(v, '000.000.000-00');
      case 'cnpj':
        return mask(v, '00.000.000/0000-00');
      case 'cep':
        return mask(v, '00000-000');
      case 'rg': {
        // RG varia por estado: formata só o padrão comum de 9 dígitos (SP) e aceita X no final
        const raw = v.toUpperCase().replace(/[^0-9X]/g, '');
        if (/^\d{8}[0-9X]$/.test(raw)) return `${raw.slice(0, 2)}.${raw.slice(2, 5)}.${raw.slice(5, 8)}-${raw[8]}`;
        return v.toUpperCase();
      }
      case 'phone': {
        const d = digits(v);
        if (d.length <= 10) return mask(d, '(00) 0000-0000');
        return mask(d, '(00) 00000-0000');
      }
      case 'money': {
        const d = digits(v).replace(/^0+(?=\d)/, '');
        if (!d) return '';
        const n = d.padStart(3, '0');
        const int = n.slice(0, -2).replace(/^0+(?=\d)/, '');
        return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${n.slice(-2)}`;
      }
      case 'email':
        return v.toLowerCase().trim();
      default:
        return v;
    }
  }

  /* ---------------- validação ---------------- */

  function validCPF(v) {
    const c = digits(v);
    if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
    for (const len of [9, 10]) {
      let sum = 0;
      for (let i = 0; i < len; i++) sum += +c[i] * (len + 1 - i);
      let r = (sum * 10) % 11;
      if (r === 10) r = 0;
      if (r !== +c[len]) return false;
    }
    return true;
  }

  function validCNPJ(v) {
    const c = digits(v);
    if (c.length !== 14 || /^(\d)\1{13}$/.test(c)) return false;
    for (const len of [12, 13]) {
      let sum = 0;
      let pos = len - 7;
      for (let i = 0; i < len; i++) {
        sum += +c[i] * pos--;
        if (pos < 2) pos = 9;
      }
      const r = sum % 11 < 2 ? 0 : 11 - (sum % 11);
      if (r !== +c[len]) return false;
    }
    return true;
  }

  const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());

  /** Problema do valor digitado (texto curto) ou null. */
  function problem(type, value) {
    const v = String(value || '').trim();
    if (!v) return null;
    if (type === 'cpf' && !validCPF(v)) return 'CPF inválido (confira os dígitos)';
    if (type === 'cnpj' && !validCNPJ(v)) return 'CNPJ inválido (confira os dígitos)';
    if (type === 'cep' && digits(v).length !== 8) return 'CEP precisa de 8 números';
    if (type === 'email' && !validEmail(v)) return 'E-mail parece incompleto';
    if (type === 'phone' && ![10, 11].includes(digits(v).length)) return 'Telefone precisa de DDD + número';
    return null;
  }

  /* ---------------- por extenso ---------------- */

  const UNI = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
  const DEZ = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
  const CEN = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

  function upTo999(n) {
    if (n === 0) return '';
    if (n === 100) return 'cem';
    const c = Math.floor(n / 100);
    const r = n % 100;
    const parts = [];
    if (c) parts.push(CEN[c]);
    if (r) parts.push(r < 20 ? UNI[r] : DEZ[Math.floor(r / 10)] + (r % 10 ? ' e ' + UNI[r % 10] : ''));
    return parts.join(' e ');
  }

  /** Número inteiro por extenso ("mil e quinhentos", "dois milhões, trezentos mil e um"). */
  function numberWords(num) {
    let n = Math.floor(Math.abs(Number(num) || 0));
    if (n === 0) return 'zero';
    const scales = [
      ['', ''],
      ['mil', 'mil'],
      ['milhão', 'milhões'],
      ['bilhão', 'bilhões'],
      ['trilhão', 'trilhões']
    ];
    const groups = [];
    while (n > 0) {
      groups.push(n % 1000);
      n = Math.floor(n / 1000);
    }
    const parts = [];
    for (let i = groups.length - 1; i >= 0; i--) {
      const g = groups[i];
      if (!g) continue;
      let txt;
      if (i === 1) txt = g === 1 ? 'mil' : `${upTo999(g)} mil`;
      else if (i > 1) txt = `${upTo999(g)} ${g === 1 ? scales[i][0] : scales[i][1]}`;
      else txt = upTo999(g);
      parts.push({ txt, g, i });
    }
    // "e" antes do último grupo quando ele é < 100 ou centena redonda; senão vírgula
    let out = '';
    parts.forEach((p, k) => {
      if (k === 0) out = p.txt;
      else {
        const last = k === parts.length - 1;
        const useE = last && (p.g < 100 || p.g % 100 === 0);
        out += (useE ? ' e ' : ', ') + p.txt;
      }
    });
    return out;
  }

  /** "1.500,50" → 1500.5 */
  function parseMoney(v) {
    const s = String(v || '').replace(/[R$\s]/g, '');
    if (!s) return null;
    const n = s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.')) : Number(s);
    return Number.isFinite(n) ? n : null;
  }

  function formatBRL(n) {
    return 'R$ ' + n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  /** 1500.5 → "mil e quinhentos reais e cinquenta centavos"; 1000000 → "um milhão de reais" */
  function moneyWords(n) {
    const cents = Math.round(Math.abs(n) * 100);
    const int = Math.floor(cents / 100);
    const c = cents % 100;
    const parts = [];
    if (int) {
      const w = numberWords(int);
      const de = int % 1000000 === 0 ? ' de' : '';
      parts.push(`${w}${de} ${int === 1 ? 'real' : 'reais'}`);
    }
    if (c) parts.push(`${numberWords(c)} ${c === 1 ? 'centavo' : 'centavos'}`);
    return parts.length ? parts.join(' e ') : 'zero real';
  }

  /** "2026-12-16" → "16/12/2026" (também aceita já em dd/mm/aaaa) */
  function parseDate(v) {
    const s = String(v || '').trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return { y: +m[1], m: +m[2], d: +m[3] };
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return { y: +m[3], m: +m[2], d: +m[1] };
    return null;
  }
  const p2 = (n) => String(n).padStart(2, '0');
  function dateWords(dt) {
    return `${dt.d === 1 ? '1º' : dt.d} de ${MESES[dt.m - 1]} de ${dt.y}`;
  }

  const SMALL = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o', 'para', 'com']);
  function titleCase(s) {
    return String(s)
      .toLowerCase()
      .split(/(\s+)/)
      .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
      .join('');
  }

  function siglaOf(v) {
    const s = deaccent(String(v || '').trim()).toUpperCase();
    if (ESTADOS[s]) return s;
    for (const [uf, name] of Object.entries(ESTADOS)) if (deaccent(name) === s) return uf;
    return String(v || '').toUpperCase();
  }
  function estadoCompleto(v) {
    const s = String(v || '').trim().toUpperCase();
    return ESTADOS[s] || s;
  }

  /**
   * Texto final de um campo no documento.
   * opts.upper: maiúsculas ligadas para esse campo (padrão para texto); os modificadores da tag mandam mais.
   */
  function finalValue(field, value, mods = [], opts = {}) {
    const type = field.type;
    let v = value == null ? '' : String(value);
    if (!v.trim()) return '';
    v = v.trim();
    if (type === 'date') {
      const dt = parseDate(v);
      if (dt) v = mods.includes('extenso') ? dateWords(dt) : `${p2(dt.d)}/${p2(dt.m)}/${dt.y}`;
    } else if (type === 'money') {
      const n = parseMoney(v);
      if (n != null) {
        if (mods.includes('reais')) v = `${formatBRL(n)} (${moneyWords(n)})`;
        else if (mods.includes('extenso')) v = moneyWords(n);
        else v = formatBRL(n);
      }
    } else if (type === 'state') {
      if (mods.includes('sigla')) v = siglaOf(v);
      else v = estadoCompleto(v);
    } else if (mods.includes('extenso') && /^\d+$/.test(v.replace(/\./g, ''))) {
      v = numberWords(Number(v.replace(/\./g, '')));
    }
    const textual = !['email', 'date', 'money'].includes(type);
    if (mods.includes('maiusculo')) v = v.toUpperCase();
    else if (mods.includes('minusculo')) v = v.toLowerCase();
    else if (mods.includes('titulo')) v = titleCase(v);
    else if (textual && opts.upper !== false) v = v.toUpperCase();
    return v;
  }

  /**
   * Dados para o docxtemplater: uma chave por tag escrita no documento (com modificadores),
   * partes opcionais como verdadeiro/falso. values: { nomeDoCampo: valor digitado }.
   */
  function buildData(fields, values, upperByField = {}) {
    const data = {};
    for (const f of fields) {
      if (f.kind === 'condition') {
        for (const raw of f.raws) data[raw.trim()] = !!values[f.name];
        continue;
      }
      for (const raw of f.raws) {
        const t = parseTag(raw);
        data[raw.trim()] = finalValue(f, values[f.name], t.mods, { upper: upperByField[f.name] !== false });
      }
    }
    return data;
  }

  /* ---------------- nome do arquivo ---------------- */

  function safeName(s) {
    return String(s).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 150);
  }

  /**
   * "{modelo} - {{contratante_nome}}" → "Contrato - JOÃO DA SILVA". Campo vazio some (sem sobrar " - ").
   * data: resultado de buildData (texto final de cada campo).
   */
  function fileName(pattern, modelName, data) {
    const pat = String(pattern || '{modelo}_preenchido');
    let out = pat.replace(/\{modelo\}/gi, modelName).replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_m, k) => {
      const v = data[k.trim()];
      return typeof v === 'string' ? v : '';
    });
    out = out.replace(/(\s*[-–_]\s*){2,}/g, ' - ').replace(/^[\s\-–_]+|[\s\-–_]+$/g, '');
    return safeName(out) || safeName(modelName) || 'documento';
  }

  /* ---------------- CEP e CNPJ ---------------- */

  function fromViaCep(j) {
    if (!j || j.erro) return null;
    return { cep: j.cep || '', logradouro: j.logradouro || '', bairro: j.bairro || '', cidade: j.localidade || '', uf: j.uf || '', estado: estadoCompleto(j.uf || ''), complemento: j.complemento || '' };
  }

  function phoneFrom(s) {
    const d = digits(s);
    if (d.length < 10) return s || '';
    return formatInput('phone', d.slice(0, 11));
  }

  function fromBrasilApi(j) {
    if (!j || !j.cnpj) return null;
    return {
      cnpj: formatInput('cnpj', j.cnpj), razaoSocial: j.razao_social || '', nomeFantasia: j.nome_fantasia || '',
      atividadePrincipal: j.cnae_fiscal_descricao || '', situacao: j.descricao_situacao_cadastral || '',
      telefone: j.ddd_telefone_1 ? phoneFrom(j.ddd_telefone_1) : '', email: (j.email || '').toLowerCase(),
      dataAbertura: j.data_inicio_atividade || '', naturezaJuridica: j.natureza_juridica || '', porte: j.porte || j.descricao_porte || '',
      capitalSocial: j.capital_social != null && j.capital_social !== '' ? formatBRL(Number(j.capital_social)) : '',
      tipoLogradouro: j.descricao_tipo_de_logradouro || '', logradouro: j.logradouro || '', numero: j.numero || '', complemento: j.complemento || '',
      bairro: j.bairro || '', cidade: j.municipio || '', uf: j.uf || '', estado: estadoCompleto(j.uf || ''), cep: j.cep ? formatInput('cep', j.cep) : ''
    };
  }

  function fromReceitaWs(j) {
    if (!j || j.status === 'ERROR' || !j.cnpj) return null;
    const [tipo, ...resto] = String(j.logradouro || '').split(' ');
    const tipos = ['RUA', 'AVENIDA', 'AV', 'TRAVESSA', 'ALAMEDA', 'RODOVIA', 'ESTRADA', 'PRACA', 'PRAÇA', 'R', 'VIA', 'LARGO'];
    const hasTipo = tipos.includes(deaccent(tipo || '').toUpperCase().replace('.', ''));
    return {
      cnpj: j.cnpj, razaoSocial: j.nome || '', nomeFantasia: j.fantasia || '',
      atividadePrincipal: (j.atividade_principal && j.atividade_principal[0] && j.atividade_principal[0].text) || '',
      situacao: j.situacao || '', telefone: j.telefone || '', email: (j.email || '').toLowerCase(), dataAbertura: j.abertura || '',
      naturezaJuridica: j.natureza_juridica || '', porte: j.porte || '', capitalSocial: j.capital_social ? formatBRL(Number(j.capital_social)) : '',
      tipoLogradouro: hasTipo ? tipo : '', logradouro: hasTipo ? resto.join(' ') : j.logradouro || '', numero: j.numero || '',
      complemento: j.complemento || '', bairro: j.bairro || '', cidade: j.municipio || '', uf: j.uf || '', estado: estadoCompleto(j.uf || ''),
      cep: j.cep ? formatInput('cep', j.cep) : ''
    };
  }

  /** Endereço numa linha: "RUA DAS FLORES, 123 - SALA 2" */
  function enderecoCompleto(c) {
    if (!c.logradouro) return '';
    return `${[c.tipoLogradouro, c.logradouro].filter(Boolean).join(' ')}, ${c.numero || 'S/N'}${c.complemento ? ' - ' + c.complemento : ''}`;
  }

  /**
   * Campos que o CEP preenche: só os do mesmo grupo (contratante_cep → contratante_*).
   * Devolve { nomeDoCampo: valor }.
   */
  function cepFill(fields, cepField, addr) {
    const out = {};
    for (const f of fields) {
      if (f.kind !== 'value' || f.group !== cepField.group || f.name === cepField.name) continue;
      if (f.type === 'address') out[f.name] = addr.logradouro;
      else if (f.type === 'neighborhood') out[f.name] = addr.bairro;
      else if (f.type === 'city') out[f.name] = addr.cidade;
      else if (f.type === 'state') out[f.name] = addr.estado;
    }
    return out;
  }

  /** Campos que o CNPJ preenche (mesmo grupo), pelo nome: razão social, fantasia, endereço, telefone... */
  function cnpjFill(fields, cnpjField, c) {
    const out = {};
    for (const f of fields) {
      if (f.kind !== 'value' || f.group !== cnpjField.group || f.name === cnpjField.name) continue;
      const tk = tokens(f.base || f.name);
      let v;
      if (has(tk, 'fantasia')) v = c.nomeFantasia || c.razaoSocial;
      else if (has(tk, 'razao', 'social', 'empresa') || (tk.length === 1 && tk[0] === 'nome')) v = c.razaoSocial;
      else if (has(tk, 'atividade', 'ramo', 'cnae')) v = c.atividadePrincipal;
      else if (has(tk, 'situacao')) v = c.situacao;
      else if (f.type === 'phone') v = c.telefone;
      else if (f.type === 'email') v = c.email;
      else if (has(tk, 'abertura', 'fundacao')) v = c.dataAbertura;
      else if (has(tk, 'natureza', 'juridica')) v = c.naturezaJuridica;
      else if (has(tk, 'porte')) v = c.porte;
      else if (has(tk, 'capital')) v = c.capitalSocial;
      else if (has(tk, 'tipo') && f.type === 'address') v = c.tipoLogradouro;
      else if (f.type === 'address') v = has(tk, 'nome') ? c.logradouro : enderecoCompleto(c);
      else if (has(tk, 'numero')) v = c.numero;
      else if (has(tk, 'complemento')) v = c.complemento;
      else if (f.type === 'neighborhood') v = c.bairro;
      else if (f.type === 'city') v = c.cidade;
      else if (f.type === 'state') v = c.estado;
      else if (f.type === 'cep') v = c.cep;
      if (v) out[f.name] = v;
    }
    return out;
  }

  /** Data de abertura etc. vêm como "2020-05-01": deixa no formato do campo de data. */
  function normalizeForInput(field, value) {
    if (field.type === 'date') {
      const dt = parseDate(value);
      return dt ? `${dt.y}-${p2(dt.m)}-${p2(dt.d)}` : '';
    }
    return formatInput(field.type, value);
  }


  /* ---------------- pastas de modelos ---------------- */

  /** "  Contratos / Aluguel/ " → "Contratos/Aluguel" ('' = fora de pasta) */
  function normFolder(p) {
    return String(p || '')
      .split(/[\\/]+/)
      .map((x) => x.replace(/\s+/g, ' ').trim().slice(0, 60))
      .filter(Boolean)
      .join('/');
  }
  const folderParent = (p) => (normFolder(p).includes('/') ? normFolder(p).replace(/\/[^/]*$/, '') : '');
  const folderName = (p) => normFolder(p).split('/').pop() || '';
  /** p está dentro de base (ou é base)? */
  const inFolder = (p, base) => p === base || String(p).startsWith(base + '/');
  /** Troca o começo do caminho ao renomear/mover uma pasta. */
  function renameFolderPath(p, from, to) {
    if (!inFolder(p, from)) return p;
    return normFolder(to + String(p).slice(from.length));
  }

  /** Todas as pastas, incluindo as "pais" implícitas, em ordem alfabética. */
  function allFolders(folders, templates) {
    const set = new Set();
    const add = (f) => {
      let p = normFolder(f);
      while (p) {
        set.add(p);
        p = folderParent(p);
      }
    };
    (folders || []).forEach(add);
    (templates || []).forEach((t) => add(t.folder));
    return [...set].sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
  }

  /** Árvore para a lateral: { folders: [{ path, name, folders, templates }], templates: [fora de pasta] } */
  function folderTree(folders, templates) {
    const nodes = new Map();
    const root = { path: '', name: '', folders: [], templates: [] };
    nodes.set('', root);
    const list = allFolders(folders, templates);
    for (const p of list) nodes.set(p, { path: p, name: folderName(p), folders: [], templates: [] });
    for (const p of list) nodes.get(folderParent(p)).folders.push(nodes.get(p));
    const byName = (a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
    for (const t of templates || []) (nodes.get(normFolder(t.folder)) || root).templates.push(t);
    for (const n of nodes.values()) {
      n.folders.sort(byName);
      n.templates.sort(byName);
    }
    return root;
  }

  /* ---------------- lote (planilha) ---------------- */

  /** CSV do Excel brasileiro: separador ";" ou ",", aspas, quebras de linha dentro de aspas. */
  function parseCSV(text) {
    const t = String(text || '').replace(/^﻿/, '');
    const firstLine = t.split(/\r?\n/)[0] || '';
    const count = (c) => firstLine.split(c).length - 1;
    const sep = count(';') >= count(',') && count(';') > 0 ? ';' : count('\t') > count(',') ? '\t' : ',';
    const rows = [];
    let row = [];
    let cell = '';
    let q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) {
        if (c === '"' && t[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === sep) {
        row.push(cell);
        cell = '';
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && t[i + 1] === '\n') i++;
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else cell += c;
    }
    if (cell !== '' || row.length) {
      row.push(cell);
      rows.push(row);
    }
    return rows;
  }

  const STOP = new Set(['de', 'do', 'da', 'dos', 'das', 'e', 'o', 'a', 'para']);
  const clean = (list) => list.filter((x) => !STOP.has(x));
  const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

  /**
   * Liga cada campo a uma coluna pelo nome: "Nome do contratante" ↔ contratante_nome, "CPF" ↔ o único campo de CPF.
   * Devolve { nomeDoCampo: índiceDaColuna }.
   */
  function matchColumns(fields, headers) {
    const map = {};
    const used = new Set();
    const hs = headers.map((h) => clean(tokens(h)));
    const vals = fields.filter((f) => f.kind === 'value' || f.kind === 'condition');
    for (const f of vals) {
      const ft = clean(tokens(f.name));
      const i = hs.findIndex((h, k) => !used.has(k) && h.length && sameSet(h, ft));
      if (i >= 0) {
        map[f.name] = i;
        used.add(i);
      }
    }
    for (const f of vals) {
      if (map[f.name] != null || !f.group) continue;
      const bt = clean(tokens(f.base));
      const twins = vals.filter((g) => sameSet(clean(tokens(g.base || g.name)), bt));
      if (twins.length !== 1) continue;
      const i = hs.findIndex((h, k) => !used.has(k) && h.length && sameSet(h, bt));
      if (i >= 0) {
        map[f.name] = i;
        used.add(i);
      }
    }
    return map;
  }

  const p2b = (n) => String(n).padStart(2, '0');
  /** Número de série de data do Excel → "2026-12-16" */
  function excelDate(serial) {
    const d = new Date(Math.round((Number(serial) - 25569) * 86400000));
    return `${d.getUTCFullYear()}-${p2b(d.getUTCMonth() + 1)}-${p2b(d.getUTCDate())}`;
  }

  /** Valor de uma célula no formato do campo (como se a pessoa tivesse digitado). */
  function cellValue(field, v) {
    if (v == null) return field.kind === 'condition' ? false : '';
    if (field.kind === 'condition') return /^(sim|s|x|1|true|verdadeiro|yes|ok)$/i.test(String(v).trim());
    if (typeof v === 'string') v = v.trim();
    if (v === '') return '';
    const t = field.type;
    if (t === 'date') {
      if (typeof v === 'number') return v > 20000 && v < 80000 ? excelDate(v) : '';
      const dt = parseDate(v);
      return dt ? `${dt.y}-${p2b(dt.m)}-${p2b(dt.d)}` : String(v);
    }
    if (t === 'money') {
      const n = typeof v === 'number' ? v : parseMoney(v);
      return n == null ? String(v) : formatInput('money', String(Math.round(n * 100)));
    }
    const pad = { cpf: 11, cnpj: 14, cep: 8 }[t];
    if (pad) {
      const d = digits(typeof v === 'number' ? Math.round(v).toString() : v);
      return formatInput(t, d && d.length < pad ? d.padStart(pad, '0') : d);
    }
    if (['phone', 'rg', 'email'].includes(t)) return formatInput(t, String(v));
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v).replace('.', ',');
    return String(v);
  }

  /**
   * Linhas da planilha → lista de valores do formulário, uma por documento.
   * Célula vazia usa o valor do formulário (base). Linhas sem nada nas colunas ligadas são puladas.
   */
  function rowsToValues(fields, rows, mapping, base = {}) {
    const out = [];
    const mapped = Object.entries(mapping).filter(([, i]) => i != null && i >= 0);
    rows.forEach((row, idx) => {
      const filled = mapped.some(([, i]) => row[i] != null && String(row[i]).trim() !== '');
      if (!filled) return;
      const values = { ...base };
      for (const [name, i] of mapped) {
        const f = fields.find((x) => x.name === name);
        if (!f) continue;
        const v = cellValue(f, row[i]);
        if (f.kind === 'condition') {
          if (row[i] != null && String(row[i]).trim() !== '') values[name] = v;
        } else if (v !== '') values[name] = v;
      }
      out.push({ row: idx + 2, values }); // +2: a linha 1 é o cabeçalho
    });
    return out;
  }


  /* ---------------- pegar da tela (texto lido pelo OCR) ---------------- */

  /** Corrige letras que o OCR confunde com números dentro de trechos numéricos (O→0, l/I→1, S→5, B→8). */
  function ocrDigits(s) {
    return String(s).replace(/[0-9OoIlL|SsBZ.\-/\s]{6,}/g, (chunk) => {
      const digitsCount = (chunk.match(/\d/g) || []).length;
      if (digitsCount < Math.ceil(chunk.replace(/[\s.\-/]/g, '').length * 0.6)) return chunk;
      return chunk.replace(/[Oo]/g, '0').replace(/[IlL|]/g, '1').replace(/[Ss]/g, '5').replace(/B/g, '8').replace(/Z/g, '2');
    });
  }

  const uniq = (a) => [...new Set(a)];

  /**
   * Tudo que dá para reconhecer num texto lido da tela: { cpf, cnpj, cep, phone, email, date, money, lines }.
   * CPF e CNPJ só entram se os dígitos conferem (não confunde com telefone ou outro número).
   */
  function extractAll(text) {
    const raw = String(text || '');
    const t = ocrDigits(raw);
    const out = { cpf: [], cnpj: [], cep: [], phone: [], email: [], date: [], money: [], lines: [] };
    for (const m of t.matchAll(/\b\d{2}[.\s]?\d{3}[.\s]?\d{3}\s?\/?\s?\d{4}\s?-?\s?\d{2}\b/g)) {
      const d = digits(m[0]);
      if (d.length === 14 && validCNPJ(d)) out.cnpj.push(formatInput('cnpj', d));
    }
    for (const m of t.matchAll(/\b\d{3}[.\s]?\d{3}[.\s]?\d{3}\s?-?\s?\d{2}\b/g)) {
      const d = digits(m[0]);
      if (d.length === 11 && validCPF(d) && !out.cnpj.some((c) => digits(c).includes(d))) out.cpf.push(formatInput('cpf', d));
    }
    for (const m of t.matchAll(/(?:CEP[:\s]*)?\b(\d{5})[-.\s]?(\d{3})\b/gi)) {
      const d = m[1] + m[2];
      const before = t[m.index - 1] || ' ';
      const after = t[m.index + m[0].length] || ' ';
      // CEP com hífen ou precedido de "CEP"; não pega pedaço de CPF/CNPJ/telefone (número grudado antes ou depois)
      if ((/-/.test(m[0]) || /cep/i.test(m[0])) && !/[\d.\/-]/.test(before) && !/[\d-]/.test(after)) out.cep.push(formatInput('cep', d));
    }
    for (const m of t.matchAll(/(?:\(?\b(\d{2})\)?[\s.-]*)(9?\d{4})[\s.-]?(\d{4})\b/g)) {
      const d = m[1] + m[2] + m[3];
      if ((d.length === 10 || d.length === 11) && /[\s()-]/.test(m[0]) && !out.cpf.some((c) => digits(c).includes(d))) out.phone.push(formatInput('phone', d));
    }
    for (const m of raw.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) out.email.push(m[0].toLowerCase());
    for (const m of t.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) {
      const d = +m[1];
      const mo = +m[2];
      if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) out.date.push(`${m[3]}-${p2(mo)}-${p2(d)}`);
    }
    for (const m of t.matchAll(/R\$\s*([\d.]+,\d{2})\b/g)) out.money.push(formatInput('money', digits(m[1])));
    out.lines = raw.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 1);
    for (const k of Object.keys(out)) out[k] = uniq(out[k]);
    return out;
  }

  /** Opções para preencher UM campo com o que foi lido (a primeira é a melhor). */
  function screenCandidates(type, text) {
    const all = extractAll(text);
    if (['cpf', 'cnpj', 'cep', 'phone', 'email', 'date', 'money'].includes(type)) return all[type];
    if (type === 'rg') {
      const m = [...ocrDigits(text).matchAll(/\b\d{1,2}\.?\d{3}\.?\d{3}-?[\dXx]\b/g)].map((x) => formatInput('rg', x[0]));
      return uniq(m);
    }
    // texto, endereço, cidade...: cada linha, e tudo junto se forem poucas linhas
    const lines = all.lines;
    if (lines.length > 1 && lines.length <= 4) return [...lines, lines.join(' ')];
    return lines;
  }

  /**
   * "Pegar da tela" num bloco: preenche os campos VAZIOS do grupo com o que tem tipo reconhecível.
   * Devolve { nomeDoCampo: valor }.
   */
  function screenFill(fields, group, text, values = {}) {
    const all = extractAll(text);
    const used = {};
    const out = {};
    for (const f of fields) {
      if (f.kind !== 'value' || f.group !== group || f.parent) continue;
      if (String(values[f.name] || '').trim()) continue;
      const list = all[f.type];
      if (!list || !['cpf', 'cnpj', 'cep', 'phone', 'email', 'date', 'money'].includes(f.type)) continue;
      const i = used[f.type] || 0;
      if (list[i]) {
        out[f.name] = list[i];
        used[f.type] = i + 1;
      }
    }
    return out;
  }

  return {
    ESTADOS, ocrDigits, extractAll, screenCandidates, screenFill, normFolder, folderParent, folderName, inFolder, renameFolderPath, allFolders, folderTree, parseCSV, matchColumns,
    excelDate, cellValue, rowsToValues, TYPES, TYPE_LABEL, MODS, parseTag, tokens, detectType, groupFields, humanize, buildFields, orderFields, formatInput,
    validCPF, validCNPJ, validEmail, problem, numberWords, moneyWords, parseMoney, formatBRL, parseDate, dateWords, titleCase, siglaOf,
    estadoCompleto, finalValue, buildData, fileName, safeName, fromViaCep, fromBrasilApi, fromReceitaWs, enderecoCompleto, cepFill, cnpjFill,
    normalizeForInput
  };
});
