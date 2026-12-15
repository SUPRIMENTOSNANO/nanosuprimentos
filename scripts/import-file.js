#!/usr/bin/env node
/**
 * Importação pela linha de comando (útil para a carga inicial ou automações).
 *   npm run import -- "caminho/Relatorio.xlsm"            -> só mostra a prévia
 *   npm run import -- "caminho/Relatorio.xlsm" --confirmar -> importa
 * Opções: --atualizar "justificativa"  aplica registros alterados
 *         --incluir-revisao             importa também os registros marcados para revisão
 *         --sem-orcamento               não atualiza o orçamento
 */
const path = require('path');
const { createPreview, commitImport } = require('../server/services/importer');
const { regenerateAlerts } = require('../server/services/intelligence');

(async () => {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  if (!file) { console.error('Informe o arquivo .xlsx/.xlsm'); process.exit(1); }
  const t = Date.now();
  const { importId, summary } = await createPreview({ filePath: path.resolve(file), originalName: path.basename(file), userId: null });
  console.log(`Prévia #${importId} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  console.log(JSON.stringify({ periodo: summary.periodo, totais: summary.totais, avisos: summary.avisosPorTipo, erros: summary.errosPorTipo,
    estrutura: summary.estrutura.erros, orcamento: summary.orcamento && { ano: summary.orcamento.ano, total: summary.orcamento.total, alteracoes: summary.orcamento.alteracoes } }, null, 2));
  if (!args.includes('--confirmar')) { console.log('\nPrévia gerada. Use --confirmar para importar.'); return; }
  const i = args.indexOf('--atualizar');
  const result = commitImport(importId, {
    userId: null,
    applyUpdates: i >= 0,
    justification: i >= 0 ? args[i + 1] : '',
    includeReview: args.includes('--incluir-revisao'),
    updateBudget: !args.includes('--sem-orcamento'),
  });
  console.log('Resultado:', JSON.stringify(result, null, 2));
  const a = regenerateAlerts();
  console.log(`Alertas: ${a.active} ativos (${a.created} novos)`);
})().catch((e) => { console.error('Falha:', e.message); process.exit(1); });
