const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getDb, audit, DATA_DIR } = require('./db');

const COOKIE = 'nano_session';
const TTL_HOURS = Number(process.env.SESSION_HOURS || 10);

function secret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') throw new Error('Defina a variável JWT_SECRET em produção.');
  const f = path.join(DATA_DIR, '.jwt-secret');
  if (!fs.existsSync(f)) { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(f, crypto.randomBytes(48).toString('hex'), { mode: 0o600 }); }
  return fs.readFileSync(f, 'utf8').trim();
}

const ROLES = { leitor: 1, gestor: 2, admin: 3 };

function hashPassword(pw) { return bcrypt.hashSync(pw, 12); }

function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'A senha precisa ter letras e números.';
  return null;
}

// limite simples de tentativas de login por IP + usuário
const attempts = new Map();
function tooMany(key) {
  const a = attempts.get(key);
  if (!a) return false;
  if (Date.now() - a.first > 15 * 60 * 1000) { attempts.delete(key); return false; }
  return a.n >= 8;
}
function fail(key) {
  const a = attempts.get(key) || { n: 0, first: Date.now() };
  a.n++; attempts.set(key, a);
}

function login(req, res) {
  const { username, password } = req.body || {};
  const key = `${req.ip}|${String(username || '').toLowerCase()}`;
  if (tooMany(key)) return res.status(429).json({ error: 'Muitas tentativas. Aguarde 15 minutos.' });
  const user = getDb().prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(String(username || '').trim().toLowerCase());
  if (!user || !bcrypt.compareSync(String(password || ''), user.password_hash)) {
    fail(key);
    audit(user?.id, 'login.falhou', { username, ip: req.ip });
    return res.status(401).json({ error: 'Usuário ou senha inválidos.' });
  }
  attempts.delete(key);
  const token = jwt.sign({ sub: user.id, role: user.role }, secret(), { expiresIn: `${TTL_HOURS}h` });
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'strict', secure: process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production',
    maxAge: TTL_HOURS * 3600 * 1000, path: '/',
  });
  audit(user.id, 'login', { ip: req.ip });
  res.json({ user: publicUser(user) });
}

function logout(req, res) {
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
}

function publicUser(u) { return { id: u.id, username: u.username, name: u.name, role: u.role }; }

function requireAuth(req, res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) return res.status(401).json({ error: 'Não autenticado' });
  try {
    const p = jwt.verify(token, secret());
    const user = getDb().prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(p.sub);
    if (!user) return res.status(401).json({ error: 'Sessão inválida' });
    req.user = publicUser(user);
    next();
  } catch {
    res.status(401).json({ error: 'Sessão expirada' });
  }
}

const requireRole = (role) => (req, res, next) => {
  if (!req.user || ROLES[req.user.role] < ROLES[role]) return res.status(403).json({ error: 'Sem permissão para esta operação' });
  next();
};

/** Leitores não veem CNPJ completo. */
function maskCnpj(v, user) {
  if (!v || !user || ROLES[user.role] >= ROLES.gestor) return v;
  return `${String(v).slice(0, 2)}.***.***/****-${String(v).slice(-2)}`;
}

module.exports = { login, logout, requireAuth, requireRole, hashPassword, validatePassword, maskCnpj, publicUser, ROLES };
