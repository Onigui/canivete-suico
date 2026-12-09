'use strict';
/**
 * Motor da Calculadora de rascunho: cada linha de texto vira uma conta, do jeito brasileiro.
 *
 *   aluguel 1.200 + luz 180        → 1.380        (palavras soltas são só rótulos)
 *   R$ 350 - 15%                    → R$ 297,50
 *   15% de 200                      → 30
 *   8h30 até 17h45                  → 9h15
 *   9h15 * 22                       → 203h30
 *   hoje + 45 dias                  → 23/01/2027 (sáb)
 *   25/12 - hoje                    → 16 dias
 *   1.200 em 10x                    → 10x de 120
 *   R$ 1.200 em 10x 2% a.m.         → 10x de R$ 133,59
 *   salario = 3.500 / total / anterior / média
 *
 * Funciona no navegador e no Node (testes). Nada aqui usa a internet.
 */
(function (root) {
  /* ---------------- leitura da linha (tokens) ---------------- */

  const RE = {
    space: /^\s+/,
    money: /^r\$\s*/,
    date: /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?![\d/])/,
    clock: /^(\d{1,2}):(\d{2})(?![\d:])/,
    hm: /^(\d{1,3})h(?:(\d{1,2})(?:m(?:in)?)?)?(?![a-zà-ÿ\d])/,
    num: /^(?:\d{1,3}(?:\.\d{3})+(?!\d)(?:,\d+)?|\d+,\d+|\d+\.\d+|\d+)/,
    word: /^[a-zà-öø-ÿ_][a-zà-öø-ÿ0-9_]*(?:\.[a-zà-öø-ÿ]+\.?)*/, // sem × e ÷ (que estão no meio do intervalo à-ÿ)
    arrow: /^(->|→)/,
    op: /^[-+*/^()×÷−]/
  };

  function parseNumber(s) {
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return parseFloat(s.replace(/\./g, '').replace(',', '.'));
    if (s.includes(',')) return parseFloat(s.replace(',', '.'));
    return parseFloat(s);
  }

  function tokenize(line) {
    const tokens = [];
    let s = line.toLowerCase().replace(/[ ]/g, ' ');
    let money = false;
    while (s.length) {
      let m;
      if ((m = RE.space.exec(s))) {
        s = s.slice(m[0].length);
        continue;
      }
      if ((m = RE.money.exec(s))) {
        money = true;
        s = s.slice(m[0].length);
        continue;
      }
      if ((m = RE.date.exec(s))) {
        tokens.push({ k: 'date', d: +m[1], mo: +m[2], y: m[3] ? +m[3] : null });
        s = s.slice(m[0].length);
        continue;
      }
      if ((m = RE.clock.exec(s))) {
        tokens.push({ k: 'dur', v: +m[1] * 60 + +m[2] });
        s = s.slice(m[0].length);
        continue;
      }
      if ((m = RE.hm.exec(s))) {
        tokens.push({ k: 'dur', v: +m[1] * 60 + (m[2] ? +m[2] : 0) });
        s = s.slice(m[0].length);
        continue;
      }
      if ((m = RE.num.exec(s))) {
        s = s.slice(m[0].length);
        let pct = false;
        if (s[0] === '%') {
          pct = true;
          s = s.slice(1);
        }
        tokens.push({ k: 'num', v: parseNumber(m[0]), money, pct });
        money = false;
        continue;
      }
      if ((m = RE.arrow.exec(s))) {
        tokens.push({ k: 'word', w: 'até' });
        s = s.slice(m[0].length);
        continue;
      }
      if ((m = RE.word.exec(s))) {
        tokens.push({ k: 'word', w: m[0].replace(/\.$/, '') === 'a.m' ? 'a.m.' : m[0] });
        s = s.slice(m[0].length);
        continue;
      }
      if ((m = RE.op.exec(s))) {
        const map = { '×': '*', '÷': '/', '−': '-' };
        tokens.push({ k: 'op', o: map[m[0]] || m[0] });
        s = s.slice(1);
        continue;
      }
      s = s.slice(1); // outros símbolos (":", ",", "?"...) são ignorados
    }
    return tokens;
  }

  /* ---------------- valores ---------------- */

  const num = (v, money = false) => ({ t: 'num', v, money });
  const pct = (v) => ({ t: 'pct', v });
  const dur = (v) => ({ t: 'dur', v }); // minutos
  const date = (d) => ({ t: 'date', v: d });
  const span = (days, months = 0) => ({ t: 'span', days, months });
  const days = (v) => ({ t: 'days', v });

  function today(now) {
    const n = now ? new Date(now) : new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  }
  function addSpan(d, sp, sign = 1) {
    const r = new Date(d);
    if (sp.months) r.setMonth(r.getMonth() + sign * sp.months);
    if (sp.days) r.setDate(r.getDate() + sign * sp.days);
    return r;
  }
  const DAY = 86400000;

  class Fail extends Error {}
  const fail = () => {
    throw new Fail('não é conta');
  };

  function add(a, b, sign = 1) {
    if (a.t === 'num' && b.t === 'num') return num(a.v + sign * b.v, a.money || b.money);
    if (a.t === 'num' && b.t === 'pct') return num(a.v * (1 + (sign * b.v) / 100), a.money);
    if (a.t === 'pct' && b.t === 'pct') return pct(a.v + sign * b.v);
    if (a.t === 'dur' && b.t === 'dur') return dur(a.v + sign * b.v);
    if (a.t === 'date' && b.t === 'span') return date(addSpan(a.v, b, sign));
    if (a.t === 'date' && (b.t === 'num' || b.t === 'days') && !b.money) return date(addSpan(a.v, span(b.v), sign));
    if (a.t === 'span' && b.t === 'date' && sign === 1) return date(addSpan(b.v, a));
    if (a.t === 'date' && b.t === 'date' && sign === -1) return days(Math.round((a.v - b.v) / DAY));
    if (a.t === 'span' && b.t === 'span') return span(a.days + sign * b.days, a.months + sign * b.months);
    if (a.t === 'days' && (b.t === 'days' || b.t === 'num')) return days(a.v + sign * b.v);
    if (a.t === 'num' && b.t === 'days' && sign === 1) return days(a.v + b.v);
    fail();
  }

  function mul(a, b) {
    if (a.t === 'num' && b.t === 'num') return num(a.v * b.v, a.money || b.money);
    if (a.t === 'pct' && b.t === 'num') return num((a.v / 100) * b.v, b.money);
    if (a.t === 'num' && b.t === 'pct') return num(a.v * (b.v / 100), a.money);
    if (a.t === 'dur' && b.t === 'num') return dur(a.v * b.v);
    if (a.t === 'num' && b.t === 'dur') return dur(a.v * b.v);
    if (a.t === 'span' && b.t === 'num') return span(a.days * b.v, a.months * b.v);
    if (a.t === 'pct' && b.t === 'pct') return pct((a.v * b.v) / 100);
    fail();
  }

  function div(a, b) {
    const z = (x) => (x === 0 ? fail() : x);
    if (a.t === 'num' && b.t === 'num') return num(a.v / z(b.v), a.money && !b.money);
    if (a.t === 'dur' && b.t === 'num') return dur(a.v / z(b.v));
    if (a.t === 'dur' && b.t === 'dur') return num(a.v / z(b.v));
    if (a.t === 'pct' && b.t === 'num') return pct(a.v / z(b.v));
    if (a.t === 'days' && b.t === 'num') return days(a.v / z(b.v));
    fail();
  }

  /* ---------------- conta (parser) ---------------- */

  const UNIT = {
    dia: ['span', 1],
    dias: ['span', 1],
    semana: ['span', 7],
    semanas: ['span', 7],
    mês: ['month', 1],
    mes: ['month', 1],
    meses: ['month', 1],
    ano: ['month', 12],
    anos: ['month', 12],
    h: ['dur', 60],
    hora: ['dur', 60],
    horas: ['dur', 60],
    hr: ['dur', 60],
    hrs: ['dur', 60],
    min: ['dur', 1],
    mins: ['dur', 1],
    minuto: ['dur', 1],
    minutos: ['dur', 1],
    mil: ['mult', 1e3],
    milhão: ['mult', 1e6],
    milhao: ['mult', 1e6],
    milhões: ['mult', 1e6],
    milhoes: ['mult', 1e6],
    bilhão: ['mult', 1e9],
    bilhões: ['mult', 1e9],
    reais: ['money', 1],
    real: ['money', 1]
  };
  const OF = new Set(['de', 'do', 'da', 'dos', 'das', 'of', 'sobre']);
  const RANGE = new Set(['até', 'ate']);
  const KEYWORDS = new Set(['hoje', 'amanhã', 'amanha', 'ontem', 'total', 'soma', 'subtotal', 'média', 'media', 'anterior', 'ans', 'resultado', 'em', 'x', 'vezes']);

  function parseExpression(tokens, ctx) {
    let i = 0;
    const flags = { usedBlock: false };
    const peek = () => tokens[i];
    const isOp = (o) => peek() && peek().k === 'op' && peek().o === o;
    const isWord = (set) => peek() && peek().k === 'word' && set.has(peek().w);

    // palavras que não são conta (rótulos como "aluguel", "luz") são puladas
    function skipLabels() {
      while (peek() && peek().k === 'word') {
        const w = peek().w;
        if (KEYWORDS.has(w) || OF.has(w) || RANGE.has(w) || Object.prototype.hasOwnProperty.call(ctx.vars, w)) break;
        if (UNIT[w]) break;
        i++;
      }
    }

    function primary() {
      skipLabels();
      const t = peek();
      if (!t) fail();
      if (t.k === 'op' && t.o === '(') {
        i++;
        const v = expr();
        if (!isOp(')')) fail();
        i++;
        return postfix(v);
      }
      if (t.k === 'op' && t.o === '-') {
        i++;
        const v = primary();
        if (v.t === 'num') return num(-v.v, v.money);
        if (v.t === 'dur') return dur(-v.v);
        if (v.t === 'pct') return pct(-v.v);
        fail();
      }
      if (t.k === 'num') {
        i++;
        let v = t.pct ? pct(t.v) : num(t.v, t.money);
        return postfix(v);
      }
      if (t.k === 'dur') {
        i++;
        return dur(t.v);
      }
      if (t.k === 'date') {
        i++;
        const base = today(ctx.now);
        const y = t.y == null ? base.getFullYear() : t.y < 100 ? 2000 + t.y : t.y;
        const d = new Date(y, t.mo - 1, t.d);
        if (d.getMonth() !== t.mo - 1) fail(); // 31/02 etc.
        return date(d);
      }
      if (t.k === 'word') {
        const w = t.w;
        if (Object.prototype.hasOwnProperty.call(ctx.vars, w)) {
          i++;
          return postfix(ctx.vars[w]);
        }
        if (w === 'hoje') {
          i++;
          return date(today(ctx.now));
        }
        if (w === 'amanhã' || w === 'amanha') {
          i++;
          return date(addSpan(today(ctx.now), span(1)));
        }
        if (w === 'ontem') {
          i++;
          return date(addSpan(today(ctx.now), span(-1)));
        }
        if (w === 'anterior' || w === 'ans' || w === 'resultado') {
          i++;
          if (!ctx.prev) fail();
          return ctx.prev;
        }
        if (w === 'total' || w === 'soma' || w === 'subtotal' || w === 'média' || w === 'media') {
          i++;
          flags.usedBlock = true;
          const vals = ctx.block.filter((v) => v && (v.t === 'num' || v.t === 'dur'));
          if (!vals.length) fail();
          const sameType = vals.filter((v) => v.t === vals[vals.length - 1].t);
          let acc = sameType.reduce((a, v) => add(a, v), sameType[0].t === 'dur' ? dur(0) : num(0));
          if (w === 'média' || w === 'media') acc = div(acc, num(sameType.length));
          return acc;
        }
      }
      fail();
    }

    // unidades depois do número: "45 dias", "2 horas", "3 mil", "500 reais"
    function postfix(v) {
      while (peek() && peek().k === 'word' && UNIT[peek().w] && v.t === 'num') {
        const [kind, k] = UNIT[peek().w];
        i++;
        if (kind === 'span') v = span(v.v * k);
        else if (kind === 'month') v = span(0, v.v * k);
        else if (kind === 'dur') v = dur(v.v * k);
        else if (kind === 'mult') v = num(v.v * k, v.money);
        else if (kind === 'money') v = num(v.v, true);
      }
      // "15% de 200"
      if (v.t === 'pct' && isWord(OF)) {
        i++;
        return mul(v, unary());
      }
      return v;
    }

    function power() {
      let base = primary();
      if (isOp('^')) {
        i++;
        const e = unary();
        if (base.t !== 'num' || e.t !== 'num') fail();
        base = num(Math.pow(base.v, e.v), base.money);
      }
      return base;
    }
    const unary = power;

    function term() {
      let v = unary();
      for (;;) {
        if (isOp('*') || isWord(new Set(['x']))) {
          // "x" só é vezes se vier um valor depois (não é o "10x" das parcelas)
          if (peek().k === 'word') {
            const nxt = tokens[i + 1];
            if (!nxt || nxt.k === 'word') break;
          }
          i++;
          v = mul(v, unary());
        } else if (isOp('/')) {
          i++;
          v = div(v, unary());
        } else break;
      }
      return v;
    }

    function sum() {
      let v = term();
      for (;;) {
        skipLabelsBetween();
        if (isOp('+')) {
          i++;
          v = add(v, term());
        } else if (isOp('-')) {
          i++;
          v = add(v, term(), -1);
        } else break;
      }
      return v;
    }
    // rótulos entre um valor e o próximo operador: "aluguel 1.200 de casa + luz 180"
    function skipLabelsBetween() {
      const save = i;
      skipLabels();
      if (!(isOp('+') || isOp('-'))) i = save;
    }

    function expr() {
      let v = sum();
      // intervalo: "8h30 até 17h45", "hoje até 25/12"
      if (isWord(RANGE)) {
        i++;
        const end = sum();
        let r = add(end, v, -1);
        if (r.t === 'dur' && r.v < 0) r = dur(r.v + 24 * 60); // passou da meia-noite
        return r;
      }
      return v;
    }

    let value = expr();

    // parcelas: "1.200 em 10x" / "R$ 1.200 em 10 vezes 2% a.m."
    if (isWord(new Set(['em']))) {
      i++;
      const n = peek();
      if (!n || n.k !== 'num' || n.pct) fail();
      i++;
      while (isWord(new Set(['x', 'vezes', 'parcelas', 'meses']))) i++;
      let rate = 0;
      const r = peek();
      if (r && r.k === 'num' && r.pct) {
        rate = r.v / 100;
        i++;
        while (peek() && peek().k === 'word' && /^(a\.?m\.?|ao|mês|mes|am|de|juros)$/.test(peek().w)) i++;
      }
      if (value.t !== 'num' || n.v <= 0) fail();
      const P = value.v;
      const pmt = rate ? (P * rate) / (1 - Math.pow(1 + rate, -n.v)) : P / n.v;
      value = { t: 'inst', n: n.v, v: pmt, total: pmt * n.v, money: value.money };
    }

    // sobrou coisa que não é conta? (ex.: "reunião às 14h com 3 pessoas")
    skipLabels();
    if (i < tokens.length) fail();
    return { value, usedBlock: flags.usedBlock };
  }

  /* ---------------- formatação ---------------- */

  function fmtNum(v, money, decimals) {
    if (!isFinite(v)) return '∞';
    if (money) {
      return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v).replace(/ /g, ' ');
    }
    const opts = decimals === 2 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 6 };
    return new Intl.NumberFormat('pt-BR', opts).format(Math.abs(v) < 1e-12 ? 0 : v);
  }

  const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  function fmtDate(d) {
    const p = (x) => String(x).padStart(2, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} (${WEEK[d.getDay()]})`;
  }

  function fmtDur(min) {
    const neg = min < 0;
    const m = Math.round(Math.abs(min));
    const h = Math.floor(m / 60);
    const r = m % 60;
    return (neg ? '-' : '') + (r ? `${h}h${String(r).padStart(2, '0')}` : `${h}h`);
  }

  function format(value, opts = {}) {
    switch (value.t) {
      case 'num':
        return fmtNum(value.v, value.money, opts.decimals);
      case 'pct':
        return fmtNum(value.v, false) + '%';
      case 'dur':
        return fmtDur(value.v);
      case 'date':
        return fmtDate(value.v);
      case 'days':
        return `${fmtNum(value.v, false)} ${Math.abs(value.v) === 1 ? 'dia' : 'dias'}`;
      case 'span':
        if (value.months && !value.days) return `${fmtNum(value.months, false)} ${value.months === 1 ? 'mês' : 'meses'}`;
        return `${fmtNum(value.days, false)} ${value.days === 1 ? 'dia' : 'dias'}`;
      case 'inst':
        return `${value.n}x de ${fmtNum(value.v, value.money, 2)}`;
      default:
        return '';
    }
  }

  /* ---------------- folha inteira ---------------- */

  const ASSIGN = /^\s*([a-zà-öø-ÿ_][a-zà-öø-ÿ0-9_]*)\s*=\s*(.+)$/i;

  /**
   * Calcula todas as linhas de uma folha.
   * Linha vazia ou título ("# Contas da casa") recomeça o bloco usado por "total".
   * @returns [{ text (resultado formatado ou ''), value, kind: 'result'|'title'|'empty'|'text', name? }]
   */
  function evaluateSheet(lines, opts = {}) {
    const ctx = { vars: {}, prev: null, block: [], now: opts.now };
    const out = [];
    for (const raw of lines) {
      const line = String(raw || '');
      if (!line.trim()) {
        ctx.block = [];
        out.push({ text: '', kind: 'empty' });
        continue;
      }
      if (/^\s*(#|\/\/)/.test(line)) {
        ctx.block = [];
        out.push({ text: '', kind: 'title' });
        continue;
      }
      let body = line;
      let name = null;
      const am = ASSIGN.exec(line);
      if (am && !KEYWORDS.has(am[1].toLowerCase())) {
        name = am[1].toLowerCase();
        body = am[2];
      }
      try {
        const tokens = tokenize(body);
        const { value, usedBlock } = parseExpression(tokens, ctx);
        if (name) ctx.vars[name] = value;
        ctx.prev = value;
        if (!usedBlock) ctx.block.push(value);
        // número digitado sozinho e sem ponto (ex.: um ano, "2026") aparece do jeito que foi escrito
        const plain = tokens.length === 1 && tokens[0].k === 'num' && !tokens[0].money && !tokens[0].pct && Number.isInteger(value.v) && !/\./.test(body);
        out.push({ text: plain ? String(value.v) : format(value, opts), value, kind: 'result', name, usedBlock });
      } catch (e) {
        if (!(e instanceof Fail)) throw e;
        out.push({ text: '', kind: 'text' });
      }
    }
    return out;
  }

  /** Soma de todos os resultados de dinheiro/números da folha (rodapé), sem contar linhas de "total". */
  function sheetSum(results) {
    let s = 0;
    let money = false;
    let count = 0;
    for (const r of results) {
      if (r.kind !== 'result' || !r.value || r.value.t !== 'num' || r.name || r.usedBlock) continue;
      s += r.value.v;
      money = money || r.value.money;
      count++;
    }
    return count ? { text: fmtNum(s, money), count } : null;
  }

  const api = { tokenize, evaluateSheet, sheetSum, format, parseNumber };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CalcEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
