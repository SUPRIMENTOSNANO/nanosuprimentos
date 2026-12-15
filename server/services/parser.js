/**
 * Interpreta as abas da planilha "Relatório Geral" e devolve dados normalizados.
 * Localiza cabeçalhos pelo nome (não por posição fixa), para tolerar
 * colunas reordenadas ou linhas a mais no topo das abas.
 */
const { toISODate } = require('../dates');

const MONTHS = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];

function strip(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
}
function headerKey(s) {
  return strip(s).toUpperCase().replace(/\s+/g, ' ').trim();
}
function text(v) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\s+/g, ' ').trim();
}
/** Normalização de descrição de produto para agrupar o mesmo item. */
function normItem(v) {
  return strip(v).toUpperCase().replace(/\s+/g, ' ').trim();
}
function cnpj(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') return String(Math.round(v)).padStart(14, '0');
  const d = String(v).replace(/\D/g, '');
  return d ? d.padStart(14, '0') : '';
}
function num(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const s = v.trim();
    const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
function nfText(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(Math.round(v));
  return text(v).replace(/^0+(?=\d)/, '');
}

const BASE_COLUMNS = {
  nf: ['NF', 'NOTA', 'NOTA FISCAL', 'N NF'],
  emissao: ['EMISSAO', 'DATA EMISSAO', 'DATA'],
  mes: ['MES'],
  supplier_cnpj: ['CNPJ EMISSOR', 'CNPJ FORNECEDOR'],
  razao_social: ['RAZAO SOCIAL'],
  nome_fantasia: ['NOME FANTASIA', 'FORNECEDOR'],
  hotel_cnpj: ['CNPJ HOTEL'],
  faturamento_orig: ['FATURAMENTO ORIG', 'FATURAMENTO ORIGINAL'],
  hotel_code: ['COD HOTEL'],
  hotel_name: ['HOTEL'],
  tipo_compra: ['TIPO COMPRA', 'TIPO DE COMPRA'],
  group_name: ['GRUPO'],
  group_code: ['COD GRUPO'],
  subgroup_name: ['SUBGRUPO'],
  subgroup_code: ['COD SUBGRUPO'],
  item: ['ITEM', 'PRODUTO', 'DESCRICAO'],
  unit: ['MED', 'UNIDADE', 'UN'],
  qty: ['QNT', 'QTD', 'QUANTIDADE'],
  unit_price: ['R$/UNT', 'R$ UNT', 'VALOR UNITARIO'],
  total: ['R$/TOTAL', 'R$ TOTAL', 'VALOR TOTAL'],
  origem_obs: ['ORIGEM / OBS', 'ORIGEM/OBS', 'OBS'],
  effect: ['EFEITO CUSTO'],
  sheet_cost: ['R$ CUSTO'],
};
const REQUIRED_BASE = ['nf', 'emissao', 'supplier_cnpj', 'item', 'total', 'tipo_compra', 'group_name'];

function findHeaderRow(rows, mustHave, maxScan = 30) {
  const need = mustHave.map(headerKey);
  for (let i = 0; i < Math.min(rows.length, maxScan); i++) {
    const keys = (rows[i] || []).map(headerKey);
    if (need.every((n) => keys.includes(n))) return i;
  }
  return -1;
}

function parseBase(rows) {
  const result = { entries: [], columns: {}, missingColumns: [], headerRow: -1 };
  if (!rows) return { ...result, missingColumns: ['ABA BASE'] };
  const h = findHeaderRow(rows, ['NF', 'EMISSAO']);
  if (h < 0) return { ...result, missingColumns: ['Cabeçalho NF/EMISSAO'] };
  result.headerRow = h;
  const headers = rows[h].map(headerKey);
  for (const [field, names] of Object.entries(BASE_COLUMNS)) {
    const idx = names.map(headerKey).map((n) => headers.indexOf(n)).find((i) => i >= 0);
    if (idx !== undefined) result.columns[field] = idx;
  }
  result.missingColumns = REQUIRED_BASE.filter((f) => result.columns[f] === undefined);
  const C = result.columns;
  const g = (r, f) => (C[f] === undefined ? null : r[C[f]]);
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    if (!r.some((v) => v !== null && v !== undefined && v !== '')) continue;
    result.entries.push({
      row: i + 1,
      nf: nfText(g(r, 'nf')),
      emissao: toISODate(g(r, 'emissao')),
      emissao_raw: g(r, 'emissao'),
      supplier_cnpj: cnpj(g(r, 'supplier_cnpj')),
      razao_social: text(g(r, 'razao_social')),
      nome_fantasia: text(g(r, 'nome_fantasia')) || text(g(r, 'razao_social')),
      hotel_cnpj: cnpj(g(r, 'hotel_cnpj')),
      faturamento_orig: text(g(r, 'faturamento_orig')),
      hotel_code_sheet: text(g(r, 'hotel_code')),
      hotel_name_sheet: text(g(r, 'hotel_name')),
      tipo_compra: text(g(r, 'tipo_compra')).toUpperCase(),
      group_name: text(g(r, 'group_name')),
      subgroup_name: text(g(r, 'subgroup_name')),
      item: text(g(r, 'item')),
      unit: text(g(r, 'unit')).toUpperCase(),
      qty: num(g(r, 'qty')),
      total: num(g(r, 'total')),
      total_raw: g(r, 'total'),
      origem_obs: text(g(r, 'origem_obs')) || null,
      sheet_effect: text(g(r, 'effect')).toUpperCase() || null,
      sheet_cost: num(g(r, 'sheet_cost')),
    });
  }
  return result;
}

/**
 * Divide a aba CADASTROS em blocos. Cada bloco é um trecho contínuo de colunas com cabeçalho
 * (separado do próximo por uma coluna vazia) e é reconhecido pelas colunas que contém —
 * não depende dos títulos acima do cabeçalho (que no Google Sheets podem virar fórmula com erro).
 */
function parseCadastros(rows) {
  const out = { hotels: [], aliases: [], groups: [], subgroups: [], types: [], units: [], products: [] };
  if (!rows) return out;
  const h = findHeaderRow(rows, ['CODIGO', 'HOTEL', 'ATIVO']);
  if (h < 0) return out;
  const header = (rows[h] || []).map(headerKey);
  const blocks = [];
  let cur = null;
  for (let c = 0; c <= header.length; c++) {
    if (header[c]) { if (!cur) { cur = { start: c, cols: {} }; blocks.push(cur); } if (cur.cols[header[c]] === undefined) cur.cols[header[c]] = c; } else cur = null;
  }
  const has = (b, ...names) => names.every((n) => b.cols[n] !== undefined);
  const pick = (pred) => {
    const b = blocks.find(pred);
    if (!b) return [];
    const list = [];
    for (let i = h + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const rec = {};
      let any = false;
      for (const [k, c] of Object.entries(b.cols)) { rec[k] = r[c] ?? null; if (rec[k] !== null && rec[k] !== '') any = true; }
      if (any) list.push(rec);
    }
    return list;
  };
  const readBlock = (kind) => pick({
    HOTEIS: (b) => has(b, 'CODIGO', 'HOTEL', 'ATIVO') && !has(b, 'NOME NA NOTA') && !has(b, 'GRUPO'),
    'COMO O HOTEL APARECE': (b) => has(b, 'NOME NA NOTA'),
    GRUPOS: (b) => has(b, 'CODIGO', 'GRUPO') && !has(b, 'CODIGO SUB') && !has(b, 'SUBGRUPO'),
    SUBGRUPOS: (b) => has(b, 'CODIGO SUB', 'SUBGRUPO'),
    'TIPOS DE COMPRA': (b) => has(b, 'TIPO COMPRA'),
    UNIDADES: (b) => has(b, 'SIGLA'),
    PRODUTOS: (b) => has(b, 'ITEM (COMO VEM NA NOTA)'),
  }[kind]);
  const active = (v) => headerKey(v || 'SIM') !== 'NAO';
  out.hotels = readBlock('HOTEIS').filter((r) => r.CODIGO && r.HOTEL)
    .map((r) => ({ code: text(r.CODIGO), name: text(r.HOTEL), active: active(r.ATIVO) }));
  out.aliases = readBlock('COMO O HOTEL APARECE').filter((r) => r['COD HOTEL'])
    .map((r) => ({ name_on_invoice: text(r['NOME NA NOTA']) || null, cnpj: cnpj(r['CNPJ HOTEL']) || null, hotel_code: text(r['COD HOTEL']) }));
  out.groups = readBlock('GRUPOS').filter((r) => r.CODIGO && r.GRUPO)
    .map((r) => ({ code: text(r.CODIGO), name: text(r.GRUPO), active: active(r.ATIVO) }));
  out.subgroups = readBlock('SUBGRUPOS').filter((r) => r['CODIGO SUB'] && r.SUBGRUPO)
    .map((r) => ({ code: text(r['CODIGO SUB']), group_code: text(r['COD GRUPO']) || text(r['CODIGO SUB']).split('-')[0], group_name: text(r.GRUPO), name: text(r.SUBGRUPO), active: active(r.ATIVO) }));
  out.types = readBlock('TIPOS DE COMPRA').filter((r) => r['TIPO COMPRA'])
    .map((r) => ({ name: text(r['TIPO COMPRA']).toUpperCase(), effect: text(r['EFEITO NO CUSTO']).toUpperCase().replace('NAO', 'NÃO'), description: text(r.DESCRICAO), active: active(r.ATIVO) }));
  out.units = readBlock('UNIDADES').filter((r) => r.SIGLA)
    .map((r) => ({ sigla: text(r.SIGLA).toUpperCase(), description: text(r.DESCRICAO), variations: text(r['VARIACOES NA NOTA']), active: active(r.ATIVO) }));
  out.products = readBlock('PRODUTOS').filter((r) => r['ITEM (COMO VEM NA NOTA)'])
    .map((r) => ({ item: text(r['ITEM (COMO VEM NA NOTA)']), group_name: text(r.GRUPO), subgroup_name: text(r.SUBGRUPO) }));
  return out;
}

/** Bloco ORÇADO da aba ORCAMENTO (hotel × mês). */
function parseBudget(rows, fallbackYear) {
  if (!rows) return null;
  let year = fallbackYear || null;
  for (let i = 0; i < Math.min(rows.length, 6); i++) {
    for (const v of rows[i] || []) {
      const m = String(v ?? '').match(/OR[ÇC]AMENTO\s+(\d{4})/i);
      if (m) { year = Number(m[1]); break; }
    }
  }
  const h = findHeaderRow(rows, ['COD', 'HOTEL', 'JAN', 'DEZ'], 40);
  if (h < 0) return null;
  const header = rows[h].map(headerKey);
  const cCode = header.indexOf('COD'), cName = header.indexOf('HOTEL');
  const monthCols = MONTHS.map((m) => header.indexOf(m));
  const lines = [];
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const code = text(r[cCode]);
    const name = text(r[cName]);
    if (!code) { if (/TOTAL/i.test(name) || !name) break; continue; }
    monthCols.forEach((c, m) => {
      const v = num(r[c]);
      lines.push({ row: i + 1, hotel_code: code, hotel_name: name, month: m + 1, amount: v === null ? 0 : v, blank: v === null });
    });
  }
  return { year, lines };
}

function parseParametros(rows) {
  const out = {};
  if (!rows) return out;
  for (const r of rows.slice(0, 15)) {
    const k = headerKey(r?.[1]);
    if (k === 'ANO-BASE') out.anoBase = num(r[2]);
    if (k === 'REGISTROS NA BASE') out.registros = num(r[2]);
    if (k === 'TOTAL GERAL R$') out.totalGeral = num(r[2]);
  }
  return out;
}

function parseTolerance(rows) {
  if (!rows) return null;
  for (const r of rows.slice(0, 10)) {
    const i = (r || []).findIndex((v) => /TOLER/i.test(String(v ?? '')));
    if (i >= 0) for (let j = i + 1; j < r.length; j++) { const n = num(r[j]); if (n !== null) return n; }
  }
  return null;
}

function parseRevisao(rows) {
  if (!rows) return [];
  const h = findHeaderRow(rows, ['VERIFICACAO', 'ESPERADO', 'OBTIDO']);
  if (h < 0) return [];
  const out = [];
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    if (!r[1] || /ACOES RECOMENDADAS/.test(headerKey(r[1]))) break;
    out.push({ check: text(r[1]), expected: r[2], obtained: r[3], status: text(r[4]) });
  }
  return out;
}

function parseWorkbookData({ sheets, sheetNames }) {
  const params = parseParametros(sheets.PARAMETROS);
  const base = parseBase(sheets.BASE);
  return {
    sheetNames,
    base,
    cadastros: parseCadastros(sheets.CADASTROS),
    budget: parseBudget(sheets.ORCAMENTO, params.anoBase),
    params,
    tolerance: parseTolerance(sheets['PAINEL ORÇAMENTO']),
    revisao: parseRevisao(sheets['REVISÃO']),
  };
}

module.exports = { parseWorkbookData, parseBase, parseCadastros, parseBudget, normItem, cnpj, text, headerKey, MONTHS };
