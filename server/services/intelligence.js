/**
 * INTELIGÊNCIA DE CUSTOS — análise automática dos dados importados.
 *
 * Princípios:
 *  - Toda regra usa apenas dados reais do banco; nenhum valor é estimado como "economia".
 *  - Comparações de preço só entre linhas com a MESMA descrição normalizada E a MESMA unidade,
 *    efeito ENTRA, quantidade e valor positivos.
 *  - O texto de cada alerta diz o que foi observado e sugere o que avaliar; não afirma causas.
 *  - O mês corrente parcial é excluído das comparações mensais.
 */
const { getDb, getSettings } = require('../db');
const { MONTHS } = require('./analytics');
const { projection, dataCoverage, budgetPanel } = require('./budget');

const brl = (v) => (v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (v) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1).replace('.', ',')}%`;
const ml = (y, m) => `${MONTHS[m - 1]}/${y}`;

function priorityFor(impact, s, floor = 'baixa') {
  const p = impact >= s.prioridade_alta_valor ? 'alta' : impact >= s.prioridade_media_valor ? 'media' : 'baixa';
  const order = { baixa: 0, media: 1, alta: 2 };
  return order[p] >= order[floor] ? p : floor;
}

/** Meses completos (ano, mês) em ordem cronológica, considerando todos os anos. */
function completeMonths(db) {
  const all = db.prepare('SELECT DISTINCT year, month FROM entries ORDER BY year, month').all();
  if (!all.length) return [];
  const lastYear = all[all.length - 1].year;
  const cov = dataCoverage(db, lastYear);
  return all.filter((r) => !(r.year === lastYear && r.month === cov.lastMonth && cov.partial));
}

function detect(db) {
  const s = getSettings(db);
  const out = [];
  const hotels = new Map(db.prepare('SELECT code, name FROM hotels').all().map((h) => [h.code, h.name]));
  const hn = (c) => hotels.get(c) || c;
  const months = completeMonths(db);
  const idx = (y, m) => y * 12 + m;

  // ---------- 1. Orçamento ----------
  const years = db.prepare('SELECT DISTINCT year FROM budget_versions WHERE is_current = 1').all().map((r) => r.year);
  for (const year of years) {
    const panel = budgetPanel(year);
    for (const h of panel.porHotel) {
      if (!h.orcadoAcum) continue;
      if (h.situacao === 'vermelho' || h.situacao === 'amarelo') {
        const over = h.variacao;
        out.push({
          key: `orc_hotel|${year}|${h.code}|${panel.mesReferencia}`, type: 'orcamento', ref_type: 'hotel', ref_label: h.name, hotel_code: h.code,
          priority: h.situacao === 'vermelho' ? 'alta' : 'media',
          title: over > 0 ? `${h.name} acima do orçamento acumulado` : `${h.name} próximo do limite do orçamento`,
          finding: over > 0
            ? `Realizado acumulado de ${brl(h.realizadoAcum)} contra orçado de ${brl(h.orcadoAcum)} (JAN a ${MONTHS[panel.mesReferencia - 1]}).`
            : `Consumo de ${(h.realizadoAcum / h.orcadoAcum * 100).toFixed(1)}% do orçado acumulado.`,
          variation: `${pct(h.variacaoPct)} (${brl(over)})`, period: `JAN a ${MONTHS[panel.mesReferencia - 1]}/${year}`,
          action: 'Revisar os grupos que mais cresceram no hotel e avaliar ajuste de compras ou do orçamento.', impact: Math.max(over, 0),
        });
      }
      if (h.projecaoAno && h.orcadoAno && h.projecaoAno > h.orcadoAno && panel.cobertura.lastMonth < 12) {
        out.push({
          key: `orc_proj|${year}|${h.code}`, type: 'projecao', ref_type: 'hotel', ref_label: h.name, hotel_code: h.code,
          priority: priorityFor(h.projecaoAno - h.orcadoAno, s, 'media'),
          title: `Projeção de ${h.name} ultrapassa o orçamento anual`,
          finding: `PROJEÇÃO (não é valor realizado): ${brl(h.projecaoAno)} no ano contra ${brl(h.orcadoAno)} orçados.`,
          variation: pct(h.projecaoAno / h.orcadoAno - 1), period: `Ano ${year}`,
          action: 'Acompanhar os próximos meses; a projeção usa o ritmo recente de gastos.', impact: h.projecaoAno - h.orcadoAno,
        });
      }
    }
    // mês de referência com estouro relevante por hotel
    for (const h of panel.porHotel) {
      const m = h.meses.find((x) => x.month === panel.mesReferencia);
      if (!m || !m.orcado || m.situacao !== 'vermelho' || (panel.cobertura.partial && m.month === panel.cobertura.lastMonth)) continue;
      out.push({
        key: `orc_mes|${year}|${h.code}|${m.month}`, type: 'orcamento', ref_type: 'hotel', ref_label: h.name, hotel_code: h.code,
        priority: priorityFor(m.variacao, s, 'media'), title: `${h.name} acima do orçamento em ${MONTHS[m.month - 1]}`,
        finding: `Realizado ${brl(m.realizado)} contra orçado ${brl(m.orcado)} no mês.`, variation: `${pct(m.variacaoPct)} (${brl(m.variacao)})`,
        period: ml(year, m.month), action: 'Verificar lançamentos extraordinários do mês.', impact: m.variacao,
      });
    }
  }

  // ---------- 2/3. Grupos e subgrupos com crescimento (último mês completo × média dos 3 anteriores) ----------
  if (months.length >= 4) {
    const cur = months[months.length - 1];
    const prev3 = months.slice(-4, -1);
    const per = 'De ' + ml(prev3[0].year, prev3[0].month) + ' a ' + ml(prev3[2].year, prev3[2].month) + ' (média) × ' + ml(cur.year, cur.month);
    const sumAt = (col, y, m, hotel) => db.prepare(`SELECT ${col} k, ${col === 'group_code' ? 'group_name' : 'subgroup_name'} nome, SUM(cost) t FROM entries
      WHERE year = ? AND month = ? ${hotel ? 'AND hotel_code = ?' : ''} AND ${col} IS NOT NULL GROUP BY ${col}`).all(y, m, ...(hotel ? [hotel] : []));
    const growth = (col, thr, minAbs, label, hotel) => {
      const now = new Map(sumAt(col, cur.year, cur.month, hotel).map((r) => [r.k, r]));
      const base = new Map();
      for (const pm of prev3) for (const r of sumAt(col, pm.year, pm.month, hotel)) base.set(r.k, (base.get(r.k) || 0) + r.t / 3);
      for (const [k, r] of now) {
        const avg = base.get(k) || 0;
        if (avg <= 0) continue;
        const g = r.t / avg - 1, delta = r.t - avg;
        if (g < thr || delta < minAbs) continue;
        out.push({
          key: `cresc_${col}|${k}|${hotel || 'REDE'}|${cur.year}-${cur.month}`, type: col === 'group_code' ? 'crescimento_grupo' : 'crescimento_subgrupo',
          ref_type: label, ref_label: r.nome, hotel_code: hotel || null, priority: priorityFor(delta, s),
          title: `${label === 'grupo' ? 'Grupo' : 'Subgrupo'} ${r.nome} cresceu ${pct(g)}${hotel ? ` em ${hn(hotel)}` : ' na rede'}`,
          finding: `${brl(r.t)} em ${ml(cur.year, cur.month)} contra média de ${brl(avg)} nos 3 meses anteriores.`,
          variation: `${pct(g)} (${brl(delta)})`, period: per,
          action: 'Verificar se houve compra pontual (estoque, manutenção, evento) ou mudança de consumo/preço.', impact: delta,
        });
      }
    };
    growth('group_code', s.alerta_crescimento_grupo, 2000, 'grupo', null);
    for (const h of hotels.keys()) growth('group_code', s.alerta_crescimento_grupo, 2000, 'grupo', h);
    growth('subgroup_code', s.alerta_crescimento_subgrupo, 1000, 'subgrupo', null);

    // ---------- 9. Comportamento fora do histórico (desvio-padrão mensal do grupo por hotel) ----------
    const hist = db.prepare(`SELECT hotel_code, group_code, group_name, year, month, SUM(cost) t FROM entries WHERE group_code IS NOT NULL GROUP BY hotel_code, group_code, year, month`).all();
    const series = new Map();
    for (const r of hist) {
      const k = `${r.hotel_code}|${r.group_code}`;
      if (!series.has(k)) series.set(k, { name: r.group_name, hotel: r.hotel_code, pts: new Map() });
      series.get(k).pts.set(idx(r.year, r.month), r.t);
    }
    const curIdx = idx(cur.year, cur.month);
    for (const [k, sr] of series) {
      const prev = months.slice(0, -1).map((m) => sr.pts.get(idx(m.year, m.month)) || 0);
      if (prev.length < 5) continue;
      const mean = prev.reduce((a, b) => a + b, 0) / prev.length;
      const sd = Math.sqrt(prev.reduce((a, b) => a + (b - mean) ** 2, 0) / (prev.length - 1));
      const v = sr.pts.get(curIdx) || 0;
      if (sd <= 0 || mean <= 0) continue;
      const z = (v - mean) / sd;
      if (z < 2.5 || v - mean < 1500) continue;
      out.push({
        key: `fora_hist|${k}|${cur.year}-${cur.month}`, type: 'fora_do_historico', ref_type: 'grupo', ref_label: sr.name, hotel_code: sr.hotel,
        priority: priorityFor(v - mean, s), title: `${sr.name} fora do padrão em ${hn(sr.hotel)}`,
        finding: `${brl(v)} em ${ml(cur.year, cur.month)}; média histórica ${brl(mean)} (desvio ${brl(sd)}), ${z.toFixed(1)} desvios acima.`,
        variation: `${pct(v / mean - 1)} (${brl(v - mean)})`, period: `${prev.length} meses anteriores × ${ml(cur.year, cur.month)}`,
        action: 'Conferir as notas do mês nesse grupo para identificar o lançamento atípico.', impact: v - mean,
      });
    }
  }

  // ---------- 4. Aumento de preço unitário e aumento recorrente ----------
  const priced = db.prepare(`SELECT product_id, item, unit, year, month, SUM(total) v, SUM(qty) q, COUNT(*) n FROM entries
    WHERE effect = 'ENTRA' AND qty > 0 AND total > 0 AND unit <> '' GROUP BY product_id, year, month`).all();
  const byProd = new Map();
  for (const r of priced) {
    if (!byProd.has(r.product_id)) byProd.set(r.product_id, { item: r.item, unit: r.unit, pts: [] });
    byProd.get(r.product_id).pts.push({ i: idx(r.year, r.month), y: r.year, m: r.month, p: r.v / r.q, q: r.q, n: r.n, v: r.v });
  }
  if (months.length >= 2) {
    const last = months[months.length - 1];
    const lastI = idx(last.year, last.month);
    for (const [pid, p] of byProd) {
      const pts = p.pts.filter((x) => x.i <= lastI).sort((a, b) => a.i - b.i);
      const recent = pts.filter((x) => x.i > lastI - 2);               // últimos 2 meses completos
      const older = pts.filter((x) => x.i <= lastI - 2 && x.i > lastI - 8); // 6 meses antes
      if (recent.length && older.length) {
        const rp = recent.reduce((s2, x) => s2 + x.v, 0) / recent.reduce((s2, x) => s2 + x.q, 0);
        const op = older.reduce((s2, x) => s2 + x.v, 0) / older.reduce((s2, x) => s2 + x.q, 0);
        const rq = recent.reduce((s2, x) => s2 + x.q, 0);
        const nOld = older.reduce((s2, x) => s2 + x.n, 0), nNew = recent.reduce((s2, x) => s2 + x.n, 0);
        const g = rp / op - 1, impact = (rp - op) * rq;
        if (g >= s.alerta_aumento_preco && nOld >= 2 && nNew >= 2 && impact >= 200) {
          out.push({
            key: `preco_aumento|${pid}|${last.year}-${last.month}`, type: 'aumento_preco', ref_type: 'produto', ref_label: `${p.item} (${p.unit})`, hotel_code: null,
            priority: priorityFor(impact, s),
            title: `Preço de ${p.item} subiu ${pct(g)}`,
            finding: `Preço médio de ${brl(rp)}/${p.unit} nos 2 últimos meses completos contra ${brl(op)}/${p.unit} nos 6 meses anteriores (${nNew} e ${nOld} compras).`,
            variation: `${pct(g)} — diferença aplicada à quantidade recente: ${brl(impact)}`, period: `${ml(older[0].y, older[0].m)}–${ml(older[older.length - 1].y, older[older.length - 1].m)} × ${ml(recent[0].y, recent[0].m)}–${ml(last.year, last.month)}`,
            action: 'Confirmar se a especificação/embalagem mudou; se não, negociar com o fornecedor ou cotar alternativas.', impact,
          });
        }
      }
      // aumento recorrente: 3 aumentos mensais seguidos (meses consecutivos com compra)
      const tail = pts.slice(-4);
      if (tail.length === 4 && tail[3].i - tail[0].i <= 5 && tail.every((x, i) => i === 0 || x.p > tail[i - 1].p * 1.02)) {
        const g = tail[3].p / tail[0].p - 1;
        const impact = (tail[3].p - tail[0].p) * tail[3].q;
        if (g >= 0.08 && impact >= 100) out.push({
          key: `preco_recorrente|${pid}|${tail[3].y}-${tail[3].m}`, type: 'aumento_recorrente', ref_type: 'produto', ref_label: `${p.item} (${p.unit})`, hotel_code: null,
          priority: priorityFor(impact, s), title: `Aumento recorrente de preço: ${p.item}`,
          finding: `Três altas seguidas do preço médio mensal: ${tail.map((x) => `${ml(x.y, x.m)} ${brl(x.p)}`).join(' → ')}.`,
          variation: pct(g), period: `${ml(tail[0].y, tail[0].m)} a ${ml(tail[3].y, tail[3].m)}`,
          action: 'Avaliar contrato/tabela de preço com o fornecedor e cotação periódica.', impact,
        });
      }
    }
  }

  // ---------- 5. Mesmo produto mais caro em um hotel (últimos 180 dias de dados) ----------
  const lastDate = db.prepare('SELECT MAX(emissao) d FROM entries').get().d;
  if (lastDate) {
    const since = new Date(new Date(lastDate).getTime() - 180 * 86400000).toISOString().slice(0, 10);
    const per = `${since.split('-').reverse().join('/')} a ${lastDate.split('-').reverse().join('/')}`;
    const rows = db.prepare(`SELECT product_id, item, unit, hotel_code, SUM(total) v, SUM(qty) q, COUNT(*) n FROM entries
      WHERE effect = 'ENTRA' AND qty > 0 AND total > 0 AND unit <> '' AND emissao > ? GROUP BY product_id, hotel_code`).all(since);
    const g = new Map();
    for (const r of rows) { if (!g.has(r.product_id)) g.set(r.product_id, []); g.get(r.product_id).push({ ...r, p: r.v / r.q }); }
    for (const [pid, list] of g) {
      if (list.length < 2) continue;
      list.sort((a, b) => a.p - b.p);
      const min = list[0];
      if (min.n < 2) continue;
      for (const h of list.slice(1)) {
        const d = h.p / min.p - 1, impact = (h.p - min.p) * h.q;
        if (d < s.alerta_diferenca_hoteis || h.n < 2 || impact < 150) continue;
        out.push({
          key: `preco_hotel|${pid}|${h.hotel_code}|${lastDate.slice(0, 7)}`, type: 'diferenca_preco_hoteis', ref_type: 'produto', ref_label: `${h.item} (${h.unit})`, hotel_code: h.hotel_code,
          priority: priorityFor(impact, s), title: `${hn(h.hotel_code)} paga mais caro por ${h.item}`,
          finding: `Preço médio ${brl(h.p)}/${h.unit} em ${hn(h.hotel_code)} contra ${brl(min.p)}/${h.unit} em ${hn(min.hotel_code)} (mesma descrição e unidade).`,
          variation: `${pct(d)} — diferença observada sobre a quantidade comprada: ${brl(impact)}`, period: per,
          action: 'Comparar especificação, marca, fornecedor e condições (frete, prazo) antes de concluir que há economia possível.', impact,
        });
      }
    }

    // ---------- 6. Grande variação de preço entre fornecedores do mesmo produto ----------
    const sup = db.prepare(`SELECT product_id, item, unit, nome_fantasia, SUM(total) v, SUM(qty) q, COUNT(*) n FROM entries
      WHERE effect = 'ENTRA' AND qty > 0 AND total > 0 AND unit <> '' AND emissao > ? GROUP BY product_id, nome_fantasia`).all(since);
    const gs = new Map();
    for (const r of sup) { if (!gs.has(r.product_id)) gs.set(r.product_id, []); gs.get(r.product_id).push({ ...r, p: r.v / r.q }); }
    for (const [pid, list] of gs) {
      if (list.length < 2) continue;
      list.sort((a, b) => a.p - b.p);
      const min = list[0], max = list[list.length - 1];
      const d = max.p / min.p - 1, impact = (max.p - min.p) * max.q;
      if (d < s.alerta_variacao_fornecedores || impact < 150 || min.n < 2) continue;
      out.push({
        key: `preco_fornecedor|${pid}|${lastDate.slice(0, 7)}`, type: 'variacao_fornecedores', ref_type: 'produto', ref_label: `${max.item} (${max.unit})`, hotel_code: null,
        priority: priorityFor(impact, s), title: `Variação de preço entre fornecedores: ${max.item}`,
        finding: `${max.nome_fantasia}: ${brl(max.p)}/${max.unit} · ${min.nome_fantasia}: ${brl(min.p)}/${min.unit} (${list.length} fornecedores no período).`,
        variation: `${pct(d)} — diferença observada: ${brl(impact)}`, period: per,
        action: 'Verificar se os itens são equivalentes (marca, qualidade, embalagem) e se cabe cotação conjunta.', impact,
      });
    }
  }

  // ---------- 7. Concentração em fornecedor (por grupo, últimos 12 meses completos) ----------
  if (months.length) {
    const last = months[months.length - 1];
    const first = months[Math.max(0, months.length - 12)];
    const rng = `(year*12+month) BETWEEN ${idx(first.year, first.month)} AND ${idx(last.year, last.month)}`;
    const rows = db.prepare(`SELECT group_code, group_name, nome_fantasia, SUM(cost) t FROM entries WHERE ${rng} AND group_code IS NOT NULL GROUP BY group_code, nome_fantasia`).all();
    const byG = new Map();
    for (const r of rows) { if (!byG.has(r.group_code)) byG.set(r.group_code, { name: r.group_name, list: [] }); byG.get(r.group_code).list.push(r); }
    for (const [gc, g] of byG) {
      const tot = g.list.reduce((a, b) => a + Math.max(b.t, 0), 0);
      if (tot < 10000) continue;
      g.list.sort((a, b) => b.t - a.t);
      const top = g.list[0];
      const share = top.t / tot;
      if (share < s.alerta_concentracao_fornecedor) continue;
      out.push({
        key: `concentracao|${gc}|${last.year}-${last.month}`, type: 'concentracao_fornecedor', ref_type: 'fornecedor', ref_label: top.nome_fantasia, hotel_code: null,
        priority: share >= 0.8 && tot >= 50000 ? 'media' : 'baixa', title: `${(share * 100).toFixed(0)}% do grupo ${g.name} em um só fornecedor`,
        finding: `${top.nome_fantasia} concentrou ${brl(top.t)} de ${brl(tot)} do grupo (${g.list.length} fornecedores no período).`,
        variation: `${(share * 100).toFixed(1)}% de participação`, period: `${ml(first.year, first.month)} a ${ml(last.year, last.month)}`,
        action: 'Avaliar dependência do fornecedor e a possibilidade de homologar alternativas.', impact: 0,
      });
    }
    // hotel com participação do grupo muito acima da rede (sem normalizar por ocupação — não há esse dado)
    const hg = db.prepare(`SELECT hotel_code, group_code, group_name, SUM(cost) t FROM entries WHERE ${rng} AND group_code IS NOT NULL GROUP BY hotel_code, group_code`).all();
    const hotTot = new Map(), grpTot = new Map();
    let all = 0;
    for (const r of hg) { hotTot.set(r.hotel_code, (hotTot.get(r.hotel_code) || 0) + r.t); grpTot.set(r.group_code, (grpTot.get(r.group_code) || 0) + r.t); all += r.t; }
    for (const r of hg) {
      const hs = r.t / hotTot.get(r.hotel_code), ns = grpTot.get(r.group_code) / all;
      const excess = (hs - ns) * hotTot.get(r.hotel_code);
      if (ns <= 0.01 || hs / ns < 1.6 || excess < 5000) continue;
      out.push({
        key: `hotel_acima|${r.hotel_code}|${r.group_code}|${last.year}-${last.month}`, type: 'hotel_acima_media', ref_type: 'grupo', ref_label: r.group_name, hotel_code: r.hotel_code,
        priority: excess >= s.prioridade_alta_valor ? 'media' : 'baixa', title: `${hn(r.hotel_code)} gasta proporcionalmente mais em ${r.group_name}`,
        finding: `O grupo representa ${(hs * 100).toFixed(1)}% do custo do hotel contra ${(ns * 100).toFixed(1)}% na média da rede.`,
        variation: `${(hs / ns).toFixed(1).replace('.', ',')}× a participação da rede`, period: `${ml(first.year, first.month)} a ${ml(last.year, last.month)}`,
        action: 'Comparar com o perfil do hotel (ocupação, serviços, estrutura) — o sistema não tem dados de ocupação para normalizar.', impact: excess,
      });
    }
  }
  return out;
}

function regenerateAlerts(db = getDb()) {
  const found = detect(db);
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  let created = 0;
  db.transaction(() => {
    db.prepare('UPDATE alerts SET active = 0').run();
    const up = db.prepare(`INSERT INTO alerts(alert_key, type, priority, hotel_code, ref_type, ref_label, title, finding, variation, period, action, impact, metrics_json, active, first_detected_at, last_detected_at)
      VALUES (@key, @type, @priority, @hotel_code, @ref_type, @ref_label, @title, @finding, @variation, @period, @action, @impact, NULL, 1, @now, @now)
      ON CONFLICT(alert_key) DO UPDATE SET priority = excluded.priority, title = excluded.title, finding = excluded.finding, variation = excluded.variation,
        period = excluded.period, action = excluded.action, impact = excluded.impact, active = 1, last_detected_at = excluded.last_detected_at`);
    const exists = db.prepare('SELECT 1 FROM alerts WHERE alert_key = ?');
    const seen = new Set();
    for (const a of found) {
      if (seen.has(a.key)) continue;
      seen.add(a.key);
      if (!exists.get(a.key)) created++;
      up.run({ hotel_code: null, ...a, now });
    }
  })();
  const active = db.prepare('SELECT COUNT(*) n FROM alerts WHERE active = 1').get().n;
  return { active, created };
}

function trends(db = getDb()) {
  // tendência por grupo: regressão linear dos últimos 6 meses completos
  const months = completeMonths(db).slice(-6);
  if (months.length < 3) return [];
  const rows = db.prepare(`SELECT group_code, group_name, year, month, SUM(cost) t FROM entries WHERE group_code IS NOT NULL GROUP BY group_code, year, month`).all();
  const map = new Map();
  for (const r of rows) { if (!map.has(r.group_code)) map.set(r.group_code, { name: r.group_name, v: new Map() }); map.get(r.group_code).v.set(`${r.year}-${r.month}`, r.t); }
  const out = [];
  for (const [code, g] of map) {
    const ys = months.map((m) => g.v.get(`${m.year}-${m.month}`) || 0);
    const n = ys.length, xs = ys.map((_, i) => i);
    const mx = (n - 1) / 2, my = ys.reduce((a, b) => a + b, 0) / n;
    const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
    out.push({ code, name: g.name, media: my, inclinacaoMensal: slope, tendenciaPct: my ? slope / my : 0, serie: months.map((m, i) => ({ label: ml(m.year, m.month), valor: ys[i] })) });
  }
  return out.sort((a, b) => b.inclinacaoMensal - a.inclinacaoMensal);
}

module.exports = { detect, regenerateAlerts, trends, completeMonths, projection };
