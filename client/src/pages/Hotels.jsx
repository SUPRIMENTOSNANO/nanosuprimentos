import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { DollarSign, Target, CalendarRange, PiggyBank, Gauge, FileText } from 'lucide-react';
import Layout from '../components/Layout';
import { Card, Kpi, Loading, ErrorBox, Table, Tabs, Notice } from '../components/ui';
import { BarList, MonthlyChart, Columns } from '../components/charts';
import { useApp, useFetch, qs, brl, pct, num, spct, hotelColor } from '../lib';

export default function Hotels() {
  const { meta, filters } = useApp();
  const [params, setParams] = useSearchParams();
  const code = params.get('h') || meta.hotels[0]?.code;
  const [tab, setTab] = useState('hotel');
  const f = { ...filters, hotel: '' };
  return (
    <Layout filters={['year', 'period', 'group', 'subgroup', 'supplier', 'product']}
      actions={<div className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <label style={{ margin: 0 }}>Hotel</label>
        <select value={code} onChange={(e) => setParams({ h: e.target.value })}>
          {meta.hotels.map((h) => <option key={h.code} value={h.code}>{h.name}</option>)}
        </select>
      </div>}>
      <Tabs value={tab} onChange={setTab} tabs={[['hotel', 'Hotel selecionado'], ['compare', 'Comparativo entre hotéis'], ['precos', 'Preços entre hotéis']]} />
      {tab === 'hotel' && <HotelView code={code} f={f} />}
      {tab === 'compare' && <Compare f={f} />}
      {tab === 'precos' && <PriceCompare f={f} />}
    </Layout>
  );
}

function HotelView({ code, f }) {
  const nav = useNavigate();
  const { data, loading, error } = useFetch(code ? `/hotels/${code}${qs(f)}` : null);
  if (error) return <ErrorBox error={error} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const k = data.kpis;
  return <>
    <div className="kpis">
      <Kpi accent icon={DollarSign} label="Total de custos" value={brl(k.total)} foot={data.hotel.name} />
      <Kpi icon={Target} label="Orçamento anual" value={brl(k.orcamentoAnual)} foot={`Saldo do ano: ${brl(k.saldoAnual)}`} />
      <Kpi icon={CalendarRange} label="Orçamento mensal (média)" value={brl(k.orcamentoMensal)} foot="Orçado anual ÷ 12" />
      <Kpi icon={PiggyBank} label="Saldo no período" value={k.orcamentoPeriodo === null ? 'n/a' : brl(k.saldo)} tone={k.saldo < 0 ? 'neg' : ''} foot={k.orcamentoPeriodo === null ? 'Filtro de grupo/fornecedor ativo' : `Orçado no período: ${brl(k.orcamentoPeriodo)}`} />
      <Kpi icon={Gauge} label="% consumido" value={pct(k.consumido)} tone={k.consumido > 1 ? 'neg' : ''} foot="Do orçado no período" />
      <Kpi icon={FileText} label="Lançamentos" value={num(k.lancamentos)} foot={`Média mensal ${brl(k.mediaMensal)}`} />
    </div>
    <Card title={`Evolução mensal — ${data.hotel.name}`}><MonthlyChart data={data.monthly} showBudget={k.orcamentoPeriodo !== null} /></Card>
    <div className="grid g2">
      <Card title="Gastos por grupo"><BarList data={data.byGroup} /></Card>
      <Card title="Gastos por fornecedor" hint="15 maiores">
        <BarList data={data.bySupplier} onClick={(d) => nav(`/fornecedores?s=${encodeURIComponent(d.fullName)}`)} />
      </Card>
    </div>
    <div className="grid g2">
      <Card title="Gastos por subgrupo" hint="25 maiores">
        <Table rows={data.bySubgroup} maxHeight={420} rowKey={(r) => r.code || r.name} columns={[
          { key: 'name', label: 'Subgrupo', render: (r) => <><div>{r.name || 'Sem subgrupo'}</div><div className="muted small">{r.group_name}</div></> },
          { key: 'n', label: 'Lanç.', align: 'r', render: (r) => num(r.n) },
          { key: 'total', label: 'R$ custo', align: 'r', render: (r) => brl(r.total) },
        ]} />
      </Card>
      <Card title="Produtos com maiores custos">
        <Table rows={data.topProducts} maxHeight={420} onRow={(r) => nav(`/produtos?p=${r.id}`)} columns={[
          { key: 'item', label: 'Produto' },
          { key: 'qty', label: 'Qtd', align: 'r', render: (r) => `${num(r.qty)} ${r.unit}` },
          { key: 'total', label: 'R$ custo', align: 'r', render: (r) => brl(r.total) },
        ]} />
      </Card>
    </div>
  </>;
}

function Compare({ f }) {
  const { meta } = useApp();
  const { data, loading, error } = useFetch(`/hotels/compare${qs(f)}`);
  if (error) return <ErrorBox error={error} />;
  if (loading && !data) return <Loading />;
  const hotels = data.hotels;
  const groups = [...new Map(data.matrix.map((m) => [m.group_code, m.group_name])).entries()].sort();
  const cell = (g, h) => data.matrix.find((m) => m.group_code === g && m.hotel_code === h)?.total || 0;
  const tot = hotels.reduce((s, h) => s + h.total, 0);
  return <>
    <div className="grid g2">
      <Card title="Total por hotel"><Columns data={hotels} colorFn={(r) => hotelColor(r.code, meta.hotels)} /></Card>
      <Card title="Indicadores por hotel">
        <Table rows={hotels} rowKey={(r) => r.code} columns={[
          { key: 'name', label: 'Hotel', render: (r) => <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><span className="dot" style={{ background: hotelColor(r.code, meta.hotels) }} />{r.name}</span> },
          { key: 'total', label: 'Total', align: 'r', render: (r) => brl(r.total) },
          { key: 'share', label: '% rede', align: 'r', sortValue: (r) => r.total, render: (r) => pct(tot ? r.total / tot : 0) },
          { key: 'mediaMensal', label: 'Média mensal', align: 'r', render: (r) => brl(r.mediaMensal) },
          { key: 'orcamento', label: 'Orçado', align: 'r', render: (r) => (r.orcamento === null ? 'n/a' : brl(r.orcamento)) },
          { key: 'cons', label: '% consumido', align: 'r', sortValue: (r) => (r.orcamento ? r.total / r.orcamento : null), render: (r) => (r.orcamento ? pct(r.total / r.orcamento) : '—') },
        ]} />
      </Card>
    </div>
    <Card title="Grupo × hotel" hint="R$ custo e participação do grupo no custo de cada hotel">
      <div className="table-wrap">
        <table className="t">
          <thead><tr><th>Grupo</th>{hotels.map((h) => <th key={h.code} className="r">{h.name}</th>)}</tr></thead>
          <tbody>
            {groups.map(([g, name]) => (
              <tr key={g}><td>{name || 'NÃO CLASSIFICADO'}</td>
                {hotels.map((h) => { const v = cell(g, h.code); return <td key={h.code} className="r">{brl(v)}<div className="muted small">{pct(h.total ? v / h.total : 0)}</div></td>; })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 10 }}><Notice>Hotéis têm portes e ocupações diferentes; o sistema não tem dados de ocupação, então compare principalmente a participação (%) de cada grupo.</Notice></div>
    </Card>
  </>;
}

function PriceCompare({ f }) {
  const nav = useNavigate();
  const { meta } = useApp();
  const [min, setMin] = useState(meta.settings.alerta_diferenca_hoteis);
  const { data, loading, error } = useFetch(`/price-compare${qs({ ...f, min })}`);
  const hn = (c) => meta.hotels.find((h) => h.code === c)?.name || c;
  return <>
    <Notice type="warn">Só são comparadas compras com a <b>mesma descrição de produto e a mesma unidade</b>, com efeito ENTRA. A diferença observada não é economia garantida:
      confira especificação, marca, qualidade, quantidade comprada e condições comerciais antes de concluir.</Notice>
    <Card title="Mesmo produto, preços diferentes entre hotéis" right={<>
      <span className="muted small">Diferença mínima</span>
      <select value={min} onChange={(e) => setMin(e.target.value)}>{[0.1, 0.2, 0.3, 0.5, 1].map((v) => <option key={v} value={v}>{pct(v, 0)}</option>)}</select>
    </>}>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : <Table rows={data || []} rowKey={(r) => r.product_id} onRow={(r) => nav(`/produtos?p=${r.product_id}`)} columns={[
        { key: 'item', label: 'Produto', render: (r) => <><div>{r.item}</div><div className="muted small">Unidade: {r.unit} · {r.hotels.length} hotéis</div></> },
        { key: 'menor', label: 'Menor preço médio', align: 'r', sortValue: (r) => r.menor.preco, render: (r) => <>{brl(r.menor.preco)}<div className="muted small">{hn(r.menor.hotel_code)}</div></> },
        { key: 'maior', label: 'Maior preço médio', align: 'r', sortValue: (r) => r.maior.preco, render: (r) => <>{brl(r.maior.preco)}<div className="muted small">{hn(r.maior.hotel_code)} · {num(r.maior.qty)} {r.unit}</div></> },
        { key: 'diferencaPct', label: 'Diferença', align: 'r', render: (r) => <span className="neg">{spct(r.diferencaPct)}</span> },
        { key: 'diferencaObservada', label: 'Diferença observada (R$)', align: 'r', render: (r) => brl(r.diferencaObservada) },
      ]} />}
    </Card>
  </>;
}
