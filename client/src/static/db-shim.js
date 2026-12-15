/**
 * Substitui server/db.js na versão estática (GitHub Pages).
 * O banco é um SQLite em memória (sql.js/WebAssembly) com o MESMO esquema do servidor,
 * e expõe a mesma API do better-sqlite3 usada pelos serviços (prepare().all/get/run, transaction).
 * Assim, as regras financeiras e consultas validadas no servidor rodam sem alteração no navegador.
 */
import { DEFAULT_SETTINGS } from '../../../server/settings-defaults';

let db = null;

function bindParams(params) {
  if (params.length === 1 && params[0] && typeof params[0] === 'object' && !Array.isArray(params[0])) {
    const o = {};
    for (const [k, v] of Object.entries(params[0])) o[`@${k}`] = v === undefined ? null : v;
    return o;
  }
  return params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
}

class Adapter {
  constructor(raw) { this.raw = raw; this.cache = new Map(); }
  prepare(sql) {
    const raw = this.raw;
    const cache = this.cache;
    const stmt = () => {
      let s = cache.get(sql);
      if (!s) { s = raw.prepare(sql); cache.set(sql, s); }
      return s;
    };
    return {
      all: (...p) => {
        const s = stmt();
        s.bind(bindParams(p));
        const out = [];
        while (s.step()) out.push(s.getAsObject());
        s.reset();
        return out;
      },
      get: (...p) => {
        const s = stmt();
        s.bind(bindParams(p));
        const r = s.step() ? s.getAsObject() : undefined;
        s.reset();
        return r;
      },
      run: (...p) => {
        const s = stmt();
        s.bind(bindParams(p));
        s.step();
        s.reset();
        const id = raw.exec('SELECT last_insert_rowid()')[0]?.values[0][0];
        return { lastInsertRowid: id, changes: raw.getRowsModified() };
      },
    };
  }
  exec(sql) { this.raw.exec(sql); }
  pragma() {}
  transaction(fn) {
    return (...a) => {
      this.raw.exec('BEGIN');
      try { const r = fn(...a); this.raw.exec('COMMIT'); return r; } catch (e) { this.raw.exec('ROLLBACK'); throw e; }
    };
  }
}

export function setRaw(raw) { db = new Adapter(raw); return db; }
export function getDb() {
  if (!db) throw new Error('Dados ainda não carregados');
  return db;
}
export function setDb(d) { db = d; }

const SETTINGS_KEY = 'nano-static-settings';
export function getSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch { /* sem armazenamento */ }
  const out = {};
  for (const [k, v] of Object.entries({ ...DEFAULT_SETTINGS, ...saved })) out[k] = Number(v);
  return out;
}
export function saveSettings(values) {
  const clean = {};
  for (const [k, v] of Object.entries(values)) if (k in DEFAULT_SETTINGS && Number.isFinite(Number(v))) clean[k] = String(Number(v));
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(clean)); } catch { /* sem armazenamento */ }
}
export function audit() {}
export const DATA_DIR = '';
export { DEFAULT_SETTINGS };
