import { useState } from 'react';
import { Target, TrendingUp, Scale, Gauge, PiggyBank, LineChart } from 'lucide-react';
import Layout from '../components/Layout';
import { Card, Kpi, Loading, ErrorBox, Table, Status, Notice, Tabs } from '../components/ui';
import { MonthlyChart } from '../components/charts';
import { useApp, useFetch, api, brl, pct, spct, MONTHS, dateTimeBR, isAdmin } from '../lib';

export default function Budget() {
  const { filters, user } = useApp();
  const [ref, setRef] = useState('');
  const [tab, setTab] = useState('painel');
  const { data, loading, error, reload } = useFetch(`/budget?year=${filters.year || ''}&ref=${ref}`);
  if (error) return <Layout filters={['year']}><ErrorBox error={error} /></Layout>;
  if (loading && !data) return <Layout filters={['year']}><Loading /></Layout>;
  const t = data.total, refM = MONTHS[data.mesReferencia - 1];
  const p = data.projecao;
  return (
    <Layout filters={['year']} sub={`Tolerância ${pct(data.tolerancia, 0)} · amarelo a partir de ${pct(data.proximidade, 0)} consumido · versão vigente: ${data.versao ? dateTimeBR(data.versao.created_at) : 'nenhuma'}`}
      actions={<div className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <label style={{ margin: 0 }}>Mês de referência</label>
        <select value={ref || data.mesReferencia} onChange={(e) => setRef(e.target.value)}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
      </div>}>
      {!data.versao && <Notice type="warn">Não há orçamento importado para {data.year}. Importe uma planilha com a aba ORCAMENTO.</Notice>}
      {data.avisos.map((a) => <Notice key={a}>{a}</Notice>)}
      <Tabs value={tab} onChange={setTab} tabs={[['painel', 'Orçado × realizado'], ['semaforo', 'Semáforo mensal'], ['projecao', 'Projeção de fechamento'], ['versoes', 'Versões do orçamento']]} />

      {tab === 'painel' && <>
        <div className="kpis">
          <Kpi accent icon={Target} label="Orçado acumulado" value={brl(t.orcadoAcum)} foot={`JAN até ${refM}`} />
          <Kpi icon={TrendingUp} label="Realizado acumulado" value={brl(t.realizadoAcum)} foot={`JAN até ${refM}`} />
          <Kpi icon={Scale} label="Variação (realizado − orçado)" value={brl(t.variacao)} tone={t.variacao > 0 ? 'neg' : 'pos-good'} foot={`${spct(t.variacaoPct)} · negativo = economia`} />
          <Kpi icon={Gauge} label="% do orçado utilizado" value={pct(t.orcadoAcum ? t.realizadoAcum / t.orcadoAcum : null)} foot={<Status s={t.situacao} />} />
          <Kpi icon={PiggyBank} label="Saldo do orçamento anual" value={brl(t.saldoAno)} tone={t.saldoAno < 0 ? 'neg' : ''} foot={`De ${brl(t.orcadoAno)} orçados no ano`} />
          <Kpi icon={LineChart} label="Projeção anual" value={brl(p.projetadoAno)} foot={<span className="badge proj">PROJEÇÃO · <Status s={p.situacao} short /></span>} />
        </div>
        <Card title={`Por hotel · acumulado JAN até ${refM} | somente ${refM} | ano`}>
          <Table rows={data.porHotel} rowKey={(r) => r.code} columns={[
            { key: 'name', label: 'Hotel' },
            { key: 'orcadoAcum', label: 'Orçado acum.', align: 'r', render: (r) => brl(r.orcadoAcum) },
            { key: 'realizadoAcum', label: 'Realizado acum.', align: 'r', render: (r) => brl(r.realizadoAcum) },
            { key: 'variacao', label: 'Variação R$', align: 'r', render: (r) => <span className={r.variacao > 0 ? 'neg' : 'pos-good'}>{brl(r.variacao)}</span> },
            { key: 'variacaoPct', label: 'Var. %', align: 'r', render: (r) => spct(r.variacaoPct) },
            { key: 'situacao', label: 'Situação', render: (r) => <Status s={r.situacao} /> },
            { key: 'variacaoPctMes', label: `Var. % ${refM}`, align: 'r', render: (r) => spct(r.variacaoPctMes) },
            { key: 'situacaoMes', label: `Situação ${refM}`, render: (r) => <Status s={r.situacaoMes} /> },
            { key: 'saldoAno', label: 'Saldo do ano', align: 'r', render: (r) => <span className={r.saldoAno < 0 ? 'neg' : ''}>{brl(r.saldoAno)}</span> },
            { key: 'consumidoAno', label: '% ano', align: 'r', render: (r) => pct(r.consumidoAno) },
            { key: 'projecaoAno', label: 'Projeção ano*', align: 'r', render: (r) => <span className="muted">{brl(r.projecaoAno)}</span> },
          ]} footer={{
            name: 'TOTAL', orcadoAcum: brl(t.orcadoAcum), realizadoAcum: brl(t.realizadoAcum), variacao: brl(t.variacao), variacaoPct: spct(t.variacaoPct),
            situacao: <Status s={t.situacao} />, variacaoPctMes: spct(t.variacaoPctMes), situacaoMes: <Status s={t.situacaoMes} />, saldoAno: brl(t.saldoAno), consumidoAno: pct(t.consumidoAno), projecaoAno: brl(p.projetadoAno),
          }} />
          <div className="muted small" style={{ marginTop: 8 }}>* Projeção é estimativa, não valor realizado. ✔ Dentro = até o orçado · ⚠ Atenção = acima até a tolerância ou consumo ≥ {pct(data.proximidade, 0)} · ✖ Acima = acima da tolerância.</div>
        </Card>
        <Card title="Mês a mês — soma de todos os hotéis">
          <MonthlyChart data={data.mensal.map((m) => ({ ...m, total: m.comDados ? m.realizado : null, budget: m.orcado }))} />
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="t">
              <thead><tr><th>Indicador</th>{data.mensal.map((m) => <th key={m.month} className="r">{m.label}</th>)}</tr></thead>
              <tbody>
                <tr><td>Orçado</td>{data.mensal.map((m) => <td key={m.month} className="r">{brl(m.orcado)}</td>)}</tr>
                <tr><td>Realizado</td>{data.mensal.map((m) => <td key={m.month} className="r">{m.comDados ? brl(m.realizado) : '—'}</td>)}</tr>
                <tr><td>Variação R$</td>{data.mensal.map((m) => <td key={m.month} className={`r ${m.variacao > 0 ? 'neg' : 'pos-good'}`}>{m.comDados ? brl(m.variacao) : '—'}</td>)}</tr>
                <tr><td>Variação %</td>{data.mensal.map((m) => <td key={m.month} className="r">{m.comDados ? spct(m.variacaoPct) : '—'}</td>)}</tr>
                <tr><td>Situação</td>{data.mensal.map((m) => <td key={m.month}>{m.comDados && <Status s={m.situacao} short />}</td>)}</tr>
                <tr><td>Var. % acumulada</td>{data.mensal.map((m) => <td key={m.month} className="r">{m.comDados ? spct(m.variacaoPctAcum) : '—'}</td>)}</tr>
              </tbody>
            </table>
          </div>
        </Card>
        {data.anual.length > 0 && <Card title="Comparativo anual">
          <Table rows={data.anual} rowKey={(r) => r.year} columns={[
            { key: 'year', label: 'Ano' },
            { key: 'orcado', label: 'Orçado', align: 'r', render: (r) => brl(r.orcado) },
            { key: 'realizado', label: 'Realizado', align: 'r', render: (r) => brl(r.realizado) },
            { key: 'saldo', label: 'Saldo', align: 'r', sortValue: (r) => r.orcado - r.realizado, render: (r) => brl(r.orcado - r.realizado) },
            { key: 'pct', label: '% consumido', align: 'r', sortValue: (r) => r.realizado / r.orcado, render: (r) => pct(r.realizado / r.orcado) },
          ]} />
        </Card>}
      </>}

      {tab === 'semaforo' && <Card title="Semáforo — variação % por hotel e mês" hint="verde = até o orçado · amarelo = acima, dentro da tolerância · vermelho = acima da tolerância">
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Hotel</th>{MONTHS.map((m) => <th key={m} className="r">{m}</th>)}<th className="r">Acumulado</th></tr></thead>
            <tbody>
              {data.porHotel.map((h) => (
                <tr key={h.code}><td>{h.name}</td>
                  {h.meses.map((m) => <td key={m.month}><div className={`cell-status ${m.comDados && m.orcado ? m.situacao : 'vazio'}`} title={`Orçado ${brl(m.orcado)} · Realizado ${brl(m.realizado)}`}>{m.comDados && m.orcado ? spct(m.variacaoPct, 0) : '—'}</div></td>)}
                  <td><div className={`cell-status ${h.situacao}`}>{spct(h.variacaoPct, 1)}</div></td>
                </tr>
              ))}
              <tr><td><b>TOTAL</b></td>{data.mensal.map((m) => <td key={m.month}><div className={`cell-status ${m.comDados && m.orcado ? m.situacao : 'vazio'}`}>{m.comDados && m.orcado ? spct(m.variacaoPct, 0) : '—'}</div></td>)}
                <td><div className={`cell-status ${t.situacao}`}>{spct(t.variacaoPct, 1)}</div></td></tr>
            </tbody>
          </table>
        </div>
      </Card>}

      {tab === 'projecao' && <Projection p={p} total={t} />}
      {tab === 'versoes' && <Versions data={data} canActivate={isAdmin(user)} reload={reload} />}
    </Layout>
  );
}

export function Projection({ p, total }) {
  return <>
    <Notice type="warn"><b>Valores projetados são estimativas</b>, não dados realizados. {p.descricao}</Notice>
    <div className="kpis">
      <Kpi label="Realizado no ano" value={brl(p.realizado)} foot="Dado real" />
      <Kpi label="Projeção para o restante do ano" value={brl(p.projetadoRestante)} foot={<span className="badge proj">PROJEÇÃO</span>} />
      <Kpi accent label="Fechamento anual projetado" value={brl(p.projetadoAno)} foot={<span className="badge proj">PROJEÇÃO</span>} />
      {total && <Kpi label="Orçado no ano" value={brl(total.orcadoAno)} foot={<>Saldo projetado: <b className={total.orcadoAno - p.projetadoAno < 0 ? 'neg' : ''}>{brl(total.orcadoAno - p.projetadoAno)}</b></>} />}
      {total && <Kpi label="Consumo projetado do orçamento" value={pct(total.orcadoAno ? p.projetadoAno / total.orcadoAno : null)} foot={<span className="badge proj">PROJEÇÃO</span>} />}
    </div>
    <Card title="Realizado e projetado por mês" hint="Barras hachuradas = projeção">
      <MonthlyChart data={p.meses.map((m) => ({ label: m.label, total: m.realizado || null, proj: m.projetado, budget: null }))} projKey="proj" showBudget={false} />
    </Card>
  </>;
}

function Versions({ data, canActivate, reload }) {
  const [diff, setDiff] = useState(null);
  const show = async (a, b) => setDiff({ rows: await api(`/budget/versions/diff?a=${a}&b=${b}`), a, b });
  const activate = async (id) => { if (window.confirm('Tornar esta versão do orçamento a vigente?')) { await api(`/budget/versions/${id}/activate`, { method: 'POST' }); reload(); } };
  const v = data.versions;
  return <Card title={`Versões do orçamento ${data.year}`} hint="Cada importação que altera o orçamento cria uma nova versão; as anteriores são preservadas.">
    <Table rows={v} columns={[
      { key: 'id', label: 'Versão', render: (r) => `#${r.id}` },
      { key: 'created_at', label: 'Data', render: (r) => dateTimeBR(r.created_at) },
      { key: 'usuario', label: 'Usuário', render: (r) => r.usuario || 'linha de comando' },
      { key: 'notes', label: 'Origem' },
      { key: 'total', label: 'Total', align: 'r', render: (r) => brl(r.total) },
      { key: 'is_current', label: 'Situação', render: (r) => (r.is_current ? <span className="badge verde">Vigente</span> : <span className="badge neutro">Anterior</span>) },
      { key: 'acoes', label: '', sort: false, render: (r) => {
        const i = v.indexOf(r);
        return <div style={{ display: 'flex', gap: 6 }}>
          {v[i + 1] && <button className="btn sm" onClick={() => show(v[i + 1].id, r.id)}>Alterações</button>}
          {canActivate && !r.is_current && <button className="btn sm" onClick={() => activate(r.id)}>Tornar vigente</button>}
        </div>;
      } },
    ]} />
    {diff && <div style={{ marginTop: 14 }}>
      <h3 style={{ fontSize: 14, marginBottom: 8 }}>Alterações da versão #{diff.a} para #{diff.b} ({diff.rows.length})</h3>
      <Table rows={diff.rows} rowKey={(r) => `${r.hotel_code}${r.month}`} columns={[
        { key: 'hotel_code', label: 'Hotel' }, { key: 'month', label: 'Mês', render: (r) => MONTHS[r.month - 1] },
        { key: 'antes', label: 'Antes', align: 'r', render: (r) => brl(r.antes) }, { key: 'depois', label: 'Depois', align: 'r', render: (r) => brl(r.depois) },
        { key: 'dif', label: 'Diferença', align: 'r', sortValue: (r) => (r.depois || 0) - (r.antes || 0), render: (r) => brl((r.depois || 0) - (r.antes || 0)) },
      ]} />
    </div>}
  </Card>;
}
