#!/usr/bin/env node
/** Gera um backup do banco em data/backups (mantém os 30 mais recentes). Use no cron do servidor. */
const { backup } = require('../server/backup');
backup(process.argv[2] || 'agendado').then((f) => console.log('Backup criado:', f)).catch((e) => { console.error(e.message); process.exit(1); });
