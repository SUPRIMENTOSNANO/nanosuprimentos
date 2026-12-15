-- Esquema do banco (SQLite). Executado de forma idempotente na inicialização.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin','gestor','leitor')),
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- ---------- Cadastros ----------
CREATE TABLE IF NOT EXISTS hotels (
  code   TEXT PRIMARY KEY,          -- H02, H03...
  name   TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  notes  TEXT
);

-- "Como o hotel aparece nas notas": CNPJ tem prioridade sobre o nome
CREATE TABLE IF NOT EXISTS hotel_aliases (
  id         INTEGER PRIMARY KEY,
  name_on_invoice TEXT,
  cnpj       TEXT,
  hotel_code TEXT NOT NULL REFERENCES hotels(code),
  notes      TEXT,
  UNIQUE (name_on_invoice, cnpj)
);

CREATE TABLE IF NOT EXISTS cost_groups (
  code   TEXT PRIMARY KEY,          -- NG01..NG14
  name   TEXT NOT NULL UNIQUE,      -- "01 - ALIMENTOS - PROTEÍNAS"
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS cost_subgroups (
  code       TEXT PRIMARY KEY,      -- NG01-S01
  group_code TEXT NOT NULL REFERENCES cost_groups(code),
  name       TEXT NOT NULL,
  active     INTEGER NOT NULL DEFAULT 1,
  UNIQUE (group_code, name)
);

CREATE TABLE IF NOT EXISTS purchase_types (
  name        TEXT PRIMARY KEY,     -- PADRAO, EXTRA, BRINDE/DOACAO...
  effect      TEXT NOT NULL CHECK (effect IN ('ENTRA','ABATE','NÃO ENTRA')),
  description TEXT,
  active      INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS units (
  sigla       TEXT PRIMARY KEY,
  description TEXT,
  variations  TEXT,
  active      INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS suppliers (
  cnpj          TEXT PRIMARY KEY,
  razao_social  TEXT,
  nome_fantasia TEXT,
  first_import_id INTEGER,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
  id          INTEGER PRIMARY KEY,
  item_norm   TEXT NOT NULL,
  unit        TEXT NOT NULL DEFAULT '',
  item        TEXT NOT NULL,           -- descrição como veio na 1ª nota
  group_code  TEXT,
  subgroup_code TEXT,
  first_import_id INTEGER,
  UNIQUE (item_norm, unit)
);

-- ---------- Importações ----------
CREATE TABLE IF NOT EXISTS imports (
  id            INTEGER PRIMARY KEY,
  filename      TEXT NOT NULL,
  stored_file   TEXT,
  sha256        TEXT,
  user_id       INTEGER REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  committed_at  TEXT,
  reverted_at   TEXT,
  status        TEXT NOT NULL CHECK (status IN ('previa','importada','revertida','falhou','descartada')),
  period_start  TEXT,
  period_end    TEXT,
  rows_in_file  INTEGER DEFAULT 0,
  inserted      INTEGER DEFAULT 0,
  updated       INTEGER DEFAULT 0,
  ignored       INTEGER DEFAULT 0,
  errors        INTEGER DEFAULT 0,
  budget_changed INTEGER DEFAULT 0,
  summary_json  TEXT,                  -- prévia / resultado
  justification TEXT,
  error_message TEXT
);

-- ---------- Lançamentos (aba BASE) ----------
CREATE TABLE IF NOT EXISTS entries (
  id            INTEGER PRIMARY KEY,
  business_key  TEXT NOT NULL UNIQUE,  -- hotel+fornecedor+NF+emissão+item+ocorrência
  content_hash  TEXT NOT NULL,         -- hash dos campos de conteúdo (detecta alteração)
  nf            TEXT NOT NULL,
  emissao       TEXT NOT NULL,         -- YYYY-MM-DD
  year          INTEGER NOT NULL,
  month         INTEGER NOT NULL,
  supplier_cnpj TEXT,
  razao_social  TEXT,
  nome_fantasia TEXT,
  hotel_cnpj    TEXT,
  faturamento_orig TEXT,
  hotel_code    TEXT NOT NULL REFERENCES hotels(code),
  tipo_compra   TEXT,
  group_code    TEXT,
  group_name    TEXT,
  subgroup_code TEXT,
  subgroup_name TEXT,
  item          TEXT,
  item_norm     TEXT,
  unit          TEXT,
  qty           REAL,
  unit_price    REAL,
  total         REAL,                  -- R$/TOTAL como veio (pode ser NULL)
  origem_obs    TEXT,
  effect        TEXT NOT NULL,         -- ENTRA / ABATE / NÃO ENTRA
  cost          REAL NOT NULL,         -- R$ CUSTO (regra financeira)
  sheet_cost    REAL,                  -- R$ CUSTO lido da planilha (auditoria)
  product_id    INTEGER REFERENCES products(id),
  import_id     INTEGER NOT NULL REFERENCES imports(id),
  last_import_id INTEGER REFERENCES imports(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT
);
CREATE INDEX IF NOT EXISTS ix_entries_period  ON entries(year, month);
CREATE INDEX IF NOT EXISTS ix_entries_hotel   ON entries(hotel_code, year, month);
CREATE INDEX IF NOT EXISTS ix_entries_group   ON entries(group_code, subgroup_code);
CREATE INDEX IF NOT EXISTS ix_entries_supp    ON entries(nome_fantasia);
CREATE INDEX IF NOT EXISTS ix_entries_suppc   ON entries(supplier_cnpj, nf);
CREATE INDEX IF NOT EXISTS ix_entries_item    ON entries(item_norm, unit);
CREATE INDEX IF NOT EXISTS ix_entries_import  ON entries(import_id);
CREATE INDEX IF NOT EXISTS ix_entries_emissao ON entries(emissao);

-- Histórico de alterações de lançamentos (rastreabilidade e reversão)
CREATE TABLE IF NOT EXISTS entry_history (
  id         INTEGER PRIMARY KEY,
  entry_id   INTEGER,
  business_key TEXT NOT NULL,
  import_id  INTEGER NOT NULL REFERENCES imports(id),
  action     TEXT NOT NULL CHECK (action IN ('insert','update','revert_insert','revert_update')),
  before_json TEXT,
  after_json  TEXT,
  user_id    INTEGER,
  at         TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_hist_import ON entry_history(import_id);
CREATE INDEX IF NOT EXISTS ix_hist_entry  ON entry_history(entry_id);

-- ---------- Orçamento (versionado) ----------
CREATE TABLE IF NOT EXISTS budget_versions (
  id         INTEGER PRIMARY KEY,
  year       INTEGER NOT NULL,
  import_id  INTEGER REFERENCES imports(id),
  user_id    INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  is_current INTEGER NOT NULL DEFAULT 0,
  notes      TEXT
);
CREATE TABLE IF NOT EXISTS budget_lines (
  version_id INTEGER NOT NULL REFERENCES budget_versions(id) ON DELETE CASCADE,
  hotel_code TEXT NOT NULL REFERENCES hotels(code),
  month      INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  amount     REAL NOT NULL,
  PRIMARY KEY (version_id, hotel_code, month)
);

-- ---------- Alertas ----------
CREATE TABLE IF NOT EXISTS alerts (
  id           INTEGER PRIMARY KEY,
  alert_key    TEXT NOT NULL UNIQUE,
  type         TEXT NOT NULL,
  priority     TEXT NOT NULL CHECK (priority IN ('alta','media','baixa')),
  status       TEXT NOT NULL DEFAULT 'novo' CHECK (status IN ('novo','em_analise','resolvido')),
  hotel_code   TEXT,
  ref_type     TEXT,                 -- produto / grupo / subgrupo / fornecedor / hotel / orçamento
  ref_label    TEXT,
  title        TEXT NOT NULL,
  finding      TEXT NOT NULL,        -- o que foi identificado
  variation    TEXT,                 -- variação identificada
  period       TEXT,                 -- período comparado
  action       TEXT,                 -- ação gerencial a avaliar
  impact       REAL,                 -- valor de referência (R$) usado na priorização
  metrics_json TEXT,
  active       INTEGER NOT NULL DEFAULT 1,  -- 0 = condição não detectada na última análise
  first_detected_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_detected_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS alert_events (
  id          INTEGER PRIMARY KEY,
  alert_id    INTEGER NOT NULL REFERENCES alerts(id) ON DELETE CASCADE,
  user_id     INTEGER,
  at          TEXT NOT NULL DEFAULT (datetime('now')),
  from_status TEXT,
  to_status   TEXT,
  note        TEXT
);

-- ---------- Auditoria ----------
CREATE TABLE IF NOT EXISTS audit_log (
  id      INTEGER PRIMARY KEY,
  user_id INTEGER,
  at      TEXT NOT NULL DEFAULT (datetime('now')),
  action  TEXT NOT NULL,
  details TEXT
);
