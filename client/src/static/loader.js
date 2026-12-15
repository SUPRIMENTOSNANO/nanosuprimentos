/**
 * Carrega os dados da planilha Google (via Apps Script) no SQLite do navegador,
 * aplicando as mesmas regras do importador do servidor (parser + rows + finance).
 */
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import schema from '../../../server/schema.sql?raw';
import { setRaw } from './db-shim';
import { parseWorkbookData } from '../../../server/services/parser';
import { mergeCatalog, buildResolvers, analyzeEntries } from '../../../server/services/rows';
import { regenerateAlerts } from '../../../server/services/intelligence';

const plain = (s) => s; // no navegador a chave não precisa de hash, só ser única

export async function fetchSheet(url, key, onProgress) {
  onProgress?.('Buscando dados na planilha do Google…');
  const u = new URL(url);
  u.searchParams.set('chave', key);
  let res;
  try { res = await fetch(u.toString(), { redirect: 'follow' }); } catch {
    throw new Error('Não foi possível acessar o link do Apps Script. Confira se ele foi implantado como "App da Web" com acesso "Qualquer pessoa".');
  }
  if (!res.ok) throw new Error(`O Apps Script respondeu com erro ${res.status}.`);
  onProgress?.('Lendo resposta…');
  let data;
  try { data = await res.json(); } catch { throw new Error('A resposta não veio no formato esperado. Confira se o link termina em /exec.'); }
  if (data.erro) throw new Error(data.erro);
  return data;
}

export async function loadIntoDb(payload, onProgress) {
  onProgress?.('Montando banco de dados no navegador…');
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const raw = new SQL.Database();
  const db = setRaw(raw);
  raw.exec(schema);

  const parsed = parseWorkbookData({ sheets: payload.sheets, sheetNames: payload.sheetNames });
  if (parsed.base.missingColumns.length) throw new Error(`Colunas obrigatórias ausentes na aba BASE: ${parsed.base.missingColumns.join(', ')}`);

  const empty = { hotels: [], aliases: [], groups: [], subgroups: [], types: [], units: [] };
  const { all } = mergeCatalog(empty, parsed.cadastros);
  const ins = (sql, rows) => { const st = raw.prepare(sql); for (const r of rows) st.run(r); st.free(); };
  raw.exec('BEGIN');
  ins('INSERT OR IGNORE INTO hotels(code, name, active) VALUES (?,?,?)', all.hotels.map((h) => [h.code, h.name, h.active ? 1 : 0]));
  ins('INSERT OR IGNORE INTO hotel_aliases(name_on_invoice, cnpj, hotel_code) VALUES (?,?,?)', all.aliases.map((a) => [a.name_on_invoice, a.cnpj, a.hotel_code]));
  ins('INSERT OR IGNORE INTO cost_groups(code, name, active) VALUES (?,?,?)', all.groups.map((g) => [g.code, g.name, g.active ? 1 : 0]));
  ins('INSERT OR IGNORE INTO cost_subgroups(code, group_code, name, active) VALUES (?,?,?,?)', all.subgroups.map((s) => [s.code, s.group_code, s.name, s.active ? 1 : 0]));
  ins('INSERT OR IGNORE INTO purchase_types(name, effect, description, active) VALUES (?,?,?,?)', all.types.map((t) => [t.name, t.effect, t.description, t.active ? 1 : 0]));
  ins('INSERT OR IGNORE INTO units(sigla, description, variations, active) VALUES (?,?,?,?)', all.units.map((u) => [u.sigla, u.description, u.variations, u.active ? 1 : 0]));
  raw.exec(`INSERT INTO imports(id, filename, status, rows_in_file) VALUES (1, '${String(payload.arquivo || 'Planilha Google').replace(/'/g, "''")}', 'importada', ${parsed.base.entries.length})`);
  raw.exec('COMMIT');

  onProgress?.(`Aplicando regras a ${parsed.base.entries.length.toLocaleString('pt-BR')} lançamentos…`);
  await new Promise((r) => setTimeout(r, 0));
  const rows = analyzeEntries(parsed.base.entries, buildResolvers(all), plain);
  const valid = rows.filter((r) => !r.errors.length);

  raw.exec('BEGIN');
  const products = new Map(), suppliers = new Map();
  const pIns = raw.prepare('INSERT INTO products(item_norm, unit, item, group_code, subgroup_code) VALUES (?,?,?,?,?)');
  const sIns = raw.prepare('INSERT OR REPLACE INTO suppliers(cnpj, razao_social, nome_fantasia) VALUES (?,?,?)');
  const eIns = raw.prepare(`INSERT INTO entries(business_key, content_hash, nf, emissao, year, month, supplier_cnpj, razao_social, nome_fantasia, hotel_cnpj,
    faturamento_orig, hotel_code, tipo_compra, group_code, group_name, subgroup_code, subgroup_name, item, item_norm, unit, qty, unit_price, total,
    origem_obs, effect, cost, sheet_cost, product_id, import_id, last_import_id) VALUES (${Array(30).fill('?').join(',')})`);
  let pid = 0;
  for (const r of valid) {
    const unit = r.unit || '';
    const pk = `${r.item_norm}|${unit}`;
    if (!products.has(pk)) { pid++; products.set(pk, pid); pIns.run([r.item_norm, unit, r.item, r.group_code, r.subgroup_code]); }
    if (!suppliers.has(r.supplier_cnpj)) { suppliers.set(r.supplier_cnpj, 1); sIns.run([r.supplier_cnpj, r.razao_social, r.nome_fantasia]); }
    eIns.run([r.business_key, '', r.nf, r.emissao, r.year, r.month, r.supplier_cnpj, r.razao_social, r.nome_fantasia, r.hotel_cnpj,
      r.faturamento_orig, r.hotel_code, r.tipo_compra, r.group_code, r.group_name || null, r.subgroup_code, r.subgroup_name || null, r.item, r.item_norm, unit,
      r.qty, r.unit_price, r.total, r.origem_obs, r.effect, r.cost, r.sheet_cost, products.get(pk), 1, 1]);
  }
  pIns.free(); sIns.free(); eIns.free();

  // orçamento
  const budget = parsed.budget;
  let budgetLines = 0;
  if (budget?.lines?.length) {
    raw.exec(`INSERT INTO budget_versions(id, year, import_id, is_current, notes) VALUES (1, ${Number(budget.year) || new Date().getFullYear()}, 1, 1, 'Planilha Google')`);
    const bIns = raw.prepare('INSERT OR REPLACE INTO budget_lines(version_id, hotel_code, month, amount) VALUES (1,?,?,?)');
    for (const l of budget.lines) if (all.hotels.some((h) => h.code === l.hotel_code)) { bIns.run([l.hotel_code, l.month, l.amount]); budgetLines++; }
    bIns.free();
  }
  raw.exec('COMMIT');

  onProgress?.('Calculando alertas…');
  await new Promise((r) => setTimeout(r, 0));
  regenerateAlerts(db);
  restoreAlertStatuses(db);

  const warn = {};
  for (const r of valid) for (const w of r.warnings) { const k = w.replace(/:.*$/, '').replace(/\(.*\)/, '').trim(); warn[k] = (warn[k] || 0) + 1; }
  const errs = rows.filter((r) => r.errors.length);
  const dates = valid.map((r) => r.emissao).sort();
  return {
    arquivo: payload.arquivo, lidoEm: new Date().toISOString(), atualizadoEm: payload.atualizadoEm,
    linhas: rows.length, validas: valid.length, erros: errs.length, budgetLines,
    periodo: { inicio: dates[0] || null, fim: dates[dates.length - 1] || null },
    avisos: warn,
    amostraErros: errs.slice(0, 200).map((r) => ({ linha: r.row, nf: r.nf, emissao: r.emissao, fornecedor: r.nome_fantasia, item: r.item, total: r.total, erros: r.errors })),
    conferencia: { registros: parsed.params.registros ?? null, total: parsed.params.totalGeral ?? null },
    revisao: parsed.revisao,
  };
}

// ---------- status dos alertas (guardado neste navegador) ----------
const ALERTS_KEY = 'nano-static-alerts';
function readStatuses() { try { return JSON.parse(localStorage.getItem(ALERTS_KEY) || '{}'); } catch { return {}; } }
export function saveAlertStatus(key, status, note) {
  const all = readStatuses();
  const cur = all[key] || { status: 'novo', events: [] };
  cur.events.unshift({ at: new Date().toISOString().replace('T', ' ').slice(0, 19), from_status: cur.status, to_status: status, note: note || null });
  cur.status = status;
  all[key] = cur;
  try { localStorage.setItem(ALERTS_KEY, JSON.stringify(all)); } catch { /* sem armazenamento */ }
}
export function alertEvents(key) { return readStatuses()[key]?.events || []; }
export function restoreAlertStatuses(db) {
  const all = readStatuses();
  const up = db.prepare('UPDATE alerts SET status = ? WHERE alert_key = ?');
  for (const [k, v] of Object.entries(all)) up.run(v.status, k);
}
