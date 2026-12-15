/**
 * REGRAS FINANCEIRAS — isoladas da interface.
 *
 * Reproduz exatamente as fórmulas da aba BASE da planilha:
 *
 *   EFEITO CUSTO = SE(SUBGRUPO="DEVOLUÇÃO"; "ABATE";
 *                     SEERRO(PROCV(TIPO COMPRA; tbTipos[EFEITO NO CUSTO]); "ENTRA"))
 *
 *   R$ CUSTO     = SE(EFEITO="NÃO ENTRA"; 0;
 *                     SE(EFEITO="ABATE"; -ABS(N(R$/TOTAL)); N(R$/TOTAL)))
 *
 * N() converte texto/vazio em 0. Valores negativos com efeito ENTRA são
 * preservados como estão (devoluções já lançadas negativas).
 * Nenhum arredondamento é aplicado.
 */

const EFFECTS = ['ENTRA', 'ABATE', 'NÃO ENTRA'];

function normalizeEffect(v) {
  const s = String(v || '').trim().toUpperCase().replace('NAO', 'NÃO');
  return EFFECTS.includes(s) ? s : null;
}

/** Equivalente ao N() do Excel: número => número; qualquer outra coisa => 0. */
function N(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/**
 * @param {string} subgroupName nome do subgrupo
 * @param {string} tipoCompra   tipo de compra
 * @param {Map<string,string>|Object} typeEffects mapa TIPO COMPRA -> EFEITO NO CUSTO
 */
function costEffect(subgroupName, tipoCompra, typeEffects) {
  if (String(subgroupName || '').trim() === 'DEVOLUÇÃO') return 'ABATE';
  const key = String(tipoCompra || '').trim();
  const eff = typeEffects instanceof Map ? typeEffects.get(key) : typeEffects[key];
  return normalizeEffect(eff) || 'ENTRA';
}

function costValue(effect, total) {
  if (effect === 'NÃO ENTRA') return 0;
  if (effect === 'ABATE') return -Math.abs(N(total));
  return N(total);
}

/** Preço unitário como na planilha: SEERRO(R$/TOTAL / QNT; 0) */
function unitPrice(total, qty) {
  const t = N(total), q = N(qty);
  return q === 0 ? 0 : t / q;
}

/** Situação orçamentária (PAINEL ORÇAMENTO): ≤0 dentro; ≤ tolerância atenção; acima disso, acima. */
function budgetStatus(budget, actual, tolerance, proximity) {
  if (!budget) return actual > 0 ? 'vermelho' : 'sem_orcamento';
  const varPct = actual / budget - 1;
  if (varPct > tolerance) return 'vermelho';
  if (varPct > 0) return 'amarelo';
  if (proximity && actual / budget >= proximity) return 'amarelo';
  return 'verde';
}

/**
 * Curva ABC — metodologia da aba CAD_FORNECEDORES:
 *   % PART  = total / soma dos totais positivos
 *   % ACUM  = soma dos totais com RANK <= rank do fornecedor / soma dos positivos
 *   CLASSE  = "-" se total <= 0; A se %acum <= limiteA; B se <= limiteB; senão C
 * Empates no RANK somam juntos (comportamento do RANK do Excel).
 */
function abcCurve(rows, limitA = 0.8, limitB = 0.95) {
  const positives = rows.filter((r) => r.total > 0).sort((a, b) => b.total - a.total);
  const sumPos = positives.reduce((s, r) => s + r.total, 0);
  // rank estilo Excel (empates recebem o mesmo rank)
  let rank = 0, prev = null;
  positives.forEach((r, i) => { if (r.total !== prev) { rank = i + 1; prev = r.total; } r.rank = rank; });
  const cumByRank = new Map();
  let acc = 0;
  for (const r of positives) { acc += r.total; cumByRank.set(r.rank, acc); }
  const out = positives.map((r) => {
    const share = sumPos ? r.total / sumPos : 0;
    const cum = sumPos ? cumByRank.get(r.rank) / sumPos : 0;
    return { ...r, share, cumulative: cum, class: cum <= limitA ? 'A' : cum <= limitB ? 'B' : 'C' };
  });
  for (const r of rows.filter((x) => !(x.total > 0))) out.push({ ...r, rank: null, share: 0, cumulative: 0, class: '-' });
  return out;
}

module.exports = { EFFECTS, N, normalizeEffect, costEffect, costValue, unitPrice, budgetStatus, abcCurve };
