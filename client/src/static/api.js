/**
 * "Servidor" da versão estática: atende as mesmas rotas /api usadas pela interface,
 * chamando os mesmos serviços do servidor sobre o SQLite em memória.
 */
import * as A from '../../../server/services/analytics';
import * as B from '../../../server/services/budget';
import * as I from '../../../server/services/intelligence';
import { parseFilters } from '../../../server/services/filters';
import { getDb, getSettings, saveSettings, DEFAULT_SETTINGS } from './db-shim';
import { fetchSheet, loadIntoDb, saveAlertStatus, alertEvents } from './loader';

export const STATIC_USER = { id: 0, username: 'equipe', name: 'Equipe Suprimentos', role: 'gestor', static: true };
const CONN_KEY = 'nano-static-conn';
let state = { loaded: false, info: null };

export function savedConnection() {
  try { return JSON.parse(localStorage.getItem(CONN_KEY) || 'null'); } catch { return null; }
}
export function defaultUrl() { return import.meta.env.VITE_SHEETS_URL || savedConnection()?.url || ''; }

export async function connect({ url, key, remember }, onProgress) {
  const payload = await fetchSheet(url, key, onProgress);
  state.info = await loadIntoDb(payload, onProgress);
  state.loaded = true;
  state.conn = { url, key };
  try {
    if (remember) localStorage.setItem(CONN_KEY, JSON.stringify({ url, key }));
    else localStorage.setItem(CONN_KEY, JSON.stringify({ url }));
  } catch { /* sem armazenamento */ }
  return state.info;
}
export async function reload(onProgress) { return connect({ ...state.conn, remember: !!savedConnection()?.key }, onProgress); }
export function disconnect() {
  state = { loaded: false, info: null };
  try { const c = savedConnection(); if (c) localStorage.setItem(CONN_KEY, JSON.stringify({ url: c.url })); } catch { /* */ }
}

const qp = (path) => Object.fromEntries(new URL(path, 'http://x').searchParams);
const err = (status, message) => Object.assign(new Error(message), { status });

function csv(rows) {
  const cols = [['nf', 'NF'], ['emissao', 'EMISSAO'], ['supplier_cnpj', 'CNPJ EMISSOR'], ['razao_social', 'RAZÃO SOCIAL'], ['nome_fantasia', 'NOME FANTASIA'],
    ['hotel_code', 'COD HOTEL'], ['tipo_compra', 'TIPO COMPRA'], ['group_name', 'GRUPO'], ['subgroup_name', 'SUBGRUPO'], ['item', 'ITEM'], ['unit', 'MED'],
    ['qty', 'QNT'], ['unit_price', 'R$/UNT'], ['total', 'R$/TOTAL'], ['effect', 'EFEITO CUSTO'], ['cost', 'R$ CUSTO']];
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return String(v).replace('.', ',');
    const s = String(v).replace(/^([=+\-@])/, "'$1");
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [cols.map((c) => c[1]).join(';'), ...rows.map((e) => cols.map(([k]) => esc(e[k])).join(';'))].join('\r\n');
}

const entryOpts = (q) => ({ q: q.q || '', nf: q.nf || '', sort: q.sort, dir: q.dir, page: Math.max(1, Number(q.page) || 1), pageSize: Math.min(200, Number(q.pageSize) || 50) });

export async function handle(path, opts = {}) {
  const method = (opts.method || 'GET').toUpperCase();
  const route = path.split('?')[0];
  const q = qp(path);
  const F = parseFilters(q);
  const body = opts.body || {};

  if (route === '/auth/me') { if (!state.loaded) throw err(401, 'Não conectado'); return { user: STATIC_USER }; }
  if (route === '/auth/logout') { disconnect(); return { ok: true }; }
  if (!state.loaded) throw err(401, 'Não conectado');
  const db = getDb();
  const m = (re) => route.match(re);

  if (route === '/meta') return { ...A.meta(), static: true, fonte: state.info };
  if (route === '/overview') return A.overview(F);
  if (route === '/hotels/compare') return A.hotelComparison(F);
  if (m(/^\/hotels\/([^/]+)$/)) return A.hotelDetail(decodeURIComponent(m(/^\/hotels\/([^/]+)$/)[1]), F);
  if (route === '/price-compare') return A.priceComparison(F, { minDiff: q.min ? Number(q.min) : null, limit: 200 });
  if (route === '/groups') return A.groups(F);
  if (m(/^\/groups\/([^/]+)$/)) return A.groupDetail(decodeURIComponent(m(/^\/groups\/([^/]+)$/)[1]), F);
  if (route === '/suppliers') return A.suppliersAbc(F);
  if (route === '/suppliers/detail') return A.supplierDetail(String(q.name || ''), F);
  if (route === '/products') return A.products(F, { search: q.q || '', sort: q.sort, page: Math.max(1, Number(q.page) || 1), pageSize: Math.min(200, Number(q.pageSize) || 50) });
  if (m(/^\/products\/(\d+)$/)) {
    const d = A.productDetail(Number(m(/^\/products\/(\d+)$/)[1]), F);
    if (!d) throw err(404, 'Produto não encontrado');
    return d;
  }
  if (route === '/entries') return A.entriesQuery(F, entryOpts(q));
  if (route === '/entries/export') {
    const d = A.entriesQuery(F, { ...entryOpts(q), limit: 200000 });
    return { __download: new Blob([csv(d.rows)], { type: 'text/csv;charset=utf-8' }), filename: `lancamentos-${new Date().toISOString().slice(0, 10)}.csv` };
  }
  if (m(/^\/entries\/(\d+)$/)) {
    const e = db.prepare('SELECT e.*, h.name hotel_name, i.filename import_file FROM entries e JOIN hotels h ON h.code = e.hotel_code LEFT JOIN imports i ON i.id = e.import_id WHERE e.id = ?').get(Number(m(/^\/entries\/(\d+)$/)[1]));
    if (!e) throw err(404, 'Lançamento não encontrado');
    return { entry: e, history: [] };
  }
  if (route === '/budget') return B.budgetPanel(Number(q.year) || A.meta().defaultYear, Number(q.ref) || null);
  if (route === '/budget/versions/diff') return [];
  if (route === '/intelligence') {
    const year = Number(q.year) || A.meta().defaultYear;
    const counts = db.prepare('SELECT priority, status, COUNT(*) n, SUM(impact) impacto FROM alerts WHERE active = 1 GROUP BY priority, status').all();
    return { projecao: B.projection(db, year), tendencias: I.trends(db), counts };
  }
  if (route === '/alerts/recalculate') { const r = I.regenerateAlerts(db); const { restoreAlertStatuses } = await import('./loader'); restoreAlertStatuses(db); return r; }
  if (route === '/alerts') {
    const c = ['a.active = 1'], p = [];
    for (const k of ['priority', 'status', 'type', 'hotel_code']) if (q[k]) { c.push(`a.${k} = ?`); p.push(q[k]); }
    return db.prepare(`SELECT a.*, h.name hotel_name FROM alerts a LEFT JOIN hotels h ON h.code = a.hotel_code WHERE ${c.join(' AND ')}
      ORDER BY CASE a.priority WHEN 'alta' THEN 0 WHEN 'media' THEN 1 ELSE 2 END, CASE a.status WHEN 'novo' THEN 0 WHEN 'em_analise' THEN 1 ELSE 2 END, a.impact DESC`).all(...p);
  }
  if (m(/^\/alerts\/(\d+)\/events$/)) {
    const a = db.prepare('SELECT alert_key FROM alerts WHERE id = ?').get(Number(m(/^\/alerts\/(\d+)\/events$/)[1]));
    return a ? alertEvents(a.alert_key).map((e, i) => ({ id: i, usuario: 'Este navegador', ...e })) : [];
  }
  if (m(/^\/alerts\/(\d+)\/status$/) && method === 'POST') {
    const id = Number(m(/^\/alerts\/(\d+)\/status$/)[1]);
    const a = db.prepare('SELECT alert_key FROM alerts WHERE id = ?').get(id);
    if (!a || !['novo', 'em_analise', 'resolvido'].includes(body.status)) throw err(400, 'Status inválido');
    saveAlertStatus(a.alert_key, body.status, body.note);
    db.prepare('UPDATE alerts SET status = ? WHERE id = ?').run(body.status, id);
    return { ok: true };
  }
  if (route === '/settings' && method === 'GET') return { settings: getSettings(), defaults: DEFAULT_SETTINGS };
  if (route === '/settings' && method === 'PUT') {
    saveSettings(body);
    I.regenerateAlerts(db);
    const { restoreAlertStatuses } = await import('./loader');
    restoreAlertStatuses(db);
    return { settings: getSettings() };
  }
  if (route === '/cadastros') {
    return {
      hotels: db.prepare('SELECT h.*, (SELECT COUNT(*) FROM entries e WHERE e.hotel_code = h.code) usos FROM hotels h ORDER BY code').all(),
      aliases: db.prepare('SELECT * FROM hotel_aliases ORDER BY hotel_code').all(),
      groups: db.prepare('SELECT g.*, (SELECT COUNT(*) FROM entries e WHERE e.group_code = g.code) usos FROM cost_groups g ORDER BY code').all(),
      subgroups: db.prepare('SELECT s.*, (SELECT COUNT(*) FROM entries e WHERE e.subgroup_code = s.code) usos FROM cost_subgroups s ORDER BY code').all(),
      types: db.prepare('SELECT t.*, (SELECT COUNT(*) FROM entries e WHERE e.tipo_compra = t.name) usos FROM purchase_types t ORDER BY name').all(),
      units: db.prepare('SELECT * FROM units ORDER BY sigla').all(),
    };
  }
  if (route === '/fonte') return state.info;
  throw err(404, 'Função indisponível na versão GitHub + Google Sheets');
}
