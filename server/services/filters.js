/**
 * Filtros globais -> cláusula WHERE parametrizada (sem concatenar valores do usuário).
 * Parâmetros aceitos: year, from, to (mês inicial/final), month, hotel, group, subgroup,
 * supplier (nome fantasia), product (id), tipo.
 */
function parseFilters(q = {}) {
  const int = (v) => (v === undefined || v === '' || v === null ? null : Number.parseInt(v, 10));
  const list = (v) => (v === undefined || v === '' || v === null ? null : String(v).split(',').map((s) => s.trim()).filter(Boolean));
  const f = {
    year: int(q.year),
    from: int(q.from),
    to: int(q.to),
    month: int(q.month),
    hotel: list(q.hotel),
    group: list(q.group),
    subgroup: list(q.subgroup),
    supplier: q.supplier ? String(q.supplier) : null,
    product: int(q.product),
    tipo: q.tipo ? String(q.tipo) : null,
  };
  if (f.month) { f.from = f.month; f.to = f.month; }
  return f;
}

function where(f, { omit = [], alias = '' } = {}) {
  const a = alias ? `${alias}.` : '';
  const c = [], p = [];
  const skip = new Set(omit);
  if (f.year && !skip.has('year')) { c.push(`${a}year = ?`); p.push(f.year); }
  if (!skip.has('period')) {
    if (f.from) { c.push(`${a}month >= ?`); p.push(f.from); }
    if (f.to) { c.push(`${a}month <= ?`); p.push(f.to); }
  }
  const inList = (col, vals) => { c.push(`${a}${col} IN (${vals.map(() => '?').join(',')})`); p.push(...vals); };
  if (f.hotel && !skip.has('hotel')) inList('hotel_code', f.hotel);
  if (f.group && !skip.has('group')) inList('group_code', f.group);
  if (f.subgroup && !skip.has('subgroup')) inList('subgroup_code', f.subgroup);
  if (f.supplier && !skip.has('supplier')) { c.push(`${a}nome_fantasia = ?`); p.push(f.supplier); }
  if (f.product && !skip.has('product')) { c.push(`${a}product_id = ?`); p.push(f.product); }
  if (f.tipo && !skip.has('tipo')) { c.push(`${a}tipo_compra = ?`); p.push(f.tipo); }
  return { sql: c.length ? `WHERE ${c.join(' AND ')}` : '', and: c.length ? `AND ${c.join(' AND ')}` : '', params: p };
}

/** Filtros que não se aplicam ao orçamento (orçamento é por hotel × mês). */
function budgetApplies(f) {
  return !(f.group || f.subgroup || f.supplier || f.product || f.tipo);
}

module.exports = { parseFilters, where, budgetApplies };
