const test = require('node:test');
const assert = require('node:assert');
const f = require('../server/finance');

const types = new Map([['PADRAO', 'ENTRA'], ['BRINDE/DOACAO', 'NÃO ENTRA'], ['DEVOLUCAO', 'ABATE']]);

test('EFEITO CUSTO segue a fórmula da planilha', () => {
  assert.equal(f.costEffect('FRUTAS', 'PADRAO', types), 'ENTRA');
  assert.equal(f.costEffect('FRUTAS', 'BRINDE/DOACAO', types), 'NÃO ENTRA');
  assert.equal(f.costEffect('FRUTAS', 'DEVOLUCAO', types), 'ABATE');
  assert.equal(f.costEffect('DEVOLUÇÃO', 'PADRAO', types), 'ABATE', 'subgrupo DEVOLUÇÃO sempre abate');
  assert.equal(f.costEffect('FRUTAS', 'TIPO DESCONHECIDO', types), 'ENTRA', 'tipo fora do cadastro = ENTRA (SEERRO)');
});

test('R$ CUSTO: ENTRA mantém, ABATE negativo, NÃO ENTRA zero', () => {
  assert.equal(f.costValue('ENTRA', 52.99), 52.99);
  assert.equal(f.costValue('ENTRA', -10), -10, 'negativo com ENTRA é preservado');
  assert.equal(f.costValue('ABATE', 10), -10);
  assert.equal(f.costValue('ABATE', -10), -10);
  assert.equal(f.costValue('NÃO ENTRA', 99), 0);
  assert.equal(f.costValue('ENTRA', null), 0, 'N() de vazio');
  assert.equal(f.costValue('ENTRA', 'texto'), 0, 'N() de texto');
});

test('sem arredondamento', () => {
  assert.equal(f.costValue('ENTRA', 39.92333333333333), 39.92333333333333);
  assert.equal(f.unitPrice(119.77, 3), 119.77 / 3);
  assert.equal(f.unitPrice(10, 0), 0);
});

test('situação do orçamento', () => {
  assert.equal(f.budgetStatus(100, 90, 0.05), 'verde');
  assert.equal(f.budgetStatus(100, 103, 0.05), 'amarelo');
  assert.equal(f.budgetStatus(100, 106, 0.05), 'vermelho');
  assert.equal(f.budgetStatus(100, 96, 0.05, 0.95), 'amarelo', 'proximidade');
});

test('curva ABC com empates no rank e fornecedores negativos', () => {
  const r = f.abcCurve([{ name: 'a', total: 80 }, { name: 'b', total: 10 }, { name: 'c', total: 5 }, { name: 'd', total: 5 }, { name: 'e', total: -3 }]);
  const by = Object.fromEntries(r.map((x) => [x.name, x]));
  assert.equal(by.a.class, 'A');
  assert.equal(by.b.class, 'B');
  assert.equal(by.c.rank, 3); assert.equal(by.d.rank, 3);
  assert.equal(by.c.cumulative, 1); assert.equal(by.c.class, 'C');
  assert.equal(by.e.class, '-');
});
