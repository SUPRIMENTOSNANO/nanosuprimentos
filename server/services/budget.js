/**
 * Orçamento (réplica do PAINEL ORÇAMENTO) e projeções.
 * Projeções são estimativas — sempre devolvidas em campos separados e marcadas como projeção.
 */
const { getDb, getSettings } = require('../db');
const finance = require('../finance');
const { MONTHS } = require('./analytics');

const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function actualsByHotelMonth(db, year) {
  return db.prepare('SELECT hotel_code, month, SUM(cost) t FROM entries WHERE year = ? GROUP BY hotel_code, month').all(year);
}

/** Último dia com lançamento e meses completos (o último mês pode estar parcial). */
function dataCoverage(db, year) {
  const last = db.prepare('SELECT MAX(emissao) d FROM entries WHERE year = ?').get(year).d;
  if (!last) return { last: null, lastMonth: 0, lastDay: 0, partial: false, completeMonths: [] };
  const lastMonth = Number(last.slice(5, 7)), lastDay = Number(last.slice(8, 10));
  const partial = lastDay < daysIn(year, lastMonth);
  const months = db.prepare('SELECT DISTINCT month FROM entries WHERE year = ? ORDER BY month').all(year).map((r) => r.month);
  return { last, lastMonth, lastDay, partial, completeMonths: months.filter((m) => m < lastMonth || !partial) };
}

/**
 * Projeção de fechamento.
 * Método padrão: ritmo diário médio dos últimos 3 meses completos aplicado aos dias que faltam.
 * Com histórico de pelo menos 12 meses no ano anterior, usa sazonalidade: mês do ano anterior ×
 * (realizado deste ano ÷ realizado do mesmo intervalo no ano anterior).
 */
function projection(db, year, hotelCode = null) {
  const cov = dataCoverage(db, year);
  const hc = hotelCode ? 'AND hotel_code = ?' : '';
  const hp = hotelCode ? [hotelCode] : [];
  const byMonth = new Map(db.prepare(`SELECT month, SUM(cost) t FROM entries WHERE year = ? ${hc} GROUP BY month`).all(year, ...hp).map((r) => [r.month, r.t]));
  const ytd = [...byMonth.values()].reduce((s, v) => s + v, 0);
  if (!cov.last) return { metodo: null, realizado: 0, projetadoAno: null, meses: [], cobertura: cov };
  const prev = new Map(db.prepare(`SELECT month, SUM(cost) t FROM entries WHERE year = ? ${hc} GROUP BY month`).all(year - 1, ...hp).map((r) => [r.month, r.t]));
  const seasonal = prev.size >= 12;
  const base = cov.completeMonths.slice(-3);
  const baseCost = base.reduce((s, m) => s + (byMonth.get(m) || 0), 0);
  const baseDays = base.reduce((s, m) => s + daysIn(year, m), 0);
  const dailyRate = baseDays ? baseCost / baseDays : 0;
  let ratio = null;
  if (seasonal) {
    const months = cov.completeMonths;
    const a = months.reduce((s, m) => s + (byMonth.get(m) || 0), 0);
    const b = months.reduce((s, m) => s + (prev.get(m) || 0), 0);
    ratio = b ? a / b : null;
  }
  const meses = [];
  for (let m = 1; m <= 12; m++) {
    const real = byMonth.get(m) || 0;
    let proj = null;
    if (m > cov.lastMonth) proj = seasonal && ratio !== null ? (prev.get(m) || 0) * ratio : dailyRate * daysIn(year, m);
    else if (m === cov.lastMonth && cov.partial) {
      const restante = daysIn(year, m) - cov.lastDay;
      proj = seasonal && ratio !== null ? Math.max(real, (prev.get(m) || 0) * ratio) - real : dailyRate * restante;
    }
    meses.push({ month: m, label: MONTHS[m - 1], realizado: real, projetado: proj, total: real + (proj || 0) });
  }
  const projetadoRestante = meses.reduce((s, r) => s + (r.projetado || 0), 0);
  return {
    metodo: seasonal && ratio !== null ? 'sazonal' : 'ritmo_3_meses',
    descricao: seasonal && ratio !== null
      ? `Sazonalidade do ano anterior ajustada pelo fator ${ratio.toFixed(3)} (realizado ÷ mesmo período do ano anterior).`
      : `Média diária dos meses completos ${base.map((m) => MONTHS[m - 1]).join(', ') || '—'} (R$ ${dailyRate.toFixed(2)}/dia) aplicada aos dias restantes até 31/12. Histórico insuficiente para sazonalidade (precisa de 12 meses do ano anterior).`,
    ritmoDiario: dailyRate,
    realizado: ytd,
    projetadoRestante,
    projetadoAno: ytd + projetadoRestante,
    meses,
    cobertura: cov,
  };
}

function budgetPanel(year, refMonth) {
  const db = getDb();
  const s = getSettings();
  const tol = s.tolerancia_orcamento, prox = s.proximidade_orcamento;
  const version = db.prepare('SELECT * FROM budget_versions WHERE year = ? AND is_current = 1').get(year);
  const hotels = db.prepare('SELECT code, name FROM hotels ORDER BY code').all();
  const bud = new Map(), act = new Map();
  if (version) for (const l of db.prepare('SELECT * FROM budget_lines WHERE version_id = ?').all(version.id)) bud.set(`${l.hotel_code}|${l.month}`, l.amount);
  for (const r of actualsByHotelMonth(db, year)) act.set(`${r.hotel_code}|${r.month}`, r.t);
  const cov = dataCoverage(db, year);
  const ref = refMonth || cov.lastMonth || 12;
  const sumRange = (map, code, a, b) => { let t = 0; for (let m = a; m <= b; m++) t += map.get(`${code}|${m}`) || 0; return t; };
  const inBudget = hotels.filter((h) => [...Array(12)].some((_, i) => bud.has(`${h.code}|${i + 1}`)) || [...Array(12)].some((_, i) => act.has(`${h.code}|${i + 1}`)));
  const status = (b, a) => finance.budgetStatus(b, a, tol, prox);
  const porHotel = inBudget.map((h) => {
    const orcAcum = sumRange(bud, h.code, 1, ref), realAcum = sumRange(act, h.code, 1, ref);
    const orcMes = bud.get(`${h.code}|${ref}`) || 0, realMes = act.get(`${h.code}|${ref}`) || 0;
    const orcAno = sumRange(bud, h.code, 1, 12), realAno = sumRange(act, h.code, 1, 12);
    const proj = projection(db, year, h.code);
    return {
      code: h.code, name: h.name,
      orcadoAcum: orcAcum, realizadoAcum: realAcum, variacao: realAcum - orcAcum, variacaoPct: orcAcum ? realAcum / orcAcum - 1 : null, situacao: status(orcAcum, realAcum),
      orcadoMes: orcMes, realizadoMes: realMes, variacaoPctMes: orcMes ? realMes / orcMes - 1 : null, situacaoMes: status(orcMes, realMes),
      orcadoAno: orcAno, realizadoAno: realAno, saldoAno: orcAno - realAno, consumidoAno: orcAno ? realAno / orcAno : null,
      projecaoAno: proj.projetadoAno, situacaoProjecao: status(orcAno, proj.projetadoAno || 0),
      meses: [...Array(12)].map((_, i) => {
        const b = bud.get(`${h.code}|${i + 1}`) || 0, a = act.get(`${h.code}|${i + 1}`) || 0;
        return { month: i + 1, orcado: b, realizado: a, variacao: a - b, variacaoPct: b ? a / b - 1 : null, situacao: status(b, a), comDados: act.has(`${h.code}|${i + 1}`) };
      }),
    };
  });
  const sumF = (k) => porHotel.reduce((t, h) => t + (h[k] || 0), 0);
  const total = {
    orcadoAcum: sumF('orcadoAcum'), realizadoAcum: sumF('realizadoAcum'), orcadoMes: sumF('orcadoMes'), realizadoMes: sumF('realizadoMes'),
    orcadoAno: sumF('orcadoAno'), realizadoAno: sumF('realizadoAno'),
  };
  total.variacao = total.realizadoAcum - total.orcadoAcum;
  total.variacaoPct = total.orcadoAcum ? total.realizadoAcum / total.orcadoAcum - 1 : null;
  total.situacao = status(total.orcadoAcum, total.realizadoAcum);
  total.variacaoPctMes = total.orcadoMes ? total.realizadoMes / total.orcadoMes - 1 : null;
  total.situacaoMes = status(total.orcadoMes, total.realizadoMes);
  total.saldoAno = total.orcadoAno - total.realizadoAno;
  total.consumidoAno = total.orcadoAno ? total.realizadoAno / total.orcadoAno : null;
  for (const h of porHotel) h.peso = total.realizadoAcum ? h.realizadoAcum / total.realizadoAcum : 0;
  let oa = 0, ra = 0;
  const mensal = [...Array(12)].map((_, i) => {
    const m = i + 1;
    const o = porHotel.reduce((t, h) => t + h.meses[i].orcado, 0), r = porHotel.reduce((t, h) => t + h.meses[i].realizado, 0);
    oa += o; ra += r;
    return { month: m, label: MONTHS[i], orcado: o, realizado: r, variacao: r - o, variacaoPct: o ? r / o - 1 : null, situacao: status(o, r),
      orcadoAcum: oa, realizadoAcum: ra, variacaoPctAcum: oa ? ra / oa - 1 : null, comDados: porHotel.some((h) => h.meses[i].comDados) };
  });
  const proj = projection(db, year);
  const anual = db.prepare(`SELECT v.year, SUM(l.amount) orcado, (SELECT COALESCE(SUM(cost),0) FROM entries e WHERE e.year = v.year) realizado
    FROM budget_versions v JOIN budget_lines l ON l.version_id = v.id WHERE v.is_current = 1 GROUP BY v.year ORDER BY v.year`).all();
  const versions = db.prepare(`SELECT v.id, v.year, v.created_at, v.is_current, v.notes, v.import_id, u.name usuario, SUM(l.amount) total
    FROM budget_versions v LEFT JOIN users u ON u.id = v.user_id LEFT JOIN budget_lines l ON l.version_id = v.id
    WHERE v.year = ? GROUP BY v.id ORDER BY v.id DESC`).all(year);
  return {
    year, mesReferencia: ref, tolerancia: tol, proximidade: prox, versao: version || null, cobertura: cov,
    total, porHotel, mensal, projecao: { ...proj, situacao: status(total.orcadoAno, proj.projetadoAno || 0), saldoProjetado: total.orcadoAno - (proj.projetadoAno || 0) },
    anual, versions, orcamentoPorGrupo: null,
    avisos: [
      'A planilha de origem não possui orçamento por grupo; o acompanhamento é por hotel × mês.',
      ...(cov.partial ? [`O mês ${MONTHS[cov.lastMonth - 1]} está parcial (dados até ${cov.last.split('-').reverse().join('/')}); a economia do mês pode parecer maior do que a real.`] : []),
    ],
  };
}

function versionDiff(idA, idB) {
  const db = getDb();
  const get = (id) => new Map(db.prepare('SELECT * FROM budget_lines WHERE version_id = ?').all(id).map((l) => [`${l.hotel_code}|${l.month}`, l.amount]));
  const a = get(idA), b = get(idB);
  const keys = new Set([...a.keys(), ...b.keys()]);
  const out = [];
  for (const k of keys) {
    const [hotel_code, month] = k.split('|');
    const va = a.get(k) ?? null, vb = b.get(k) ?? null;
    if (va !== vb) out.push({ hotel_code, month: Number(month), antes: va, depois: vb });
  }
  return out.sort((x, y) => x.hotel_code.localeCompare(y.hotel_code) || x.month - y.month);
}

function activateVersion(id, userId) {
  const db = getDb();
  const v = db.prepare('SELECT * FROM budget_versions WHERE id = ?').get(id);
  if (!v) return null;
  db.transaction(() => {
    db.prepare('UPDATE budget_versions SET is_current = 0 WHERE year = ?').run(v.year);
    db.prepare('UPDATE budget_versions SET is_current = 1 WHERE id = ?').run(id);
    db.prepare('INSERT INTO audit_log(user_id, action, details) VALUES (?,?,?)').run(userId || null, 'orcamento.versao_ativada', JSON.stringify({ id, year: v.year }));
  })();
  return v;
}

module.exports = { budgetPanel, projection, dataCoverage, versionDiff, activateVersion, daysIn };
