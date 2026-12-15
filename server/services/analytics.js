/**
 * Consultas gerenciais. Todos os valores financeiros usam a coluna `cost`
 * (R$ CUSTO calculado pela regra de server/finance.js). Nada é arredondado aqui.
 */
const { getDb, getSettings } = require('../db');
const { where, budgetApplies } = require('./filters');
const finance = require('../finance');

const MONTHS = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];

function meta() {
  const db = getDb();
  const years = db.prepare('SELECT DISTINCT year FROM entries ORDER BY year DESC').all().map((r) => r.year);
  const budgetYears = db.prepare('SELECT DISTINCT year FROM budget_versions ORDER BY year DESC').all().map((r) => r.year);
  const last = db.prepare('SELECT MAX(emissao) d FROM entries').get().d;
  return {
    years: [...new Set([...years, ...budgetYears])].sort((a, b) => b - a),
    defaultYear: years[0] || budgetYears[0] || new Date().getFullYear(),
    lastDate: last,
    hotels: db.prepare('SELECT code, name, active FROM hotels ORDER BY name').all(),
    groups: db.prepare('SELECT code, name, active FROM cost_groups ORDER BY code').all(),
    subgroups: db.prepare('SELECT code, group_code, name FROM cost_subgroups ORDER BY group_code, name').all(),
    suppliers: db.prepare('SELECT nome_fantasia name, COUNT(*) n FROM entries GROUP BY nome_fantasia ORDER BY SUM(cost) DESC').all().map((r) => r.name),
    tipos: db.prepare('SELECT name, effect FROM purchase_types ORDER BY name').all(),
    settings: getSettings(),
    totalEntries: db.prepare('SELECT COUNT(*) n FROM entries').get().n,
  };
}

/** Orçamento vigente somado conforme filtros de ano/período/hotel. */
function budgetTotal(f) {
  const db = getDb();
  const c = ['v.is_current = 1'], p = [];
  if (f.year) { c.push('v.year = ?'); p.push(f.year); }
  if (f.from) { c.push('l.month >= ?'); p.push(f.from); }
  if (f.to) { c.push('l.month <= ?'); p.push(f.to); }
  if (f.hotel) { c.push(`l.hotel_code IN (${f.hotel.map(() => '?').join(',')})`); p.push(...f.hotel); }
  return db.prepare(`SELECT COALESCE(SUM(l.amount),0) t FROM budget_lines l JOIN budget_versions v ON v.id = l.version_id WHERE ${c.join(' AND ')}`).get(...p).t;
}

function budgetByHotelMonth(year) {
  const db = getDb();
  return db.prepare(`SELECT l.hotel_code, l.month, l.amount FROM budget_lines l JOIN budget_versions v ON v.id = l.version_id
    WHERE v.is_current = 1 AND v.year = ?`).all(year);
}

function overview(f) {
  const db = getDb();
  const w = where(f);
  const k = db.prepare(`SELECT COALESCE(SUM(cost),0) total, COUNT(*) n, COUNT(DISTINCT year*100+month) months,
    COUNT(DISTINCT supplier_cnpj || '|' || nf || '|' || hotel_code) notas FROM entries ${w.sql}`).get(...w.params);
  const applies = budgetApplies(f);
  const budget = applies ? budgetTotal(f) : null;
  const byHotel = db.prepare(`SELECT e.hotel_code code, h.name, SUM(cost) total, COUNT(*) n FROM entries e JOIN hotels h ON h.code = e.hotel_code
    ${where(f, { alias: 'e' }).sql} GROUP BY e.hotel_code ORDER BY total DESC`).all(...w.params);
  const byGroup = db.prepare(`SELECT COALESCE(group_code,'—') code, COALESCE(group_name,'NÃO CLASSIFICADO') name, SUM(cost) total, COUNT(*) n
    FROM entries ${w.sql} GROUP BY group_code ORDER BY total DESC`).all(...w.params);
  const monthlyRows = db.prepare(`SELECT year, month, SUM(cost) total, COUNT(*) n FROM entries ${w.sql} GROUP BY year, month ORDER BY year, month`).all(...w.params);
  let budgetMonthly = new Map();
  if (applies) {
    const c = ['v.is_current = 1'], p = [];
    if (f.year) { c.push('v.year = ?'); p.push(f.year); }
    if (f.hotel) { c.push(`l.hotel_code IN (${f.hotel.map(() => '?').join(',')})`); p.push(...f.hotel); }
    for (const r of db.prepare(`SELECT v.year, l.month, SUM(l.amount) t FROM budget_lines l JOIN budget_versions v ON v.id = l.version_id
      WHERE ${c.join(' AND ')} GROUP BY v.year, l.month`).all(...p)) budgetMonthly.set(`${r.year}-${r.month}`, r.t);
  }
  const monthKeys = new Set(monthlyRows.map((r) => `${r.year}-${r.month}`));
  for (const key of budgetMonthly.keys()) {
    const [y, m] = key.split('-').map(Number);
    if ((!f.from || m >= f.from) && (!f.to || m <= f.to) && !monthKeys.has(key)) monthlyRows.push({ year: y, month: m, total: 0, n: 0 });
  }
  monthlyRows.sort((a, b) => a.year - b.year || a.month - b.month);
  const monthly = monthlyRows.map((r) => ({ ...r, label: `${MONTHS[r.month - 1]}/${String(r.year).slice(2)}`, budget: applies ? budgetMonthly.get(`${r.year}-${r.month}`) ?? null : null }));
  const topSubgroups = db.prepare(`SELECT subgroup_code code, subgroup_name name, group_name, SUM(cost) total, COUNT(*) n FROM entries ${w.sql}
    GROUP BY subgroup_code ORDER BY total DESC LIMIT 10`).all(...w.params);
  const topSuppliers = db.prepare(`SELECT nome_fantasia name, SUM(cost) total, COUNT(*) n, COUNT(DISTINCT nf || supplier_cnpj) notas FROM entries ${w.sql}
    GROUP BY nome_fantasia ORDER BY total DESC LIMIT 10`).all(...w.params);
  const topProducts = db.prepare(`SELECT product_id id, item, unit, SUM(cost) total, SUM(qty) qty FROM entries ${w.sql}
    GROUP BY product_id ORDER BY total DESC LIMIT 10`).all(...w.params);
  return {
    kpis: {
      total: k.total, lancamentos: k.n, notas: k.notas, meses: k.months, mediaMensal: k.months ? k.total / k.months : 0,
      orcamento: budget, saldo: budget === null ? null : budget - k.total, consumido: budget ? k.total / budget : null,
      orcamentoAplicavel: applies,
    },
    byHotel, byGroup, monthly, topSubgroups, topSuppliers, topProducts,
  };
}

function hotelDetail(code, f) {
  const db = getDb();
  const hotel = db.prepare('SELECT * FROM hotels WHERE code = ?').get(code);
  if (!hotel) return null;
  const hf = { ...f, hotel: [code] };
  const w = where(hf);
  const k = db.prepare(`SELECT COALESCE(SUM(cost),0) total, COUNT(*) n, COUNT(DISTINCT year*100+month) months FROM entries ${w.sql}`).get(...w.params);
  const annual = budgetTotal({ year: f.year, hotel: [code] });
  const periodBudget = budgetApplies(f) ? budgetTotal(hf) : null;
  const q = (sql) => db.prepare(sql).all(...w.params);
  const byGroup = q(`SELECT group_code code, group_name name, SUM(cost) total, COUNT(*) n FROM entries ${w.sql} GROUP BY group_code ORDER BY total DESC`);
  const bySubgroup = q(`SELECT subgroup_code code, subgroup_name name, group_name, SUM(cost) total, COUNT(*) n FROM entries ${w.sql} GROUP BY subgroup_code ORDER BY total DESC LIMIT 25`);
  const bySupplier = q(`SELECT nome_fantasia name, SUM(cost) total, COUNT(*) n FROM entries ${w.sql} GROUP BY nome_fantasia ORDER BY total DESC LIMIT 15`);
  const monthly = q(`SELECT year, month, SUM(cost) total, COUNT(*) n FROM entries ${w.sql} GROUP BY year, month ORDER BY year, month`);
  const bm = f.year ? new Map(budgetByHotelMonth(f.year).filter((b) => b.hotel_code === code).map((b) => [b.month, b.amount])) : new Map();
  const topProducts = q(`SELECT product_id id, item, unit, SUM(cost) total, SUM(qty) qty, COUNT(*) n FROM entries ${w.sql} GROUP BY product_id ORDER BY total DESC LIMIT 15`);
  return {
    hotel,
    kpis: {
      total: k.total, lancamentos: k.n, meses: k.months, mediaMensal: k.months ? k.total / k.months : 0,
      orcamentoAnual: annual, orcamentoMensal: annual / 12, orcamentoPeriodo: periodBudget,
      saldo: periodBudget === null ? null : periodBudget - k.total, consumido: periodBudget ? k.total / periodBudget : null,
      saldoAnual: annual - (f.year ? db.prepare('SELECT COALESCE(SUM(cost),0) t FROM entries WHERE hotel_code = ? AND year = ?').get(code, f.year).t : k.total),
    },
    byGroup, bySubgroup, bySupplier,
    monthly: monthly.map((r) => ({ ...r, label: `${MONTHS[r.month - 1]}/${String(r.year).slice(2)}`, budget: bm.get(r.month) ?? null })),
    topProducts,
  };
}

/** Comparação direta entre hotéis: totais e matriz grupo × hotel. */
function hotelComparison(f) {
  const db = getDb();
  const w = where(f, { omit: ['hotel'] });
  const wa = where(f, { omit: ['hotel'], alias: 'e' });
  const hotels = db.prepare(`SELECT h.code, h.name, COALESCE(SUM(e.cost),0) total, COUNT(e.id) n,
    COUNT(DISTINCT e.year*100+e.month) months FROM hotels h LEFT JOIN entries e ON e.hotel_code = h.code ${wa.and}
    GROUP BY h.code ORDER BY h.name`).all(...wa.params);
  for (const h of hotels) {
    h.orcamento = budgetApplies(f) ? budgetTotal({ ...f, hotel: [h.code] }) : null;
    h.mediaMensal = h.months ? h.total / h.months : 0;
  }
  const matrix = db.prepare(`SELECT group_code, group_name, hotel_code, SUM(cost) total FROM entries ${w.sql} GROUP BY group_code, hotel_code`).all(...w.params);
  return { hotels, matrix };
}

/** Comparação de preço do mesmo produto (mesma descrição normalizada E mesma unidade) entre hotéis. */
function priceComparison(f, { minDiff = null, limit = 100 } = {}) {
  const db = getDb();
  const s = getSettings();
  const threshold = minDiff ?? s.alerta_diferenca_hoteis;
  const w = where(f, { omit: ['hotel'] });
  const rows = db.prepare(`SELECT product_id, item, unit, hotel_code, SUM(total) valor, SUM(qty) qty, COUNT(*) n,
      MIN(unit_price) pmin, MAX(unit_price) pmax, COUNT(DISTINCT nome_fantasia) fornecedores
    FROM entries ${w.sql ? w.sql + ' AND' : 'WHERE'} effect = 'ENTRA' AND qty > 0 AND total > 0 AND unit <> ''
    GROUP BY product_id, hotel_code`).all(...w.params);
  const byProd = new Map();
  for (const r of rows) {
    if (!byProd.has(r.product_id)) byProd.set(r.product_id, { product_id: r.product_id, item: r.item, unit: r.unit, hotels: [] });
    byProd.get(r.product_id).hotels.push({ hotel_code: r.hotel_code, preco: r.valor / r.qty, qty: r.qty, valor: r.valor, n: r.n, fornecedores: r.fornecedores });
  }
  const out = [];
  for (const p of byProd.values()) {
    if (p.hotels.length < 2) continue;
    p.hotels.sort((a, b) => a.preco - b.preco);
    const min = p.hotels[0], max = p.hotels[p.hotels.length - 1];
    const diff = min.preco ? max.preco / min.preco - 1 : 0;
    if (diff < threshold) continue;
    // diferença observada = quanto o hotel mais caro pagou acima do preço médio do mais barato (não é economia garantida)
    const diferencaObservada = (max.preco - min.preco) * max.qty;
    out.push({ ...p, menor: min, maior: max, diferencaPct: diff, diferencaObservada });
  }
  out.sort((a, b) => b.diferencaObservada - a.diferencaObservada);
  return out.slice(0, limit);
}

function groups(f) {
  const db = getDb();
  const w = where(f);
  const total = db.prepare(`SELECT COALESCE(SUM(cost),0) t FROM entries ${w.sql}`).get(...w.params).t;
  const list = db.prepare(`SELECT COALESCE(group_code,'—') code, COALESCE(group_name,'NÃO CLASSIFICADO') name, SUM(cost) total, COUNT(*) n
    FROM entries ${w.sql} GROUP BY group_code ORDER BY total DESC`).all(...w.params);
  // variação entre períodos: último mês com dados no filtro vs mês anterior
  const months = db.prepare(`SELECT DISTINCT year, month FROM entries ${w.sql} ORDER BY year DESC, month DESC LIMIT 2`).all(...w.params);
  let comparison = null;
  if (months.length === 2) {
    const [cur, prev] = months;
    const per = (y, m) => new Map(db.prepare(`SELECT group_code, SUM(cost) t FROM entries ${where({ ...f, year: y, from: m, to: m, month: null }).sql} GROUP BY group_code`)
      .all(...where({ ...f, year: y, from: m, to: m, month: null }).params).map((r) => [r.group_code || '—', r.t]));
    const a = per(cur.year, cur.month), b = per(prev.year, prev.month);
    comparison = { atual: `${MONTHS[cur.month - 1]}/${cur.year}`, anterior: `${MONTHS[prev.month - 1]}/${prev.year}` };
    for (const g of list) { g.atual = a.get(g.code) || 0; g.anterior = b.get(g.code) || 0; g.variacao = g.anterior ? g.atual / g.anterior - 1 : null; }
  }
  for (const g of list) g.share = total ? g.total / total : 0;
  const monthly = db.prepare(`SELECT year, month, COALESCE(group_code,'—') code, SUM(cost) total FROM entries ${w.sql} GROUP BY year, month, group_code ORDER BY year, month`).all(...w.params);
  const byHotel = db.prepare(`SELECT COALESCE(group_code,'—') code, hotel_code, SUM(cost) total FROM entries ${w.sql} GROUP BY group_code, hotel_code`).all(...w.params);
  return { total, list, monthly: monthly.map((r) => ({ ...r, label: `${MONTHS[r.month - 1]}/${String(r.year).slice(2)}` })), byHotel, comparison };
}

function groupDetail(code, f) {
  const db = getDb();
  const gf = { ...f, group: [code] };
  const w = where(gf);
  const total = db.prepare(`SELECT COALESCE(SUM(cost),0) t FROM entries ${w.sql}`).get(...w.params).t;
  const subgroups = db.prepare(`SELECT subgroup_code code, subgroup_name name, SUM(cost) total, COUNT(*) n FROM entries ${w.sql}
    GROUP BY subgroup_code ORDER BY total DESC`).all(...w.params).map((s) => ({ ...s, share: total ? s.total / total : 0 }));
  const monthly = db.prepare(`SELECT year, month, subgroup_code code, SUM(cost) total FROM entries ${w.sql} GROUP BY year, month, subgroup_code ORDER BY year, month`).all(...w.params);
  const byHotel = db.prepare(`SELECT subgroup_code code, hotel_code, SUM(cost) total FROM entries ${w.sql} GROUP BY subgroup_code, hotel_code`).all(...w.params);
  const topSuppliers = db.prepare(`SELECT nome_fantasia name, SUM(cost) total FROM entries ${w.sql} GROUP BY nome_fantasia ORDER BY total DESC LIMIT 10`).all(...w.params);
  return { total, subgroups, monthly: monthly.map((r) => ({ ...r, label: `${MONTHS[r.month - 1]}/${String(r.year).slice(2)}` })), byHotel, topSuppliers };
}

/** Curva ABC de fornecedores — mesma metodologia da aba CAD_FORNECEDORES (por NOME FANTASIA). */
function suppliersAbc(f) {
  const db = getDb();
  const s = getSettings();
  const w = where(f);
  const rows = db.prepare(`SELECT nome_fantasia name, SUM(cost) total, COUNT(*) n,
    COUNT(DISTINCT supplier_cnpj || '|' || nf || '|' || hotel_code) notas, COUNT(DISTINCT hotel_code) hoteis,
    GROUP_CONCAT(DISTINCT supplier_cnpj) cnpjs, MAX(emissao) ultima FROM entries ${w.sql} GROUP BY nome_fantasia`).all(...w.params);
  const abc = finance.abcCurve(rows, s.abc_limite_a, s.abc_limite_b);
  const summary = { A: { n: 0, total: 0 }, B: { n: 0, total: 0 }, C: { n: 0, total: 0 }, '-': { n: 0, total: 0 } };
  for (const r of abc) { summary[r.class].n++; summary[r.class].total += r.total; }
  return { list: abc, summary, limites: { A: s.abc_limite_a, B: s.abc_limite_b } };
}

function supplierDetail(name, f) {
  const db = getDb();
  const sf = { ...f, supplier: name };
  const w = where(sf);
  const k = db.prepare(`SELECT COALESCE(SUM(cost),0) total, COUNT(*) n, COUNT(DISTINCT supplier_cnpj || '|' || nf || '|' || hotel_code) notas,
    MIN(emissao) primeira, MAX(emissao) ultima FROM entries ${w.sql}`).get(...w.params);
  const cnpjs = db.prepare(`SELECT DISTINCT supplier_cnpj cnpj, razao_social FROM entries ${w.sql}`).all(...w.params);
  const monthly = db.prepare(`SELECT year, month, SUM(cost) total, COUNT(*) n FROM entries ${w.sql} GROUP BY year, month ORDER BY year, month`).all(...w.params);
  const byHotel = db.prepare(`SELECT hotel_code, SUM(cost) total, COUNT(*) n FROM entries ${w.sql} GROUP BY hotel_code ORDER BY total DESC`).all(...w.params);
  const byGroup = db.prepare(`SELECT group_name name, SUM(cost) total FROM entries ${w.sql} GROUP BY group_code ORDER BY total DESC`).all(...w.params);
  const products = db.prepare(`SELECT product_id id, item, unit, SUM(qty) qty, SUM(cost) total, COUNT(*) n,
    SUM(CASE WHEN effect='ENTRA' AND qty>0 AND total>0 THEN total END) / SUM(CASE WHEN effect='ENTRA' AND qty>0 AND total>0 THEN qty END) preco_medio
    FROM entries ${w.sql} GROUP BY product_id ORDER BY total DESC LIMIT 50`).all(...w.params);
  const notes = db.prepare(`SELECT nf, emissao, hotel_code, supplier_cnpj, SUM(cost) total, COUNT(*) itens FROM entries ${w.sql}
    GROUP BY supplier_cnpj, nf, hotel_code, emissao ORDER BY emissao DESC LIMIT 200`).all(...w.params);
  return { name, kpis: k, cnpjs, monthly: monthly.map((r) => ({ ...r, label: `${MONTHS[r.month - 1]}/${String(r.year).slice(2)}` })), byHotel, byGroup, products, notes };
}

const PRODUCT_SORT = { total: 'total DESC', qty: 'qty DESC', n: 'n DESC', item: 'item ASC', preco: 'preco_medio DESC' };

function products(f, { search = '', sort = 'total', page = 1, pageSize = 50 } = {}) {
  const db = getDb();
  const w = where(f);
  const c = [w.sql ? w.sql.replace(/^WHERE /, '') : '1=1'];
  const p = [...w.params];
  if (search) { c.push('item_norm LIKE ?'); p.push(`%${require('./parser').normItem(search)}%`); }
  const base = `FROM entries WHERE ${c.join(' AND ')} GROUP BY product_id`;
  const count = db.prepare(`SELECT COUNT(*) n FROM (SELECT 1 ${base})`).get(...p).n;
  const rows = db.prepare(`SELECT product_id id, item, unit, group_name, subgroup_name, SUM(cost) total, SUM(qty) qty, COUNT(*) n,
      SUM(CASE WHEN effect='ENTRA' AND qty>0 AND total>0 THEN total END) / SUM(CASE WHEN effect='ENTRA' AND qty>0 AND total>0 THEN qty END) preco_medio,
      MIN(CASE WHEN effect='ENTRA' AND qty>0 AND total>0 THEN unit_price END) preco_min, MAX(CASE WHEN effect='ENTRA' AND qty>0 AND total>0 THEN unit_price END) preco_max,
      COUNT(DISTINCT nome_fantasia) fornecedores, COUNT(DISTINCT hotel_code) hoteis, MAX(emissao) ultima
    ${base} ORDER BY ${PRODUCT_SORT[sort] || PRODUCT_SORT.total} LIMIT ? OFFSET ?`).all(...p, pageSize, (page - 1) * pageSize);
  return { total: count, page, pageSize, rows };
}

function productDetail(id, f) {
  const db = getDb();
  const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!prod) return null;
  const w = where({ ...f, product: id }, { omit: [] });
  const valid = `${w.sql ? w.sql + ' AND' : 'WHERE'} effect = 'ENTRA' AND qty > 0 AND total > 0`;
  const k = db.prepare(`SELECT COALESCE(SUM(cost),0) total, SUM(qty) qty, COUNT(*) n FROM entries ${w.sql}`).get(...w.params);
  const price = db.prepare(`SELECT SUM(total)/SUM(qty) medio, MIN(unit_price) min, MAX(unit_price) max FROM entries ${valid}`).get(...w.params);
  const monthly = db.prepare(`SELECT year, month, SUM(total)/SUM(qty) preco, SUM(qty) qty, SUM(total) valor FROM entries ${valid} GROUP BY year, month ORDER BY year, month`).all(...w.params);
  const bySupplier = db.prepare(`SELECT nome_fantasia name, SUM(total)/SUM(qty) preco, SUM(qty) qty, SUM(total) valor, COUNT(*) n, MAX(emissao) ultima FROM entries ${valid} GROUP BY nome_fantasia ORDER BY preco`).all(...w.params);
  const byHotel = db.prepare(`SELECT hotel_code, SUM(total)/SUM(qty) preco, SUM(qty) qty, SUM(total) valor, COUNT(*) n FROM entries ${valid} GROUP BY hotel_code ORDER BY preco`).all(...w.params);
  const purchases = db.prepare(`SELECT id, emissao, nf, hotel_code, nome_fantasia, qty, unit_price, total, cost, tipo_compra, effect FROM entries ${w.sql} ORDER BY emissao DESC LIMIT 300`).all(...w.params);
  const variants = db.prepare('SELECT id, unit, (SELECT COUNT(*) FROM entries e WHERE e.product_id = p.id) n FROM products p WHERE item_norm = ? AND id <> ?').all(prod.item_norm, id);
  return { product: prod, kpis: { ...k, precoMedio: price.medio, precoMin: price.min, precoMax: price.max }, monthly: monthly.map((r) => ({ ...r, label: `${MONTHS[r.month - 1]}/${String(r.year).slice(2)}` })), bySupplier, byHotel, purchases, variants };
}

const ENTRY_SORT = { emissao: 'emissao', cost: 'cost', total: 'total', nf: 'nf', item: 'item_norm', fornecedor: 'nome_fantasia', hotel: 'hotel_code' };

function entriesQuery(f, { q = '', nf = '', sort = 'emissao', dir = 'desc', page = 1, pageSize = 50, limit } = {}) {
  const db = getDb();
  const w = where(f);
  const c = [w.sql ? w.sql.replace(/^WHERE /, '') : '1=1'];
  const p = [...w.params];
  if (nf) { c.push('nf LIKE ?'); p.push(`%${String(nf).replace(/\D/g, '')}%`); }
  if (q) {
    const t = `%${require('./parser').normItem(q)}%`;
    c.push('(item_norm LIKE ? OR UPPER(nome_fantasia) LIKE ? OR UPPER(razao_social) LIKE ? OR nf LIKE ? OR supplier_cnpj LIKE ?)');
    p.push(t, t, t, `%${q}%`, `%${String(q).replace(/\D/g, '') || '§'}%`);
  }
  const whereSql = `WHERE ${c.join(' AND ')}`;
  const col = ENTRY_SORT[sort] || 'emissao';
  const order = `${col} ${dir === 'asc' ? 'ASC' : 'DESC'}, id DESC`;
  const agg = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(cost),0) custo FROM entries ${whereSql}`).get(...p);
  const lim = limit || pageSize;
  const rows = db.prepare(`SELECT * FROM entries ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...p, lim, limit ? 0 : (page - 1) * pageSize);
  return { total: agg.n, custo: agg.custo, page, pageSize, rows };
}

module.exports = {
  MONTHS, meta, overview, hotelDetail, hotelComparison, priceComparison, groups, groupDetail,
  suppliersAbc, supplierDetail, products, productDetail, entriesQuery, budgetTotal, budgetByHotelMonth,
};
