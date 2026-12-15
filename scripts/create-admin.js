#!/usr/bin/env node
/**
 * Cria (ou redefine a senha de) um usuário administrador.
 *   npm run create-admin -- usuario "Nome Completo"
 * A senha é pedida no terminal (ou pela variável ADMIN_PASSWORD) e guardada com bcrypt.
 */
const readline = require('readline');
const { getDb } = require('../server/db');
const { hashPassword, validatePassword } = require('../server/auth');

async function ask(q, hidden) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  if (hidden) rl._writeToOutput = (s) => { if (s.includes(q)) process.stdout.write(s); };
  return new Promise((r) => rl.question(q, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); r(a); }));
}

(async () => {
  const username = (process.argv[2] || await ask('Usuário: ')).trim().toLowerCase();
  const name = process.argv[3] || await ask('Nome: ') || username;
  const password = process.env.ADMIN_PASSWORD || await ask('Senha (mín. 8, letras e números): ', true);
  const err = validatePassword(password);
  if (err) { console.error(err); process.exit(1); }
  const db = getDb();
  const ex = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (ex) db.prepare("UPDATE users SET password_hash = ?, role = 'admin', active = 1 WHERE id = ?").run(hashPassword(password), ex.id);
  else db.prepare("INSERT INTO users(username, name, password_hash, role) VALUES (?,?,?, 'admin')").run(username, name, hashPassword(password));
  console.log(`Administrador "${username}" ${ex ? 'atualizado' : 'criado'}.`);
})();
