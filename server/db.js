const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'nano.db');

const DEFAULT_SETTINGS = {
  tolerancia_orcamento: '0.05',     // PARAMETROS / PAINEL ORÇAMENTO G5
  proximidade_orcamento: '0.95',    // % consumido a partir do qual fica amarelo mesmo abaixo do orçado
  alerta_aumento_preco: '0.15',     // aumento de preço unitário relevante
  alerta_diferenca_hoteis: '0.20',  // diferença de preço entre hotéis
  alerta_variacao_fornecedores: '0.25',
  alerta_crescimento_grupo: '0.30',
  alerta_crescimento_subgrupo: '0.50',
  alerta_concentracao_fornecedor: '0.60',
  prioridade_alta_valor: '5000',
  prioridade_media_valor: '1000',
  abc_limite_a: '0.80',             // metodologia da planilha (CAD_FORNECEDORES)
  abc_limite_b: '0.95',
};

let db;

function open(dbPath = DB_PATH) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const conn = new Database(dbPath);
  conn.pragma('journal_mode = WAL');
  conn.pragma('foreign_keys = ON');
  conn.pragma('busy_timeout = 5000');
  conn.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  const ins = conn.prepare('INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) ins.run(k, v);
  return conn;
}

function getDb() {
  if (!db) db = open();
  return db;
}

/** Usado pelos testes para trabalhar em um banco isolado. */
function setDb(conn) { db = conn; }

function getSettings(conn = getDb()) {
  const out = {};
  for (const r of conn.prepare('SELECT key, value FROM settings').all()) {
    const n = Number(r.value);
    out[r.key] = r.value !== '' && !Number.isNaN(n) ? n : r.value;
  }
  return out;
}

function audit(userId, action, details, conn = getDb()) {
  conn.prepare('INSERT INTO audit_log(user_id, action, details) VALUES (?,?,?)')
    .run(userId || null, action, details ? JSON.stringify(details) : null);
}

module.exports = { open, getDb, setDb, getSettings, audit, DATA_DIR, DB_PATH, DEFAULT_SETTINGS };
