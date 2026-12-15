const app = require('./app');
const { getDb, audit } = require('./db');
const { hashPassword, validatePassword } = require('./auth');

const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || '0.0.0.0';

const db = getDb();

// Primeiro acesso em hospedagem sem terminal (ex.: Render): se ainda não há usuários e
// ADMIN_PASSWORD estiver definida, cria o administrador. Depois disso a variável é ignorada.
if (!db.prepare('SELECT COUNT(*) n FROM users').get().n && process.env.ADMIN_PASSWORD) {
  const username = String(process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
  const err = validatePassword(process.env.ADMIN_PASSWORD);
  if (err) console.error(`ADMIN_PASSWORD inválida: ${err}`);
  else {
    db.prepare("INSERT INTO users(username, name, password_hash, role) VALUES (?,?,?, 'admin')")
      .run(username, process.env.ADMIN_NAME || 'Administrador', hashPassword(process.env.ADMIN_PASSWORD));
    audit(null, 'usuario.criado', { username, origem: 'ADMIN_PASSWORD' });
    console.log(`Administrador "${username}" criado a partir de ADMIN_PASSWORD.`);
  }
}

app.listen(PORT, HOST, () => {
  const users = db.prepare('SELECT COUNT(*) n FROM users').get().n;
  console.log(`Nano Suprimentos rodando em http://localhost:${PORT}`);
  if (!users) console.log('Nenhum usuário cadastrado. Crie o administrador com: npm run create-admin');
});
