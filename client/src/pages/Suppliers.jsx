import { useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine } from 'recharts';
import Layout from '../components/Layout';
import { Card, Loading, ErrorBox, Table, Drawer, Kpi, ShareBar } from '../components/ui';
import { BarList, MonthlyChart } from '../components/charts';
import { useApp, useFetch, qs, brl, pct, num, dateBR, NAVY } from '../lib';

export default function Suppliers() {
  const { filters } = useApp();
  const [params, setParams] = useSearchParams();
  const sel = params.get('s');
  const [search, setSearch] = useState('');
  const [cls, setCls] = useState('');
  const { data, loading, error } = useFetch(`/suppliers${qs({ ...filters, supplier: '' })}`);
  const rows = (data?.list || []).filter((r) => (!cls || r.class === cls) && (!search || r.name.toUpperCase().includes(search.toUpperCase())));
  const positive = (data?.list || []).filter((r) => r.total > 0);
  return (
    <Layout filters={['year', 'period', 'hotel', 'group', 'subgroup', 'product']}>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data && <>
        <div className="kpis">
          {['A', 'B', 'C'].map((c) => (
            <Kpi key={c} label={<><span className={`badge ${c}`}>Classe {c}</span> {c === 'A' ? `até ${pct(data.limites.A, 0)} acumulado` : c === 'B' ? `até ${pct(data.limites.B, 0)}` : 'restante'}</>}
              value={`${num(data.summary[c].n)} fornecedores`} foot={brl(data.summary[c].total)} />
          ))}
          <Kpi label="Sem compra líquida positiva" value={num(data.summary['-'].n)} foot="Total ≤ 0 no filtro (classe “-”)" />
        </div>
        <Card title="Curva ABC" hint="% acumulado do total comprado, do maior para o menor fornecedor — mesma metodologia da aba CAD_FORNECEDORES">
          <ResponsiveContainer width="100%" height={250}>
            <LineChart data={positive.map((r, i) => ({ pos: i + 1, name: r.name, acum: r.cumulative * 100, cls: r.class }))} margin={{ left: 0, right: 16, top: 8 }}>
              <CartesianGrid vertical={false} stroke="#e7e7e7" />
              <XAxis dataKey="pos" stroke="#cfd6e0" tick={{ fill: '#666', fontSize: 11 }} label={{ value: 'Nº de fornecedores (ordenados pelo total)', fill: '#666', fontSize: 11, position: 'insideBottom', offset: -2 }} height={36} />
              <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} stroke="#cfd6e0" tick={{ fill: '#666', fontSize: 11 }} width={44} />
              <ReferenceLine y={data.limites.A * 100} stroke="#1b64be" strokeDasharray="4 3" label={{ value: `A ≤ ${pct(data.limites.A, 0)}`, fill: '#1b64be', fontSize: 11, position: 'right' }} />
              <ReferenceLine y={data.limites.B * 100} stroke="#84b9f3" strokeDasharray="4 3" label={{ value: `B ≤ ${pct(data.limites.B, 0)}`, fill: '#1e4a7a', fontSize: 11, position: 'right' }} />
              <Tooltip content={({ active, payload }) => active && payload?.length ? <div className="tt"><div className="tt-t">{payload[0].payload.pos}º · {payload[0].payload.name}</div>% acumulado: <b>{payload[0].value.toFixed(2).replace('.', ',')}%</b> · classe {payload[0].payload.cls}</div> : null} />
              <Line dataKey="acum" name="% acumulado" stroke={NAVY} strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </Card>
        <Card title="Ranking de fornecedores" right={<>
          <input type="search" placeholder="Buscar fornecedor" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select value={cls} onChange={(e) => setCls(e.target.value)}><option value="">Todas as classes</option><option>A</option><option>B</option><option>C</option><option value="-">-</option></select>
        </>}>
          <Table rows={rows} maxHeight={620} rowKey={(r) => r.name} onRow={(r) => setParams({ s: r.name })} initialSort={{ key: 'total', dir: 'desc' }} columns={[
            { key: 'rank', label: 'Rank', align: 'r', render: (r) => r.rank ?? '—' },
            { key: 'name', label: 'Fornecedor', render: (r) => <><div>{r.name}</div><div className="muted small">{r.cnpjs}</div></> },
            { key: 'total', label: 'Total comprado', align: 'r', render: (r) => <span className={r.total < 0 ? 'neg' : ''}>{brl(r.total)}</span> },
            { key: 'share', label: '% part.', align: 'r', render: (r) => pct(r.share, 2) },
            { key: 'cumulative', label: '% acum.', align: 'r', render: (r) => (r.rank ? pct(r.cumulative, 2) : '—') },
            { key: 'class', label: 'Classe', render: (r) => <span className={`badge ${r.class === '-' ? 'neutro' : r.class}`}>{r.class}</span> },
            { key: 'notas', label: 'Notas', align: 'r', render: (r) => num(r.notas) },
            { key: 'hoteis', label: 'Hotéis', align: 'r' },
            { key: 'ultima', label: 'Última compra', render: (r) => dateBR(r.ultima) },
          ]} />
        </Card>
        {sel && <SupplierDrawer name={sel} onClose={() => setParams({})} />}
      </>}
    </Layout>
  );
}

function SupplierDrawer({ name, onClose }) {
  const { filters, meta } = useApp();
  const nav = useNavigate();
  const { data, loading, error } = useFetch(`/suppliers/detail${qs({ ...filters, supplier: '', name })}`);
  const hn = (c) => meta.hotels.find((h) => h.code === c)?.name || c;
  return (
    <Drawer title={name} sub={data ? data.cnpjs.map((c) => `${c.razao_social} · ${c.cnpj}`).join(' | ') : ''} onClose={onClose}>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data && <>
        <div className="kpis">
          <Kpi accent label="Total comprado" value={brl(data.kpis.total)} />
          <Kpi label="Notas fiscais" value={num(data.kpis.notas)} foot={`${num(data.kpis.n)} itens`} />
          <Kpi label="Primeira compra" value={dateBR(data.kpis.primeira)} />
          <Kpi label="Última compra" value={dateBR(data.kpis.ultima)} />
        </div>
        <Card title="Evolução mensal"><MonthlyChart data={data.monthly} showBudget={false} height={220} /></Card>
        <div className="grid g2">
          <Card title="Por hotel">
            <Table rows={data.byHotel} rowKey={(r) => r.hotel_code} columns={[
              { key: 'hotel_code', label: 'Hotel', render: (r) => hn(r.hotel_code) },
              { key: 'n', label: 'Itens', align: 'r' },
              { key: 'total', label: 'Total', align: 'r', render: (r) => <>{brl(r.total)}<ShareBar value={data.kpis.total ? r.total / data.kpis.total : 0} /></> },
            ]} />
          </Card>
          <Card title="Por grupo"><BarList data={data.byGroup} maxLabel={26} /></Card>
        </div>
        <Card title="Produtos comprados deste fornecedor">
          <Table rows={data.products} maxHeight={360} onRow={(r) => nav(`/produtos?p=${r.id}`)} columns={[
            { key: 'item', label: 'Produto' },
            { key: 'qty', label: 'Qtd', align: 'r', render: (r) => `${num(r.qty)} ${r.unit}` },
            { key: 'preco_medio', label: 'Preço médio', align: 'r', render: (r) => brl(r.preco_medio) },
            { key: 'total', label: 'Total', align: 'r', render: (r) => brl(r.total) },
          ]} />
        </Card>
        <Card title="Histórico de notas" hint="200 mais recentes no filtro">
          <Table rows={data.notes} maxHeight={360} rowKey={(r) => `${r.supplier_cnpj}${r.nf}${r.hotel_code}${r.emissao}`} columns={[
            { key: 'emissao', label: 'Emissão', render: (r) => dateBR(r.emissao) },
            { key: 'nf', label: 'NF' },
            { key: 'hotel_code', label: 'Hotel', render: (r) => hn(r.hotel_code) },
            { key: 'itens', label: 'Itens', align: 'r' },
            { key: 'total', label: 'R$ custo', align: 'r', render: (r) => brl(r.total) },
          ]} />
        </Card>
      </>}
    </Drawer>
  );
}
