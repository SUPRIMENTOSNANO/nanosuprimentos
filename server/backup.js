const fs = require('fs');
const path = require('path');
const { getDb, DATA_DIR } = require('./db');

const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const KEEP = Number(process.env.BACKUP_KEEP || 30);

/** Cópia consistente do banco (API de backup online do SQLite). */
async function backup(label = 'manual') {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const file = path.join(BACKUP_DIR, `nano-${stamp}-${label.replace(/[^a-z0-9-]/gi, '')}.db`);
  await getDb().backup(file);
  const files = list();
  for (const f of files.slice(KEEP)) fs.rmSync(path.join(BACKUP_DIR, f.name), { force: true });
  return path.basename(file);
}

function list() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.db'))
    .map((name) => { const st = fs.statSync(path.join(BACKUP_DIR, name)); return { name, size: st.size, at: st.mtime.toISOString() }; })
    .sort((a, b) => b.at.localeCompare(a.at));
}

module.exports = { backup, list, BACKUP_DIR };
