const app = require('./app');
const { getDb } = require('./db');

const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || '0.0.0.0';

getDb();
app.listen(PORT, HOST, () => {
  const users = getDb().prepare('SELECT COUNT(*) n FROM users').get().n;
  console.log(`Nano Suprimentos rodando em http://localhost:${PORT}`);
  if (!users) console.log('Nenhum usuário cadastrado. Crie o administrador com: npm run create-admin');
});
