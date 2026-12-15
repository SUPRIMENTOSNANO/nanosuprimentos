/**
 * Fluxo completo de importação com planilhas sintéticas (nenhum dado real é usado):
 * carga inicial -> reimportação idêntica -> planilha com mês novo + linha alterada + NF suspeita
 * -> reversão.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nano-test-'));
process.env.DATA_DIR = tmp;
const ExcelJS = require('exceljs');
const { createPreview, commitImport, revertImport } = require('../server/services/importer');
const { getDb } = require('../server/db');
const A = require('../server/services/analytics');

const HEAD = ['NF', 'EMISSAO', 'MÊS', 'MÊS NOME', 'CNPJ EMISSOR', 'RAZÃO SOCIAL', 'NOME FANTASIA', 'CNPJ HOTEL', 'FATURAMENTO ORIG', 'COD HOTEL', 'HOTEL',
  'TIPO COMPRA', 'GRUPO', 'COD GRUPO', 'SUBGRUPO', 'COD SUBGRUPO', 'ITEM', 'MED', 'QNT', 'R$/UNT', 'R$/TOTAL', 'ORIGEM / OBS', 'EFEITO CUSTO', 'R$ CUSTO'];

async function makeFile(name, rows, budget = 1000) {
  const wb = new ExcelJS.Workbook();
  const base = wb.addWorksheet('BASE');
  base.addRow(HEAD);
  for (const r of rows) {
    const [nf, date, sup, hotelCnpj, tipo, grupo, sub, item, qty, total] = r;
    base.addRow([nf, new Date(`${date}T00:00:00Z`), Number(date.slice(5, 7)), '', sup, `FORN ${sup}`, `FORN ${sup}`, hotelCnpj, 'HOTEL TESTE', '', '',
      tipo, grupo, '', sub, '', item, 'UN', qty, total / qty, total, null, '', null]);
  }
  const cad = wb.addWorksheet('CADASTROS');
  const titles = []; titles[1] = '◤ HOTÉIS'; titles[8] = '◤ COMO O HOTEL APARECE NAS NOTAS'; titles[14] = '◤ GRUPOS'; titles[21] = '◤ SUBGRUPOS'; titles[30] = '◤ TIPOS DE COMPRA'; titles[35] = '◤ UNIDADES DE MEDIDA';
  const heads = []; Object.assign(heads, { 1: 'CÓDIGO', 2: 'HOTEL', 3: 'ATIVO', 8: 'NOME NA NOTA', 9: 'CNPJ HOTEL', 10: 'CÓD HOTEL', 14: 'CÓDIGO', 15: 'GRUPO', 16: 'ATIVO',
    21: 'CÓDIGO SUB', 22: 'GRUPO', 23: 'SUBGRUPO', 24: 'COD GRUPO', 25: 'ATIVO', 30: 'TIPO COMPRA', 31: 'ATIVO', 32: 'EFEITO NO CUSTO', 35: 'SIGLA', 36: 'DESCRIÇÃO' });
  cad.addRow([]); cad.addRow([]); cad.addRow([]);
  cad.addRow(Array.from({ length: 40 }, (_, i) => titles[i] ?? null));
  cad.addRow(Array.from({ length: 40 }, (_, i) => heads[i] ?? null));
  const data = [
    { 1: 'H01', 2: 'HOTEL A', 3: 'SIM', 8: 'HOTEL A', 9: '11111111000111', 10: 'H01', 14: 'NG01', 15: '01 - ALIMENTOS', 16: 'SIM', 21: 'NG01-S01', 22: '01 - ALIMENTOS', 23: 'FRUTAS', 24: 'NG01', 25: 'SIM', 30: 'PADRAO', 31: 'SIM', 32: 'ENTRA', 35: 'UN', 36: 'Unidade' },
    { 1: 'H02', 2: 'HOTEL B', 3: 'SIM', 8: 'HOTEL B', 9: '22222222000122', 10: 'H02', 21: 'NG01-S02', 22: '01 - ALIMENTOS', 23: 'DEVOLUÇÃO', 24: 'NG01', 25: 'SIM', 30: 'BRINDE/DOACAO', 31: 'SIM', 32: 'NÃO ENTRA' },
  ];
  for (const d of data) cad.addRow(Array.from({ length: 40 }, (_, i) => d[i] ?? null));
  const orc = wb.addWorksheet('ORCAMENTO');
  orc.addRow([null, 'ORÇAMENTO 2026 · Hotel × Mês']);
  orc.addRow([null, 'CÓD', 'HOTEL', 'JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ']);
  orc.addRow([null, 'H01', 'HOTEL A', ...Array(12).fill(budget)]);
  orc.addRow([null, 'H02', 'HOTEL B', ...Array(12).fill(budget)]);
  orc.addRow([null, null, 'TOTAL ORÇADO']);
  const file = path.join(tmp, name);
  await wb.xlsx.writeFile(file);
  return file;
}

const H1 = '11111111000111', H2 = '22222222000122';
const JAN = [
  [100, '2026-01-10', '99000000000100', H1, 'PADRAO', '01 - ALIMENTOS', 'FRUTAS', 'BANANA', 10, 50],
  [100, '2026-01-10', '99000000000100', H1, 'PADRAO', '01 - ALIMENTOS', 'FRUTAS', 'BANANA', 10, 50], // linha repetida legítima
  [101, '2026-01-12', '99000000000100', H2, 'BRINDE/DOACAO', '01 - ALIMENTOS', 'FRUTAS', 'MAÇÃ', 5, 30], // não entra
  [102, '2026-01-15', '99000000000200', H2, 'PADRAO', '01 - ALIMENTOS', 'DEVOLUÇÃO', 'BANANA', 2, 10], // abate
];

const run = async (file, opts) => {
  const p = await createPreview({ filePath: file, originalName: path.basename(file), userId: null });
  return { p, r: opts === false ? null : commitImport(p.importId, opts || {}) };
};

test('fluxo de importação', async (t) => {
  const f1 = await makeFile('jan.xlsx', JAN);
  const { p: p1, r: r1 } = await run(f1);
  await t.test('carga inicial respeita a regra de custo', () => {
    assert.equal(p1.summary.totais.linhas, 4);
    assert.equal(r1.importados, 4);
    assert.equal(A.overview({ year: 2026 }).kpis.total, 50 + 50 + 0 - 10);
    assert.equal(A.overview({ year: 2026 }).kpis.orcamento, 24000);
  });

  await t.test('reimportar o mesmo arquivo não duplica', async () => {
    const { p, r } = await run(f1);
    assert.equal(p.summary.totais.existentes, 4);
    assert.equal(r.importados, 0);
    assert.equal(getDb().prepare('SELECT COUNT(*) n FROM entries').get().n, 4);
    assert.ok(p.summary.arquivoJaImportado);
  });

  const FEV = [
    ...JAN.slice(0, 3),
    [102, '2026-01-15', '99000000000200', H2, 'PADRAO', '01 - ALIMENTOS', 'DEVOLUÇÃO', 'BANANA', 2, 12], // alterada
    [200, '2026-02-03', '99000000000100', H1, 'PADRAO', '01 - ALIMENTOS', 'FRUTAS', 'BANANA', 10, 55], // nova
    [100, '2026-01-20', '99000000000100', H2, 'PADRAO', '01 - ALIMENTOS', 'FRUTAS', 'BANANA', 1, 5], // mesma NF/fornecedor em outro hotel
    [300, 'xx', '99000000000100', H1, 'PADRAO', '01 - ALIMENTOS', 'FRUTAS', 'UVA', 1, 1],
  ];
  const f2 = await makeFile('fev.xlsx', FEV.map((r) => (r[1] === 'xx' ? [...r.slice(0, 1), '2026-13-40', ...r.slice(2)] : r)), 1200);
  let imp2;
  await t.test('prévia classifica novos, alterados, revisão e orçamento', async () => {
    const { p } = await run(f2, false);
    imp2 = p.importId;
    const tt = p.summary.totais;
    assert.equal(tt.existentes, 3);
    assert.equal(tt.alterados, 1);
    assert.equal(tt.revisao, 1, 'NF repetida com outro hotel vai para revisão');
    assert.equal(tt.novos, 1);
    assert.equal(tt.erros, 1, 'data inválida');
    assert.equal(p.summary.orcamento.alteracoes, 24);
    assert.equal(getDb().prepare('SELECT COUNT(*) n FROM entries').get().n, 4, 'prévia não grava');
  });

  await t.test('atualizar exige justificativa', () => {
    assert.throws(() => commitImport(imp2, { applyUpdates: true }), /justificativa/);
  });

  await t.test('confirmação grava novos, atualiza com justificativa e versiona orçamento', () => {
    const r = commitImport(imp2, { applyUpdates: true, justification: 'correção do valor da devolução' });
    assert.equal(r.importados, 1);
    assert.equal(r.atualizados, 1);
    assert.equal(r.ignorados, 3 + 1);
    assert.equal(A.overview({ year: 2026 }).kpis.total, 100 - 12 + 55);
    assert.equal(getDb().prepare('SELECT COUNT(*) n FROM budget_versions').get().n, 2);
    assert.equal(A.overview({ year: 2026 }).kpis.orcamento, 28800);
  });

  await t.test('reversão restaura o estado anterior sem afetar a carga inicial', () => {
    const r = revertImport(imp2, null);
    assert.equal(r.removidos, 1);
    assert.equal(r.restaurados, 1);
    assert.equal(A.overview({ year: 2026 }).kpis.total, 90);
    assert.equal(A.overview({ year: 2026 }).kpis.orcamento, 24000);
    assert.equal(getDb().prepare('SELECT COUNT(*) n FROM entries').get().n, 4);
  });
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
