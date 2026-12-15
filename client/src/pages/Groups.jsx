import { useState } from 'react';
import Layout from '../components/Layout';
import { Card, Loading, ErrorBox, Table, ShareBar, Notice } from '../components/ui';
import { BarList, MultiLine } from '../components/charts';
import { useApp, useFetch, qs, brl, pct, spct, num, SERIES } from '../lib';

export default function Groups() {
  const { filters, meta } = useApp();
  const { data, loading, error } = useFetch(`/groups${qs({ ...filters, subgroup: '' })}`);
  const [sel, setSel] = useState(null);
  return (
    <Layout filters={['year', 'period', 'hotel', 'supplier', 'product']}>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data && <>
        <div className="grid g-3-2">
          <Card title="Total por grupo" hint={data.comparison ? `Variação: ${data.comparison.atual} × ${data.comparison.anterior}. Clique em um grupo para ver os subgrupos.` : 'Clique em um grupo para ver os subgrupos.'}>
            <Table rows={data.list} rowKey={(r) => r.code} selected={sel} onRow={(r) => r.code !== '—' && setSel(r.code)} columns={[
              { key: 'name', label: 'Grupo' },
              { key: 'n', label: 'Lanç.', align: 'r', render: (r) => num(r.n) },
              { key: 'total', label: 'R$ custo', align: 'r', render: (r) => <span className={r.total < 0 ? 'neg' : ''}>{brl(r.total)}</span> },
              { key: 'share', label: 'Part.', align: 'r', render: (r) => <>{pct(r.share)}<ShareBar value={r.share} /></> },
              ...(data.comparison ? [{ key: 'variacao', label: `${data.comparison.atual} × ${data.comparison.anterior}`, align: 'r', render: (r) => <span className={r.variacao > 0 ? 'neg' : 'pos-good'}>{spct(r.variacao)}</span> }] : []),
            ]} footer={{ name: 'Total', total: brl(data.total), share: '100,0%' }} />
            {data.comparison && <div className="muted small" style={{ marginTop: 6 }}>O último mês pode estar parcial; use o filtro de período para comparar meses completos.</div>}
          </Card>
          <Card title="Ranking de despesas por grupo"><BarList data={data.list} onClick={(d) => d.code !== '—' && setSel(d.code)} /></Card>
        </div>
        <GroupEvolution data={data} meta={meta} />
        <Card title="Comparativo entre hotéis por grupo">
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Grupo</th>{meta.hotels.map((h) => <th key={h.code} className="r">{h.name}</th>)}</tr></thead>
              <tbody>{data.list.map((g) => (
                <tr key={g.code} className="click" onClick={() => g.code !== '—' && setSel(g.code)}><td>{g.name}</td>
                  {meta.hotels.map((h) => <td key={h.code} className="r">{brl(data.byHotel.find((x) => x.code === g.code && x.hotel_code === h.code)?.total || 0)}</td>)}
                </tr>))}
              </tbody>
            </table>
          </div>
        </Card>
        {sel && <GroupDetail code={sel} name={data.list.find((g) => g.code === sel)?.name} onClose={() => setSel(null)} />}
      </>}
    </Layout>
  );
}

function GroupEvolution({ data }) {
  const top = data.list.filter((g) => g.code !== '—').slice(0, 5);
  const labels = [...new Set(data.monthly.map((m) => m.label))];
  const rows = labels.map((l) => {
    const o = { label: l };
    for (const g of top) o[g.code] = data.monthly.find((m) => m.label === l && m.code === g.code)?.total ?? 0;
    return o;
  });
  return <Card title="Evolução mensal — 5 maiores grupos">
    <MultiLine data={rows} series={top.map((g, i) => ({ key: g.code, name: g.name, color: SERIES[i] }))} />
  </Card>;
}

function GroupDetail({ code, name, onClose }) {
  const { filters, meta } = useApp();
  const { data, loading, error } = useFetch(`/groups/${code}${qs({ ...filters, subgroup: '' })}`);
  const labels = data ? [...new Set(data.monthly.map((m) => m.label))] : [];
  const top = data ? data.subgroups.slice(0, 5) : [];
  return (
    <Card title={`Detalhamento: ${name}`} right={<button className="btn sm" onClick={onClose}>Fechar</button>}>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data && <div className="grid" style={{ gap: 16 }}>
        <div className="grid g2">
          <Table rows={data.subgroups} rowKey={(r) => r.code || r.name} columns={[
            { key: 'name', label: 'Subgrupo', render: (r) => r.name || 'Sem subgrupo' },
            { key: 'n', label: 'Lanç.', align: 'r', render: (r) => num(r.n) },
            { key: 'total', label: 'R$ custo', align: 'r', render: (r) => brl(r.total) },
            { key: 'share', label: 'Part.', align: 'r', render: (r) => <>{pct(r.share)}<ShareBar value={r.share} /></> },
          ]} footer={{ name: 'Total do grupo', total: brl(data.total) }} />
          <div>
            <h3 style={{ fontSize: 13.5, margin: '4px 0 8px' }}>Principais fornecedores do grupo</h3>
            <BarList data={data.topSuppliers} />
          </div>
        </div>
        <div>
          <h3 style={{ fontSize: 13.5, margin: '4px 0 8px' }}>Evolução mensal — 5 maiores subgrupos</h3>
          <MultiLine data={labels.map((l) => { const o = { label: l }; for (const s of top) o[s.code] = data.monthly.find((m) => m.label === l && m.code === s.code)?.total ?? 0; return o; })}
            series={top.map((s, i) => ({ key: s.code, name: s.name, color: SERIES[i] }))} />
        </div>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Subgrupo × hotel</th>{meta.hotels.map((h) => <th key={h.code} className="r">{h.name}</th>)}</tr></thead>
            <tbody>{data.subgroups.map((s) => (
              <tr key={s.code || s.name}><td>{s.name}</td>{meta.hotels.map((h) => <td key={h.code} className="r">{brl(data.byHotel.find((x) => x.code === s.code && x.hotel_code === h.code)?.total || 0)}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
        {data.subgroups.some((s) => s.total < 0) && <Notice>Subgrupos negativos (ex.: DEVOLUÇÃO) abatem o custo conforme a regra da planilha.</Notice>}
      </div>}
    </Card>
  );
}
