#!/usr/bin/env node
/**
 * Confere os números do sistema contra os painéis da planilha original.
 *   npm run validate -- "Relatório Geral.xlsm"
 * Nada aqui é fixo: os valores esperados são lidos da própria planilha
 * (REVISÃO, PARAMETROS, RESUMO MENSAL, ORCAMENTO, PAINEL ORÇAMENTO, CAD_FORNECEDORES)
 * e os obtidos vêm do banco. Tolerância: 0,000001 (diferenças de ordem de soma em ponto flutuante).
 */
const path = require('path');
const { readWorkbook } = require('../server/excel');
const { headerKey } = require('../server/services/parser');
const A = require('../server/services/analytics');
const B = require('../server/services/budget');
const { getDb } = require('../server/db');

const TOL = 1e-6;
const results = [];
function check(name, expected, obtained) {
  const ok = typeof expected === 'number' ? Math.abs(expected - obtained) <= TOL * Math.max(1, Math.abs(expected)) : expected === obtained;
  results.push({ ok, name, expected, obtained });
}

(async () => {
  const file = process.argv[2];
  if (!file) { console.error('Informe a planilha de referência.'); process.exit(1); }
  const { sheets } = await readWorkbook(path.resolve(file), ['PARAMETROS', 'REVISÃO', 'RESUMO MENSAL', 'RESUMO HOTEL', 'ORCAMENTO', 'PAINEL ORÇAMENTO', 'CAD_FORNECEDORES']);
  const db = getDb();
  const year = A.meta().defaultYear;
  const ov = A.overview({ year });

  // PARAMETROS
  for (const r of sheets.PARAMETROS.slice(0, 15)) {
    const k = headerKey(r?.[1]);
    if (k === 'REGISTROS NA BASE') check('Registros na BASE (PARAMETROS)', r[2], ov.kpis.lancamentos);
    if (k === 'TOTAL GERAL R$') check('Total geral R$ CUSTO (PARAMETROS)', r[2], ov.kpis.total);
  }
  // REVISÃO
  for (const r of sheets['REVISÃO']) {
    const k = headerKey(r?.[1]);
    if (k.startsWith('TOTAL DA BASE')) check(`REVISÃO: ${r[1]}`, r[3], ov.kpis.total);
    if (k.startsWith('ORCADO X REALIZADO')) { check('REVISÃO: Orçado anual', r[2], ov.kpis.orcamento); check('REVISÃO: Realizado', r[3], ov.kpis.total); }
    if (k.startsWith('GRUPOS CADASTRADOS')) check('REVISÃO: grupos ativos', r[3], db.prepare('SELECT COUNT(*) n FROM cost_groups WHERE active = 1').get().n);
    if (k.startsWith('SUBGRUPOS CADASTRADOS')) check('REVISÃO: subgrupos ativos', r[3], db.prepare('SELECT COUNT(*) n FROM cost_subgroups WHERE active = 1').get().n);
    if (k.startsWith('HOTEIS CADASTRADOS')) check('REVISÃO: hotéis', r[3], db.prepare('SELECT COUNT(*) n FROM hotels').get().n);
    if (k.startsWith('LANCAMENTOS COM VALOR NEGATIVO')) check('REVISÃO: linhas negativas', r[3], db.prepare('SELECT COUNT(*) n FROM entries WHERE total < 0').get().n);
    if (k.startsWith('R$/TOTAL ZERO')) check('REVISÃO: R$/TOTAL zero ou vazio', r[3], db.prepare('SELECT COUNT(*) n FROM entries WHERE total IS NULL OR total = 0').get().n);
  }
  // RESUMO MENSAL (grupo × mês)
  const rm = sheets['RESUMO MENSAL'];
  const hm = rm.findIndex((r) => (r || []).map(headerKey).includes('JAN'));
  const groups = new Map(A.groups({ year }).list.map((g) => [g.code, g.total]));
  const monthly = new Map(ov.monthly.map((m) => [m.month, m.total]));
  for (const r of rm.slice(hm + 1)) {
    if (!r) continue;
    const H = rm[hm].map(headerKey);
    const jan = H.indexOf('JAN'), tot = H.indexOf('TOTAL');
    if (headerKey(r[1]) === 'TOTAL' || headerKey(r[2]) === 'TOTAL') { for (let m = 1; m <= 12; m++) check(`RESUMO MENSAL: total ${A.MONTHS[m - 1]}`, r[jan + m - 1] || 0, monthly.get(m) || 0); continue; }
    if (/^NG\d+/.test(r[1] || '')) check(`RESUMO MENSAL: ${r[2]}`, r[tot] || 0, groups.get(r[1]) || 0);
  }
  // ORCAMENTO / PAINEL ORÇAMENTO
  const panel = B.budgetPanel(year, 12);
  const orc = sheets.ORCAMENTO;
  let block = '';
  for (const r of orc) {
    const t = headerKey(r?.[1]);
    if (t.includes('VARIACAO')) block = ''; else if (t.includes('ORCADO')) block = 'orc'; else if (t.includes('REALIZADO')) block = 'real';
    if (!/^H\d+/.test(r?.[1] || '') || !block) continue;
    const h = panel.porHotel.find((x) => x.code === r[1]);
    check(`ORCAMENTO (${block === 'orc' ? 'orçado' : 'realizado'}) ${r[2]} TOTAL ANO`, r[15], h ? (block === 'orc' ? h.orcadoAno : h.realizadoAno) : 0);
  }
  check('PAINEL ORÇAMENTO: saldo do ano', panel.total.orcadoAno - panel.total.realizadoAno, panel.total.saldoAno);
  const po = sheets['PAINEL ORÇAMENTO'];
  const cardsRow = po.findIndex((r) => (r || []).some((v) => headerKey(v) === 'SALDO DO ORCAMENTO ANUAL'));
  if (cardsRow >= 0) {
    const vals = po[cardsRow + 1].filter((v) => typeof v === 'number');
    check('PAINEL ORÇAMENTO: orçado acumulado', vals[0], panel.total.orcadoAcum);
    check('PAINEL ORÇAMENTO: realizado acumulado', vals[1], panel.total.realizadoAcum);
    check('PAINEL ORÇAMENTO: % utilizado', vals[3], panel.total.realizadoAcum / panel.total.orcadoAcum);
    check('PAINEL ORÇAMENTO: saldo do orçamento anual', vals[4], panel.total.saldoAno);
  }
  const statusMap = { '✔ DENTRO': 'verde', '⚠ ATENCAO': 'amarelo', '✖ ACIMA': 'vermelho' };
  const hdr = po.findIndex((r) => (r || []).map(headerKey).includes('SITUACAO NO MES'));
  for (const r of po.slice(hdr + 1, hdr + 12)) {
    const name = r?.[1]; if (!name || headerKey(name) === 'TOTAL') break;
    const h = panel.porHotel.find((x) => x.name === name);
    const expected = statusMap[headerKey(r[6])];
    // a planilha não tem a faixa de "proximidade"; compara só a regra da tolerância
    const varPct = h.variacaoPct;
    const obtained = varPct > panel.tolerancia ? 'vermelho' : varPct > 0 ? 'amarelo' : 'verde';
    check(`PAINEL ORÇAMENTO: situação ${name}`, expected, obtained);
  }
  // CAD_FORNECEDORES — curva ABC
  const cf = sheets.CAD_FORNECEDORES;
  const hc = cf.findIndex((r) => (r || []).map(headerKey).includes('CLASSE'));
  const H = cf[hc].map(headerKey);
  const ci = (n) => H.indexOf(n);
  const abc = new Map(A.suppliersAbc({ year }).list.map((s) => [s.name, s]));
  let total = 0, okClass = 0, okValue = 0;
  const diffs = [];
  for (const r of cf.slice(hc + 1)) {
    const name = r?.[ci('FORNECEDOR')]; if (!name) continue;
    total++;
    const s = abc.get(String(name).replace(/\s+/g, ' ').trim());
    const exp = r[ci('TOTAL R$')] || 0;
    if (s && Math.abs(s.total - exp) <= 1e-6 * Math.max(1, Math.abs(exp))) okValue++;
    else if (!s && Math.abs(exp) < 1e-9) okValue++;
    else diffs.push({ fornecedor: name, esperado: exp, obtido: s?.total });
    const cls = r[ci('CLASSE')];
    if ((s?.class || '-') === cls || (!s && cls === '-')) okClass++;
    else diffs.push({ fornecedor: name, classeEsperada: cls, classeObtida: s?.class });
  }
  check(`CAD_FORNECEDORES: total por fornecedor (${total})`, total, okValue);
  check(`CAD_FORNECEDORES: classe ABC (${total})`, total, okClass);

  const bad = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? '✔' : '✖'} ${r.name}: esperado ${r.expected} · obtido ${r.obtained}`);
  if (diffs.length) console.log('\nDiferenças em fornecedores:', diffs.slice(0, 20));
  console.log(`\n${results.length - bad.length}/${results.length} verificações OK`);
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
