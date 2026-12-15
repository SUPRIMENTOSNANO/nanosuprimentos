/**
 * Regras de linha compartilhadas entre o servidor (importação) e a versão estática (navegador):
 * resolução de hotel/grupo/subgrupo, validação e chave de duplicidade.
 * `sha` é a função de hash usada nas chaves (crypto no servidor; texto simples no navegador).
 */
const { normItem } = require('./parser');
const finance = require('../finance');

/** Une o cadastro do banco com o cadastro trazido pela planilha (novos itens). */
function mergeCatalog(dbCat, fileCat) {
  const diff = { hotels: [], aliases: [], groups: [], subgroups: [], types: [], units: [], typeEffectChanges: [] };
  const hotelCodes = new Set(dbCat.hotels.map((h) => h.code));
  for (const h of fileCat.hotels) if (!hotelCodes.has(h.code)) { diff.hotels.push(h); hotelCodes.add(h.code); }
  const aliasKey = (a) => `${a.name_on_invoice || ''}|${a.cnpj || ''}`;
  const aliasKeys = new Set(dbCat.aliases.map(aliasKey));
  for (const a of fileCat.aliases) if (hotelCodes.has(a.hotel_code) && !aliasKeys.has(aliasKey(a))) { diff.aliases.push(a); aliasKeys.add(aliasKey(a)); }
  const groupCodes = new Set(dbCat.groups.map((g) => g.code));
  const groupNames = new Set(dbCat.groups.map((g) => g.name));
  for (const g of fileCat.groups) if (!groupCodes.has(g.code) && !groupNames.has(g.name)) { diff.groups.push(g); groupCodes.add(g.code); groupNames.add(g.name); }
  const subKeys = new Set(dbCat.subgroups.map((s) => s.code));
  for (const s of fileCat.subgroups) if (!subKeys.has(s.code) && groupCodes.has(s.group_code)) { diff.subgroups.push(s); subKeys.add(s.code); }
  const typeMap = new Map(dbCat.types.map((t) => [t.name, t]));
  for (const t of fileCat.types) {
    if (!finance.normalizeEffect(t.effect)) continue;
    const cur = typeMap.get(t.name);
    if (!cur) diff.types.push(t);
    else if (cur.effect !== t.effect) diff.typeEffectChanges.push({ name: t.name, de: cur.effect, para: t.effect });
  }
  const unitSet = new Set(dbCat.units.map((u) => u.sigla));
  for (const u of fileCat.units) if (!unitSet.has(u.sigla)) { diff.units.push(u); unitSet.add(u.sigla); }

  const all = {
    hotels: [...dbCat.hotels, ...diff.hotels],
    aliases: [...dbCat.aliases, ...diff.aliases],
    groups: [...dbCat.groups, ...diff.groups],
    subgroups: [...dbCat.subgroups, ...diff.subgroups],
    // efeito vigente: o do banco (mudanças de efeito não são aplicadas automaticamente)
    types: [...dbCat.types, ...diff.types],
    units: [...dbCat.units, ...diff.units],
  };
  return { diff, all };
}

function buildResolvers(cat) {
  const byCnpj = new Map(), byName = new Map();
  for (const a of cat.aliases) {
    if (a.cnpj) byCnpj.set(a.cnpj, a.hotel_code);
    if (a.name_on_invoice) byName.set(a.name_on_invoice.toUpperCase(), a.hotel_code);
  }
  const hotelByCode = new Map(cat.hotels.map((h) => [h.code, h]));
  const hotelByName = new Map(cat.hotels.map((h) => [h.name.toUpperCase(), h.code]));
  const groupByName = new Map(cat.groups.map((g) => [g.name, g]));
  const subByKey = new Map(cat.subgroups.map((s) => [`${s.group_code}||${s.name}`, s]));
  const typeEffects = new Map(cat.types.map((t) => [t.name, t.effect]));
  const unitSet = new Set(cat.units.map((u) => u.sigla));
  return {
    // mesma prioridade da planilha: CNPJ do hotel, depois o nome na nota
    hotel(e) {
      if (e.hotel_cnpj && byCnpj.has(e.hotel_cnpj)) return byCnpj.get(e.hotel_cnpj);
      if (e.faturamento_orig && byName.has(e.faturamento_orig.toUpperCase())) return byName.get(e.faturamento_orig.toUpperCase());
      if (e.hotel_code_sheet && hotelByCode.has(e.hotel_code_sheet)) return e.hotel_code_sheet;
      if (e.hotel_name_sheet && hotelByName.has(e.hotel_name_sheet.toUpperCase())) return hotelByName.get(e.hotel_name_sheet.toUpperCase());
      return null;
    },
    group: (name) => groupByName.get(name) || null,
    subgroup: (gcode, name) => subByKey.get(`${gcode}||${name}`) || null,
    typeEffects,
    typeKnown: (t) => typeEffects.has(t),
    unitKnown: (u) => unitSet.has(u),
    hotelByCode,
  };
}

function contentHash(e, sha) {
  return sha(JSON.stringify([e.tipo_compra, e.group_name, e.subgroup_name, e.unit, e.qty, e.total,
    e.razao_social, e.nome_fantasia, e.faturamento_orig, e.origem_obs, e.item]));
}

/** Normaliza, valida e calcula as chaves de todas as linhas da BASE. */
function analyzeEntries(parsedEntries, resolvers, sha) {
  const rows = [];
  for (const e of parsedEntries) {
    const errors = [], warnings = [];
    if (!e.nf) errors.push('NF vazia');
    if (!e.emissao) errors.push('Data de emissão inválida');
    if (!e.supplier_cnpj) errors.push('CNPJ do fornecedor vazio');
    const hotel_code = resolvers.hotel(e);
    if (!hotel_code) errors.push(`Hotel não cadastrado (CNPJ ${e.hotel_cnpj || '-'} / "${e.faturamento_orig || e.hotel_name_sheet}")`);
    let group = null, sub = null;
    if (!e.group_name) warnings.push('Sem grupo (entra como NÃO CLASSIFICADO)');
    else {
      group = resolvers.group(e.group_name);
      if (!group) errors.push(`Grupo desconhecido: "${e.group_name}"`);
      else if (!e.subgroup_name) warnings.push('Sem subgrupo');
      else {
        sub = resolvers.subgroup(group.code, e.subgroup_name);
        if (!sub) errors.push(`Subgrupo "${e.subgroup_name}" não existe no grupo ${group.code}`);
      }
    }
    if (!e.tipo_compra) warnings.push('Tipo de compra vazio (considerado ENTRA)');
    else if (!resolvers.typeKnown(e.tipo_compra)) warnings.push(`Tipo de compra não cadastrado: ${e.tipo_compra} (considerado ENTRA)`);
    if (!e.item) warnings.push('Produto sem descrição');
    else if (e.item.replace(/[^A-Za-z]/g, '').length < 3) warnings.push('Descrição de produto muito curta');
    if (e.unit && !resolvers.unitKnown(e.unit)) warnings.push(`Unidade fora do cadastro: ${e.unit}`);
    if (e.total === null) warnings.push('R$/TOTAL vazio ou em texto (custo zero)');
    else if (e.total === 0) warnings.push('R$/TOTAL igual a zero');
    else if (e.total < 0) warnings.push('Valor negativo (devolução/abatimento)');
    if (e.qty === null || e.qty === 0) warnings.push('Quantidade vazia ou zero');
    if (e.emissao && e.emissao > new Date().toISOString().slice(0, 10)) warnings.push('Data de emissão no futuro');

    const effect = finance.costEffect(e.subgroup_name, e.tipo_compra, resolvers.typeEffects);
    const cost = finance.costValue(effect, e.total);
    if (e.sheet_cost !== null && e.sheet_cost !== undefined && Math.abs(e.sheet_cost - cost) > 1e-6) {
      warnings.push(`R$ CUSTO da planilha (${e.sheet_cost}) difere da regra (${cost})`);
    }
    const item_norm = normItem(e.item);
    rows.push({
      ...e, hotel_code, item_norm, effect, cost,
      group_code: group ? group.code : null, subgroup_code: sub ? sub.code : null,
      unit_price: finance.unitPrice(e.total, e.qty),
      year: e.emissao ? Number(e.emissao.slice(0, 4)) : null,
      month: e.emissao ? Number(e.emissao.slice(5, 7)) : null,
      errors, warnings,
    });
  }
  // ocorrência determinística dentro da mesma nota/item
  const groups = new Map();
  for (const r of rows) {
    if (r.errors.length) continue;
    const base = [r.hotel_cnpj || r.hotel_code, r.supplier_cnpj, r.nf, r.emissao, r.item_norm].join('|');
    r._base = base;
    if (!groups.has(base)) groups.set(base, []);
    groups.get(base).push(r);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => (a.qty ?? 0) - (b.qty ?? 0) || (a.total ?? 0) - (b.total ?? 0) || a.row - b.row);
    list.forEach((r, i) => { r.business_key = sha(`${r._base}|${i + 1}`); r.content_hash = contentHash(r, sha); });
  }
  return rows;
}

module.exports = { mergeCatalog, buildResolvers, analyzeEntries, contentHash };
