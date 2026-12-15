const fs = require('fs');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const { getDb, getSettings, audit, DATA_DIR, DEFAULT_SETTINGS } = require('./db');
const auth = require('./auth');
const A = require('./services/analytics');
const B = require('./services/budget');
const I = require('./services/intelligence');
const imp = require('./services/importer');
const bk = require('./backup');
const { parseFilters } = require('./services/filters');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);
app.use(helmet({
  contentSecurityPolicy: { directives: { 'default-src': ["'self'"], 'img-src': ["'self'", 'data:'], 'style-src': ["'self'", "'unsafe-inline'"], 'script-src': ["'self'"] } },
}));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

const api = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const F = (req) => parseFilters(req.query);

api.get('/health', (req, res) => res.json({ ok: true }));
api.post('/auth/login', auth.login);
api.post('/auth/logout', auth.logout);

api.use(auth.requireAuth);
api.get('/auth/me', (req, res) => res.json({ user: req.user }));

// ---------- Consultas ----------
api.get('/meta', (req, res) => res.json(A.meta()));
api.get('/overview', (req, res) => res.json(A.overview(F(req))));
api.get('/hotels/compare', (req, res) => res.json(A.hotelComparison(F(req))));
api.get('/hotels/:code', (req, res) => {
  const d = A.hotelDetail(req.params.code, F(req));
  if (!d) return res.status(404).json({ error: 'Hotel não encontrado' });
  res.json(d);
});
api.get('/price-compare', (req, res) => res.json(A.priceComparison(F(req), { minDiff: req.query.min ? Number(req.query.min) : null, limit: 200 })));
api.get('/groups', (req, res) => res.json(A.groups(F(req))));
api.get('/groups/:code', (req, res) => res.json(A.groupDetail(req.params.code, F(req))));
api.get('/suppliers', (req, res) => {
  const d = A.suppliersAbc(F(req));
  for (const r of d.list) r.cnpjs = (r.cnpjs || '').split(',').map((c) => auth.maskCnpj(c, req.user)).join(', ');
  res.json(d);
});
api.get('/suppliers/detail', (req, res) => {
  const d = A.supplierDetail(String(req.query.name || ''), F(req));
  d.cnpjs = d.cnpjs.map((c) => ({ ...c, cnpj: auth.maskCnpj(c.cnpj, req.user) }));
  d.notes = d.notes.map((n) => ({ ...n, supplier_cnpj: auth.maskCnpj(n.supplier_cnpj, req.user) }));
  res.json(d);
});
api.get('/products', (req, res) => res.json(A.products(F(req), {
  search: req.query.q || '', sort: req.query.sort, page: Math.max(1, Number(req.query.page) || 1), pageSize: Math.min(200, Number(req.query.pageSize) || 50),
})));
api.get('/products/:id', (req, res) => {
  const d = A.productDetail(Number(req.params.id), F(req));
  if (!d) return res.status(404).json({ error: 'Produto não encontrado' });
  res.json(d);
});

const maskEntry = (e, u) => ({ ...e, supplier_cnpj: auth.maskCnpj(e.supplier_cnpj, u), hotel_cnpj: auth.maskCnpj(e.hotel_cnpj, u) });
const entryOpts = (q) => ({ q: q.q || '', nf: q.nf || '', sort: q.sort, dir: q.dir, page: Math.max(1, Number(q.page) || 1), pageSize: Math.min(200, Number(q.pageSize) || 50) });
api.get('/entries', (req, res) => {
  const d = A.entriesQuery(F(req), entryOpts(req.query));
  d.rows = d.rows.map((e) => maskEntry(e, req.user));
  res.json(d);
});
api.get('/entries/export', (req, res) => {
  const d = A.entriesQuery(F(req), { ...entryOpts(req.query), limit: 200000 });
  const cols = [['nf', 'NF'], ['emissao', 'EMISSAO'], ['supplier_cnpj', 'CNPJ EMISSOR'], ['razao_social', 'RAZÃO SOCIAL'], ['nome_fantasia', 'NOME FANTASIA'],
    ['hotel_code', 'COD HOTEL'], ['tipo_compra', 'TIPO COMPRA'], ['group_name', 'GRUPO'], ['subgroup_name', 'SUBGRUPO'], ['item', 'ITEM'], ['unit', 'MED'],
    ['qty', 'QNT'], ['unit_price', 'R$/UNT'], ['total', 'R$/TOTAL'], ['effect', 'EFEITO CUSTO'], ['cost', 'R$ CUSTO']];
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return String(v).replace('.', ',');
    const s = String(v).replace(/^([=+\-@])/, "'$1"); // evita fórmulas injetadas ao abrir no Excel
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [cols.map((c) => c[1]).join(';'), ...d.rows.map((e) => cols.map(([k]) => esc(k.endsWith('cnpj') ? auth.maskCnpj(e[k], req.user) : e[k])).join(';'))];
  audit(req.user.id, 'lancamentos.exportados', { linhas: d.rows.length, filtros: req.query });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="lancamentos-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send('﻿' + lines.join('\r\n'));
});
api.get('/entries/:id', (req, res) => {
  const db = getDb();
  const e = db.prepare('SELECT e.*, h.name hotel_name, i.filename import_file FROM entries e JOIN hotels h ON h.code = e.hotel_code LEFT JOIN imports i ON i.id = e.import_id WHERE e.id = ?').get(Number(req.params.id));
  if (!e) return res.status(404).json({ error: 'Lançamento não encontrado' });
  const history = db.prepare(`SELECT h.action, h.at, h.import_id, i.filename, u.name usuario FROM entry_history h LEFT JOIN imports i ON i.id = h.import_id
    LEFT JOIN users u ON u.id = h.user_id WHERE h.entry_id = ? ORDER BY h.id`).all(e.id);
  res.json({ entry: maskEntry(e, req.user), history });
});

// ---------- Orçamento, projeções e inteligência ----------
api.get('/budget', (req, res) => {
  const year = Number(req.query.year) || A.meta().defaultYear;
  res.json(B.budgetPanel(year, Number(req.query.ref) || null));
});
api.get('/budget/versions/diff', (req, res) => res.json(B.versionDiff(Number(req.query.a), Number(req.query.b))));
api.post('/budget/versions/:id/activate', auth.requireRole('admin'), (req, res) => {
  const v = B.activateVersion(Number(req.params.id), req.user.id);
  if (!v) return res.status(404).json({ error: 'Versão não encontrada' });
  I.regenerateAlerts();
  res.json({ ok: true });
});
api.get('/intelligence', (req, res) => {
  const db = getDb();
  const year = Number(req.query.year) || A.meta().defaultYear;
  const counts = db.prepare(`SELECT priority, status, COUNT(*) n, SUM(impact) impacto FROM alerts WHERE active = 1 GROUP BY priority, status`).all();
  res.json({ projecao: B.projection(db, year), tendencias: I.trends(db), counts });
});
api.get('/alerts', (req, res) => {
  const c = [], p = [];
  if (req.query.active !== 'all') c.push('a.active = 1');
  for (const k of ['priority', 'status', 'type', 'hotel_code']) if (req.query[k]) { c.push(`a.${k} = ?`); p.push(req.query[k]); }
  const rows = getDb().prepare(`SELECT a.*, h.name hotel_name FROM alerts a LEFT JOIN hotels h ON h.code = a.hotel_code ${c.length ? 'WHERE ' + c.join(' AND ') : ''}
    ORDER BY CASE a.priority WHEN 'alta' THEN 0 WHEN 'media' THEN 1 ELSE 2 END, CASE a.status WHEN 'novo' THEN 0 WHEN 'em_analise' THEN 1 ELSE 2 END, a.impact DESC`).all(...p);
  res.json(rows);
});
api.get('/alerts/:id/events', (req, res) => {
  res.json(getDb().prepare('SELECT e.*, u.name usuario FROM alert_events e LEFT JOIN users u ON u.id = e.user_id WHERE alert_id = ? ORDER BY e.id DESC').all(Number(req.params.id)));
});
api.post('/alerts/:id/status', auth.requireRole('gestor'), (req, res) => {
  const db = getDb();
  const { status, note } = req.body || {};
  if (!['novo', 'em_analise', 'resolvido'].includes(status)) return res.status(400).json({ error: 'Status inválido' });
  const a = db.prepare('SELECT * FROM alerts WHERE id = ?').get(Number(req.params.id));
  if (!a) return res.status(404).json({ error: 'Alerta não encontrado' });
  db.transaction(() => {
    db.prepare('UPDATE alerts SET status = ? WHERE id = ?').run(status, a.id);
    db.prepare('INSERT INTO alert_events(alert_id, user_id, from_status, to_status, note) VALUES (?,?,?,?,?)').run(a.id, req.user.id, a.status, status, String(note || '').slice(0, 2000) || null);
  })();
  res.json({ ok: true });
});
api.post('/alerts/recalculate', auth.requireRole('gestor'), (req, res) => res.json(I.regenerateAlerts()));

// ---------- Importação ----------
const upload = multer({
  dest: path.join(DATA_DIR, 'tmp'),
  limits: { fileSize: 80 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, /\.(xlsx|xlsm)$/i.test(file.originalname)),
});
api.post('/imports/preview', auth.requireRole('gestor'), upload.single('file'), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Envie um arquivo .xlsx ou .xlsm' });
  const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
  try {
    const out = await imp.createPreview({ filePath: req.file.path, originalName: name, userId: req.user.id });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: `Não foi possível ler a planilha: ${e.message}` });
  } finally {
    fs.rmSync(req.file.path, { force: true });
  }
}));
api.post('/imports/:id/commit', auth.requireRole('gestor'), wrap(async (req, res) => {
  const backupFile = await bk.backup(`antes-importacao-${req.params.id}`);
  const result = imp.commitImport(Number(req.params.id), { userId: req.user.id, ...pick(req.body, ['applyUpdates', 'includeReview', 'updateBudget', 'justification']) });
  const alerts = I.regenerateAlerts();
  res.json({ ...result, alertas: alerts, backup: backupFile });
}));
api.post('/imports/:id/discard', auth.requireRole('gestor'), (req, res) => { imp.discardPreview(Number(req.params.id), req.user.id); res.json({ ok: true }); });
api.get('/imports', (req, res) => {
  res.json(getDb().prepare(`SELECT i.id, i.filename, i.created_at, i.committed_at, i.reverted_at, i.status, i.period_start, i.period_end, i.rows_in_file,
    i.inserted, i.updated, i.ignored, i.errors, i.budget_changed, i.justification, u.name usuario FROM imports i LEFT JOIN users u ON u.id = i.user_id ORDER BY i.id DESC`).all());
});
api.get('/imports/:id', (req, res) => {
  const db = getDb();
  const i = db.prepare('SELECT i.*, u.name usuario FROM imports i LEFT JOIN users u ON u.id = i.user_id WHERE i.id = ?').get(Number(req.params.id));
  if (!i) return res.status(404).json({ error: 'Importação não encontrada' });
  const summary = JSON.parse(i.summary_json || '{}');
  delete i.summary_json; delete i.stored_file;
  const actions = db.prepare('SELECT action, COUNT(*) n FROM entry_history WHERE import_id = ? GROUP BY action').all(i.id);
  res.json({ import: i, summary, actions, revert: i.status === 'importada' ? imp.revertCheck(db, i.id) : null });
});
api.post('/imports/:id/revert', auth.requireRole('admin'), wrap(async (req, res) => {
  const backupFile = await bk.backup(`antes-reversao-${req.params.id}`);
  const r = imp.revertImport(Number(req.params.id), req.user.id);
  I.regenerateAlerts();
  res.json({ ...r, backup: backupFile });
}));

// ---------- Configurações, cadastros, usuários, backups ----------
api.get('/settings', (req, res) => res.json({ settings: getSettings(), defaults: DEFAULT_SETTINGS }));
api.put('/settings', auth.requireRole('admin'), (req, res) => {
  const db = getDb();
  const up = db.prepare('UPDATE settings SET value = ? WHERE key = ?');
  for (const [k, v] of Object.entries(req.body || {})) {
    if (!(k in DEFAULT_SETTINGS)) continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return res.status(400).json({ error: `Valor inválido para ${k}` });
    up.run(String(n), k);
  }
  audit(req.user.id, 'configuracoes.alteradas', req.body);
  I.regenerateAlerts();
  res.json({ settings: getSettings() });
});
api.get('/cadastros', (req, res) => {
  const db = getDb();
  res.json({
    hotels: db.prepare('SELECT h.*, (SELECT COUNT(*) FROM entries e WHERE e.hotel_code = h.code) usos FROM hotels h ORDER BY code').all(),
    aliases: db.prepare('SELECT * FROM hotel_aliases ORDER BY hotel_code').all().map((a) => ({ ...a, cnpj: auth.maskCnpj(a.cnpj, req.user) })),
    groups: db.prepare('SELECT g.*, (SELECT COUNT(*) FROM entries e WHERE e.group_code = g.code) usos FROM cost_groups g ORDER BY code').all(),
    subgroups: db.prepare('SELECT s.*, (SELECT COUNT(*) FROM entries e WHERE e.subgroup_code = s.code) usos FROM cost_subgroups s ORDER BY code').all(),
    types: db.prepare('SELECT t.*, (SELECT COUNT(*) FROM entries e WHERE e.tipo_compra = t.name) usos FROM purchase_types t ORDER BY name').all(),
    units: db.prepare('SELECT * FROM units ORDER BY sigla').all(),
  });
});
api.get('/users', auth.requireRole('admin'), (req, res) => res.json(getDb().prepare('SELECT id, username, name, role, active, created_at FROM users ORDER BY name').all()));
api.post('/users', auth.requireRole('admin'), (req, res) => {
  const { username, name, password, role } = req.body || {};
  if (!username || !name || !auth.ROLES[role]) return res.status(400).json({ error: 'Preencha usuário, nome e perfil.' });
  const err = auth.validatePassword(password);
  if (err) return res.status(400).json({ error: err });
  try {
    getDb().prepare('INSERT INTO users(username, name, password_hash, role) VALUES (?,?,?,?)').run(String(username).trim().toLowerCase(), name, auth.hashPassword(password), role);
  } catch { return res.status(409).json({ error: 'Usuário já existe.' }); }
  audit(req.user.id, 'usuario.criado', { username, role });
  res.json({ ok: true });
});
api.put('/users/:id', auth.requireRole('admin'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const { name, role, active, password } = req.body || {};
  if (id === req.user.id && (active === false || (role && role !== 'admin'))) return res.status(400).json({ error: 'Você não pode remover o próprio acesso de administrador.' });
  if (password) { const err = auth.validatePassword(password); if (err) return res.status(400).json({ error: err }); db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(auth.hashPassword(password), id); }
  if (name) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, id);
  if (role && auth.ROLES[role]) db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
  if (typeof active === 'boolean') db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
  audit(req.user.id, 'usuario.alterado', { id, name, role, active, senha: !!password });
  res.json({ ok: true });
});
api.post('/me/password', (req, res) => {
  const { password } = req.body || {};
  const err = auth.validatePassword(password);
  if (err) return res.status(400).json({ error: err });
  getDb().prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(auth.hashPassword(password), req.user.id);
  audit(req.user.id, 'senha.alterada');
  res.json({ ok: true });
});
api.get('/audit', auth.requireRole('admin'), (req, res) => {
  res.json(getDb().prepare('SELECT a.*, u.name usuario FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 300').all());
});
api.get('/backups', auth.requireRole('admin'), (req, res) => res.json(bk.list()));
api.post('/backups', auth.requireRole('admin'), wrap(async (req, res) => { const f = await bk.backup('manual'); audit(req.user.id, 'backup.criado', { f }); res.json({ file: f }); }));
api.get('/backups/:name', auth.requireRole('admin'), (req, res) => {
  const name = path.basename(req.params.name);
  const file = path.join(bk.BACKUP_DIR, name);
  if (!name.endsWith('.db') || !fs.existsSync(file)) return res.status(404).json({ error: 'Backup não encontrado' });
  audit(req.user.id, 'backup.baixado', { name });
  res.download(file);
});

function pick(o = {}, keys) { const r = {}; for (const k of keys) if (o[k] !== undefined) r[k] = o[k]; return r; }

app.use('/api', api);
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada' }));

// frontend compilado
const dist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// erros
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err instanceof multer.MulterError) return res.status(400).json({ error: `Upload inválido: ${err.message}` });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Erro interno. Nada foi gravado parcialmente.' : err.message });
});

module.exports = app;
