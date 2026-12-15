/**
 * CENTRAL DE IMPORTAÇÃO
 *
 * Fluxo: upload -> leitura -> validação -> prévia (nada é gravado nos lançamentos)
 *        -> confirmação -> gravação em UMA transação -> recálculo de alertas.
 *
 * Identificação de duplicidade (não usa só o nº da NF):
 *   chave de negócio = hotel (CNPJ ou código) + CNPJ do fornecedor + NF + emissão
 *                      + item normalizado + nº de ocorrência do item na nota.
 *   A ocorrência existe porque a mesma nota pode trazer o mesmo item mais de uma vez
 *   (a planilha inicial tem 510 linhas assim). As linhas repetidas são ordenadas por
 *   quantidade e valor antes de numerar, para a chave não depender da ordem das linhas.
 *   hash de conteúdo = tipo, grupo, subgrupo, unidade, quantidade, valor, fornecedor...
 *
 *   - chave nova                              -> NOVO
 *   - chave existente e mesmo conteúdo         -> JÁ EXISTENTE (ignorado)
 *   - chave existente e conteúdo diferente     -> ALTERADO (só aplica com confirmação + justificativa)
 *   - chave nova, mas a mesma NF do mesmo fornecedor já existe com outro hotel/data,
 *     ou nota já existente recebendo item novo -> REVISÃO MANUAL (possível duplicidade)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getDb, getSettings, audit, DATA_DIR } = require('../db');
const { readWorkbook } = require('../excel');
const { parseWorkbookData, normItem } = require('./parser');
const finance = require('../finance');

const STAGING_DIR = path.join(DATA_DIR, 'staging');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function loadCatalog(db) {
  const hotels = db.prepare('SELECT * FROM hotels').all();
  const aliases = db.prepare('SELECT * FROM hotel_aliases').all();
  const groups = db.prepare('SELECT * FROM cost_groups').all();
  const subgroups = db.prepare('SELECT * FROM cost_subgroups').all();
  const types = db.prepare('SELECT * FROM purchase_types').all();
  const units = db.prepare('SELECT * FROM units').all();
  return { hotels, aliases, groups, subgroups, types, units };
}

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

function contentHash(e) {
  return sha(JSON.stringify([e.tipo_compra, e.group_name, e.subgroup_name, e.unit, e.qty, e.total,
    e.razao_social, e.nome_fantasia, e.faturamento_orig, e.origem_obs, e.item]));
}

/** Normaliza, valida e calcula as chaves de todas as linhas da BASE. */
function analyzeEntries(parsedEntries, resolvers) {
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
    list.forEach((r, i) => { r.business_key = sha(`${r._base}|${i + 1}`); r.content_hash = contentHash(r); });
  }
  return rows;
}

/** Compara as linhas com o banco e separa em categorias. */
function classify(db, rows) {
  const byKey = db.prepare('SELECT id, content_hash FROM entries WHERE business_key = ?');
  const sameNf = db.prepare('SELECT DISTINCT hotel_code, emissao FROM entries WHERE supplier_cnpj = ? AND nf = ?');
  const noteItems = db.prepare('SELECT COUNT(*) n FROM entries WHERE supplier_cnpj = ? AND nf = ? AND hotel_code = ? AND emissao = ? AND item_norm = ?');
  const nfCache = new Map();
  const out = { novos: [], existentes: [], alterados: [], revisao: [], erros: [] };
  // notas totalmente novas no banco não geram revisão de item
  for (const r of rows) {
    if (r.errors.length) { out.erros.push(r); continue; }
    const ex = byKey.get(r.business_key);
    if (ex) {
      if (ex.content_hash === r.content_hash) out.existentes.push(r);
      else { r.existing_id = ex.id; out.alterados.push(r); }
      continue;
    }
    const k = `${r.supplier_cnpj}|${r.nf}`;
    if (!nfCache.has(k)) nfCache.set(k, sameNf.all(r.supplier_cnpj, r.nf));
    const prior = nfCache.get(k);
    if (prior.length) {
      const otherNote = prior.filter((p) => p.hotel_code !== r.hotel_code || p.emissao !== r.emissao);
      const sameNote = prior.find((p) => p.hotel_code === r.hotel_code && p.emissao === r.emissao);
      if (sameNote && noteItems.get(r.supplier_cnpj, r.nf, r.hotel_code, r.emissao, r.item_norm).n === 0) {
        r.review_reason = 'Nota já importada, mas este item não existia nela (descrição diferente ou item novo)';
        out.revisao.push(r); continue;
      }
      if (!sameNote && otherNote.length) {
        r.review_reason = `Mesma NF do mesmo fornecedor já existe com ${otherNote.map((p) => `${p.hotel_code} em ${p.emissao}`).join(', ')}`;
        out.revisao.push(r); continue;
      }
    }
    out.novos.push(r);
  }
  return out;
}

function compareBudget(db, budget, resolvers) {
  if (!budget || !budget.lines.length) return { available: false };
  const errors = [];
  const lines = [];
  for (const l of budget.lines) {
    if (!resolvers.hotelByCode.has(l.hotel_code)) { errors.push(`Orçamento: hotel ${l.hotel_code} não cadastrado`); continue; }
    lines.push(l);
  }
  const cur = db.prepare('SELECT id FROM budget_versions WHERE year = ? AND is_current = 1').get(budget.year);
  const curMap = new Map();
  if (cur) for (const l of db.prepare('SELECT * FROM budget_lines WHERE version_id = ?').all(cur.id)) curMap.set(`${l.hotel_code}|${l.month}`, l.amount);
  const changes = [];
  for (const l of lines) {
    const before = curMap.has(`${l.hotel_code}|${l.month}`) ? curMap.get(`${l.hotel_code}|${l.month}`) : null;
    if (before === null || Math.abs(before - l.amount) > 1e-9) changes.push({ hotel_code: l.hotel_code, month: l.month, antes: before, depois: l.amount });
  }
  const total = lines.reduce((s, l) => s + l.amount, 0);
  return { available: true, year: budget.year, total, lines, changes, hasCurrent: !!cur, errors: [...new Set(errors)] };
}

const brief = (r) => ({
  linha: r.row, nf: r.nf, emissao: r.emissao, fornecedor: r.nome_fantasia, hotel: r.hotel_code,
  item: r.item, med: r.unit, qnt: r.qty, total: r.total, custo: r.cost,
  erros: r.errors, avisos: r.warnings, motivo: r.review_reason,
});

/** ETAPAS 2 a 4: lê, valida e monta a prévia. Nada é gravado em lançamentos. */
async function createPreview({ filePath, originalName, userId }) {
  const db = getDb();
  const buf = fs.readFileSync(filePath);
  const hash = sha(buf);
  const wb = await readWorkbook(filePath);
  const parsed = parseWorkbookData(wb);
  const structureErrors = [];
  if (!wb.sheets.BASE) structureErrors.push('Aba BASE não encontrada.');
  if (parsed.base.missingColumns.length) structureErrors.push(`Colunas obrigatórias ausentes na BASE: ${parsed.base.missingColumns.join(', ')}`);

  const { diff, all } = mergeCatalog(loadCatalog(db), parsed.cadastros);
  const resolvers = buildResolvers(all);
  const rows = structureErrors.length ? [] : analyzeEntries(parsed.base.entries, resolvers);
  const cls = classify(db, rows);
  const budget = compareBudget(db, parsed.budget, resolvers);

  const knownSup = new Set(db.prepare('SELECT cnpj FROM suppliers').all().map((s) => s.cnpj));
  const newSuppliers = new Map();
  const knownProd = new Set(db.prepare('SELECT item_norm || \'|\' || unit k FROM products').all().map((p) => p.k));
  const newProducts = new Map();
  for (const r of [...cls.novos, ...cls.revisao]) {
    if (!knownSup.has(r.supplier_cnpj) && !newSuppliers.has(r.supplier_cnpj)) newSuppliers.set(r.supplier_cnpj, r.nome_fantasia);
    const pk = `${r.item_norm}|${r.unit}`;
    if (!knownProd.has(pk) && !newProducts.has(pk)) newProducts.set(pk, { item: r.item, med: r.unit });
  }
  const valid = rows.filter((r) => !r.errors.length && r.emissao);
  const dates = valid.map((r) => r.emissao).sort();
  const sumCost = (list) => list.reduce((s, r) => s + r.cost, 0);
  const warnCount = {};
  for (const r of valid) for (const w of r.warnings) { const k = w.replace(/:.*$/, '').replace(/\(.*\)/, '').trim(); warnCount[k] = (warnCount[k] || 0) + 1; }
  const errCount = {};
  for (const r of cls.erros) for (const e of r.errors) { const k = e.replace(/[:(].*$/, '').trim(); errCount[k] = (errCount[k] || 0) + 1; }

  const summary = {
    arquivo: originalName,
    abas: wb.sheetNames,
    estrutura: { erros: structureErrors, colunas: parsed.base.columns, linhaCabecalho: parsed.base.headerRow + 1 },
    periodo: { inicio: dates[0] || null, fim: dates[dates.length - 1] || null },
    totais: {
      linhas: rows.length,
      novos: cls.novos.length,
      existentes: cls.existentes.length,
      alterados: cls.alterados.length,
      revisao: cls.revisao.length,
      erros: cls.erros.length,
      custoArquivo: sumCost(valid),
      custoNovos: sumCost(cls.novos),
      custoPlanilhaInformado: parsed.params.totalGeral ?? null,
      registrosPlanilhaInformado: parsed.params.registros ?? null,
    },
    avisosPorTipo: warnCount,
    errosPorTipo: errCount,
    novosFornecedores: [...newSuppliers].map(([cnpj, nome]) => ({ cnpj, nome })),
    novosProdutos: [...newProducts.values()],
    cadastros: {
      hoteis: diff.hotels, apelidosHotel: diff.aliases, grupos: diff.groups, subgrupos: diff.subgroups,
      tipos: diff.types, unidades: diff.units, mudancasEfeito: diff.typeEffectChanges,
    },
    orcamento: budget.available ? {
      ano: budget.year, total: budget.total, alteracoes: budget.changes.length, temVersaoAtual: budget.hasCurrent,
      detalheAlteracoes: budget.changes.slice(0, 120), erros: budget.errors,
    } : null,
    toleranciaPlanilha: parsed.tolerance,
    revisaoPlanilha: parsed.revisao,
    amostras: {
      novos: cls.novos.slice(0, 50).map(brief),
      alterados: cls.alterados.slice(0, 200).map(brief),
      revisao: cls.revisao.slice(0, 300).map(brief),
      erros: cls.erros.slice(0, 300).map(brief),
      avisos: valid.filter((r) => r.warnings.length).slice(0, 200).map(brief),
    },
  };

  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const storedName = `${Date.now()}-${hash.slice(0, 12)}${path.extname(originalName).toLowerCase() || '.xlsx'}`;
  fs.copyFileSync(filePath, path.join(UPLOAD_DIR, storedName));
  const info = db.prepare(`INSERT INTO imports(filename, stored_file, sha256, user_id, status, period_start, period_end, rows_in_file, errors, summary_json)
    VALUES (?,?,?,?, 'previa', ?,?,?,?,?)`).run(originalName, storedName, hash, userId || null,
    summary.periodo.inicio, summary.periodo.fim, rows.length, cls.erros.length, JSON.stringify(summary));
  const importId = Number(info.lastInsertRowid);
  const prev = db.prepare("SELECT id, committed_at FROM imports WHERE sha256 = ? AND status = 'importada' AND id <> ?").get(hash, importId);
  if (prev) summary.arquivoJaImportado = { importacao: prev.id, em: prev.committed_at };
  db.prepare('UPDATE imports SET summary_json = ? WHERE id = ?').run(JSON.stringify(summary), importId);

  fs.mkdirSync(STAGING_DIR, { recursive: true });
  fs.writeFileSync(path.join(STAGING_DIR, `import-${importId}.json`), JSON.stringify({ parsed: { cadastros: parsed.cadastros, budget: parsed.budget, entries: parsed.base.entries }, structureErrors }));
  audit(userId, 'importacao.previa', { importId, arquivo: originalName });
  return { importId, summary };
}

const ENTRY_COLS = ['business_key', 'content_hash', 'nf', 'emissao', 'year', 'month', 'supplier_cnpj', 'razao_social', 'nome_fantasia',
  'hotel_cnpj', 'faturamento_orig', 'hotel_code', 'tipo_compra', 'group_code', 'group_name', 'subgroup_code', 'subgroup_name',
  'item', 'item_norm', 'unit', 'qty', 'unit_price', 'total', 'origem_obs', 'effect', 'cost', 'sheet_cost', 'product_id'];

/** ETAPAS 5 a 7: grava tudo em uma única transação. */
function commitImport(importId, { userId, applyUpdates = false, includeReview = false, updateBudget = true, justification = '' } = {}) {
  const db = getDb();
  const imp = db.prepare('SELECT * FROM imports WHERE id = ?').get(importId);
  if (!imp) throw httpError(404, 'Importação não encontrada');
  if (imp.status !== 'previa') throw httpError(409, `Importação está com status "${imp.status}"`);
  if (applyUpdates && !String(justification || '').trim()) throw httpError(400, 'Informe a justificativa para atualizar registros existentes');
  const stagingFile = path.join(STAGING_DIR, `import-${importId}.json`);
  if (!fs.existsSync(stagingFile)) throw httpError(410, 'Prévia expirada. Envie o arquivo novamente.');
  const staged = JSON.parse(fs.readFileSync(stagingFile, 'utf8'));
  if (staged.structureErrors?.length) throw httpError(400, 'A planilha tem erros de estrutura e não pode ser importada.');

  const run = db.transaction(() => {
    // 1) cadastros novos
    const { diff, all } = mergeCatalog(loadCatalog(db), staged.parsed.cadastros);
    for (const h of diff.hotels) db.prepare('INSERT INTO hotels(code, name, active) VALUES (?,?,?)').run(h.code, h.name, h.active ? 1 : 0);
    for (const a of diff.aliases) db.prepare('INSERT OR IGNORE INTO hotel_aliases(name_on_invoice, cnpj, hotel_code) VALUES (?,?,?)').run(a.name_on_invoice, a.cnpj, a.hotel_code);
    for (const g of diff.groups) db.prepare('INSERT INTO cost_groups(code, name, active) VALUES (?,?,?)').run(g.code, g.name, g.active ? 1 : 0);
    for (const s of diff.subgroups) db.prepare('INSERT OR IGNORE INTO cost_subgroups(code, group_code, name, active) VALUES (?,?,?,?)').run(s.code, s.group_code, s.name, s.active ? 1 : 0);
    for (const t of diff.types) db.prepare('INSERT INTO purchase_types(name, effect, description, active) VALUES (?,?,?,?)').run(t.name, t.effect, t.description, t.active ? 1 : 0);
    for (const u of diff.units) db.prepare('INSERT INTO units(sigla, description, variations, active) VALUES (?,?,?,?)').run(u.sigla, u.description, u.variations, u.active ? 1 : 0);

    // 2) reclassifica contra o banco atual (pode ter mudado desde a prévia)
    const resolvers = buildResolvers(all);
    const rows = analyzeEntries(staged.parsed.entries, resolvers);
    const cls = classify(db, rows);

    const supUpsert = db.prepare(`INSERT INTO suppliers(cnpj, razao_social, nome_fantasia, first_import_id) VALUES (?,?,?,?)
      ON CONFLICT(cnpj) DO UPDATE SET razao_social = excluded.razao_social, nome_fantasia = excluded.nome_fantasia`);
    const prodGet = db.prepare('SELECT id FROM products WHERE item_norm = ? AND unit = ?');
    const prodIns = db.prepare('INSERT INTO products(item_norm, unit, item, group_code, subgroup_code, first_import_id) VALUES (?,?,?,?,?,?)');
    const productId = (r) => {
      const p = prodGet.get(r.item_norm, r.unit || '');
      if (p) return p.id;
      return Number(prodIns.run(r.item_norm, r.unit || '', r.item, r.group_code, r.subgroup_code, importId).lastInsertRowid);
    };
    const insEntry = db.prepare(`INSERT INTO entries(${ENTRY_COLS.join(',')}, import_id, last_import_id) VALUES (${ENTRY_COLS.map(() => '?').join(',')}, ?, ?)`);
    const hist = db.prepare('INSERT INTO entry_history(entry_id, business_key, import_id, action, before_json, after_json, user_id) VALUES (?,?,?,?,?,?,?)');
    const values = (r) => ENTRY_COLS.map((c) => (r[c] === undefined ? null : r[c]));

    const toInsert = includeReview ? [...cls.novos, ...cls.revisao] : cls.novos;
    let inserted = 0, updated = 0;
    for (const r of toInsert) {
      supUpsert.run(r.supplier_cnpj, r.razao_social, r.nome_fantasia, importId);
      r.product_id = productId(r);
      r.unit = r.unit || '';
      const id = Number(insEntry.run(...values(r), importId, importId).lastInsertRowid);
      hist.run(id, r.business_key, importId, 'insert', null, null, userId || null);
      inserted++;
    }
    if (applyUpdates) {
      const getFull = db.prepare('SELECT * FROM entries WHERE id = ?');
      const upd = db.prepare(`UPDATE entries SET ${ENTRY_COLS.filter((c) => c !== 'business_key').map((c) => `${c} = ?`).join(', ')},
        last_import_id = ?, updated_at = datetime('now') WHERE id = ?`);
      for (const r of cls.alterados) {
        const before = getFull.get(r.existing_id);
        supUpsert.run(r.supplier_cnpj, r.razao_social, r.nome_fantasia, importId);
        r.product_id = productId(r);
        r.unit = r.unit || '';
        upd.run(...ENTRY_COLS.filter((c) => c !== 'business_key').map((c) => (r[c] === undefined ? null : r[c])), importId, r.existing_id);
        hist.run(r.existing_id, r.business_key, importId, 'update', JSON.stringify(before), JSON.stringify(getFull.get(r.existing_id)), userId || null);
        updated++;
      }
    }
    const ignored = cls.existentes.length + (applyUpdates ? 0 : cls.alterados.length) + (includeReview ? 0 : cls.revisao.length);

    // 3) orçamento versionado
    let budgetChanged = 0;
    const budget = compareBudget(db, staged.parsed.budget, resolvers);
    if (updateBudget && budget.available && budget.changes.length) {
      db.prepare('UPDATE budget_versions SET is_current = 0 WHERE year = ?').run(budget.year);
      const vid = Number(db.prepare('INSERT INTO budget_versions(year, import_id, user_id, is_current, notes) VALUES (?,?,?,1,?)')
        .run(budget.year, importId, userId || null, `Importado de ${imp.filename}`).lastInsertRowid);
      const ins = db.prepare('INSERT INTO budget_lines(version_id, hotel_code, month, amount) VALUES (?,?,?,?)');
      for (const l of budget.lines) ins.run(vid, l.hotel_code, l.month, l.amount);
      budgetChanged = budget.changes.length;
    }

    const imported = [...toInsert, ...(applyUpdates ? cls.alterados : [])].map((r) => r.emissao).sort();
    const result = {
      importados: inserted, atualizados: updated, ignorados: ignored, erros: cls.erros.length,
      revisaoImportados: includeReview ? cls.revisao.length : 0,
      periodo: { inicio: imported[0] || null, fim: imported[imported.length - 1] || null },
      orcamentoAlteracoes: budgetChanged,
      cadastrosNovos: { hoteis: diff.hotels.length, grupos: diff.groups.length, subgrupos: diff.subgroups.length, tipos: diff.types.length, unidades: diff.units.length, apelidos: diff.aliases.length },
    };
    const summary = JSON.parse(imp.summary_json || '{}');
    summary.resultado = result;
    db.prepare(`UPDATE imports SET status = 'importada', committed_at = datetime('now'), inserted = ?, updated = ?, ignored = ?, errors = ?,
      budget_changed = ?, justification = ?, summary_json = ?, period_start = COALESCE(?, period_start), period_end = COALESCE(?, period_end) WHERE id = ?`)
      .run(inserted, updated, ignored, cls.erros.length, budgetChanged, justification || null, JSON.stringify(summary), result.periodo.inicio, result.periodo.fim, importId);
    audit(userId, 'importacao.confirmada', { importId, ...result });
    return result;
  });

  try {
    const result = run();
    fs.rmSync(stagingFile, { force: true });
    return result;
  } catch (err) {
    if (!err.status) {
      db.prepare("UPDATE imports SET status = 'falhou', error_message = ? WHERE id = ?").run(String(err.message).slice(0, 500), importId);
    }
    throw err;
  }
}

function discardPreview(importId, userId) {
  const db = getDb();
  const imp = db.prepare('SELECT status FROM imports WHERE id = ?').get(importId);
  if (!imp) throw httpError(404, 'Importação não encontrada');
  if (imp.status !== 'previa') throw httpError(409, 'Só é possível descartar uma prévia');
  db.prepare("UPDATE imports SET status = 'descartada' WHERE id = ?").run(importId);
  fs.rmSync(path.join(STAGING_DIR, `import-${importId}.json`), { force: true });
  audit(userId, 'importacao.descartada', { importId });
}

/** Verifica se a reversão é segura (nenhum registro desta importação foi alterado por outra depois). */
function revertCheck(db, importId) {
  const conflicts = db.prepare(`SELECT COUNT(*) n FROM entry_history h JOIN entries e ON e.id = h.entry_id
    WHERE h.import_id = ? AND h.action IN ('insert','update') AND e.last_import_id <> ?`).get(importId, importId).n;
  const laterBudget = db.prepare(`SELECT COUNT(*) n FROM budget_versions b WHERE b.import_id IS NOT NULL AND b.import_id > ?
    AND b.year IN (SELECT year FROM budget_versions WHERE import_id = ?)`).get(importId, importId).n;
  return { conflicts, laterBudget, safe: conflicts === 0 && laterBudget === 0 };
}

function revertImport(importId, userId) {
  const db = getDb();
  const imp = db.prepare('SELECT * FROM imports WHERE id = ?').get(importId);
  if (!imp) throw httpError(404, 'Importação não encontrada');
  if (imp.status !== 'importada') throw httpError(409, 'Só é possível reverter uma importação concluída');
  const check = revertCheck(db, importId);
  if (!check.safe) {
    throw httpError(409, `Reversão bloqueada para não afetar outras importações: ${check.conflicts} lançamento(s) foram alterados por importações posteriores` +
      (check.laterBudget ? ' e existe versão de orçamento posterior' : '') + '. Reverta primeiro as importações mais recentes.');
  }
  const run = db.transaction(() => {
    const hist = db.prepare('INSERT INTO entry_history(entry_id, business_key, import_id, action, before_json, after_json, user_id) VALUES (?,?,?,?,?,?,?)');
    let removed = 0, restored = 0;
    const updates = db.prepare("SELECT * FROM entry_history WHERE import_id = ? AND action = 'update' ORDER BY id DESC").all(importId);
    for (const h of updates) {
      const before = JSON.parse(h.before_json);
      const cols = Object.keys(before).filter((c) => c !== 'id');
      db.prepare(`UPDATE entries SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => before[c]), h.entry_id);
      hist.run(h.entry_id, h.business_key, importId, 'revert_update', h.after_json, h.before_json, userId || null);
      restored++;
    }
    const inserts = db.prepare("SELECT * FROM entry_history WHERE import_id = ? AND action = 'insert'").all(importId);
    const getE = db.prepare('SELECT * FROM entries WHERE id = ?');
    const del = db.prepare('DELETE FROM entries WHERE id = ?');
    for (const h of inserts) {
      const e = getE.get(h.entry_id);
      if (!e) continue;
      hist.run(h.entry_id, h.business_key, importId, 'revert_insert', JSON.stringify(e), null, userId || null);
      del.run(h.entry_id);
      removed++;
    }
    // produtos e fornecedores criados por esta importação e que ficaram sem uso
    db.prepare('DELETE FROM products WHERE first_import_id = ? AND id NOT IN (SELECT DISTINCT product_id FROM entries WHERE product_id IS NOT NULL)').run(importId);
    db.prepare('DELETE FROM suppliers WHERE first_import_id = ? AND cnpj NOT IN (SELECT DISTINCT supplier_cnpj FROM entries WHERE supplier_cnpj IS NOT NULL)').run(importId);
    // orçamento: remove a versão criada e reativa a anterior
    const versions = db.prepare('SELECT * FROM budget_versions WHERE import_id = ?').all(importId);
    for (const v of versions) {
      db.prepare('DELETE FROM budget_versions WHERE id = ?').run(v.id);
      if (v.is_current) {
        const prev = db.prepare('SELECT id FROM budget_versions WHERE year = ? ORDER BY id DESC LIMIT 1').get(v.year);
        if (prev) db.prepare('UPDATE budget_versions SET is_current = 1 WHERE id = ?').run(prev.id);
      }
    }
    db.prepare("UPDATE imports SET status = 'revertida', reverted_at = datetime('now') WHERE id = ?").run(importId);
    audit(userId, 'importacao.revertida', { importId, removidos: removed, restaurados: restored, orcamentos: versions.length });
    return { removidos: removed, restaurados: restored, versoesOrcamentoRemovidas: versions.length };
  });
  return run();
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

module.exports = { createPreview, commitImport, discardPreview, revertImport, revertCheck, analyzeEntries, buildResolvers, classify, httpError, UPLOAD_DIR };
