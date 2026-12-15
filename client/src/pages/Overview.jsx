import { useNavigate } from 'react-router-dom';
import { DollarSign, Target, PiggyBank, Gauge, CalendarDays, FileText } from 'lucide-react';
import Layout from '../components/Layout';
import { Card, Kpi, Loading, ErrorBox, Table, Notice, ShareBar } from '../components/ui';
import { BarList, MonthlyChart, Columns } from '../components/charts';
import { useApp, useFetch, qs, brl, pct, num, hotelColor } from '../lib';

export default function Overview() {
  const { filters, setFilters, meta } = useApp();
  const nav = useNavigate();
  const { data, loading, error } = useFetch(`/overview${qs(filters)}`);
  const k = data?.kpis;
  const totalGroups = data?.byGroup.reduce((s, g) => s + g.total, 0) || 0;
  return (
    <Layout sub={`Dados até ${meta.lastDate ? meta.lastDate.split('-').reverse().join('/') : '—'} · ${num(meta.totalEntries)} lançamentos no banco`}>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data && <>
        <div className="kpis">
          <Kpi accent icon={DollarSign} label="Total de custos" value={brl(k.total)} foot="Soma de R$ CUSTO (regra ENTRA/ABATE/NÃO ENTRA)" />
          <Kpi icon={Target} label="Orçamento" value={k.orcamentoAplicavel ? brl(k.orcamento) : 'n/a'} foot={k.orcamentoAplicavel ? 'Orçado no período e hotéis filtrados' : 'Orçamento é por hotel × mês; não se aplica a grupo/fornecedor/produto'} />
          <Kpi icon={PiggyBank} label="Saldo disponível" value={k.orcamentoAplicavel ? brl(k.saldo) : 'n/a'} tone={k.saldo < 0 ? 'neg' : ''} foot="Orçado − realizado" />
          <Kpi icon={Gauge} label="% consumido" value={k.orcamentoAplicavel ? pct(k.consumido) : 'n/a'} tone={k.consumido > 1 ? 'neg' : ''} foot={k.consumido > 1 ? 'Acima do orçado' : 'Do orçado no período'} />
          <Kpi icon={CalendarDays} label="Média mensal" value={brl(k.mediaMensal)} foot={`${k.meses} ${k.meses === 1 ? 'mês' : 'meses'} com lançamentos`} />
          <Kpi icon={FileText} label="Lançamentos" value={num(k.lancamentos)} foot={`${num(k.notas)} notas fiscais`} />
        </div>

        <Card title="Evolução mensal — realizado × orçado" hint="Valores em R$ CUSTO. O último mês pode estar parcial.">
          <MonthlyChart data={data.monthly} showBudget={k.orcamentoAplicavel} />
        </Card>

        <div className="grid g2">
          <Card title="Gastos por hotel" hint="Clique para analisar o hotel">
            <Columns height={430} data={data.byHotel} colorFn={(r) => hotelColor(r.code, meta.hotels)}
              onClick={(d) => { setFilters((f) => ({ ...f, hotel: '' })); nav(`/hoteis?h=${d.code}`); }} />
          </Card>
          <Card title="Gastos por grupo" hint="Clique para filtrar pelo grupo">
            <BarList data={data.byGroup} onClick={(d) => d.code !== '—' && setFilters((f) => ({ ...f, group: d.code, subgroup: '' }))} />
          </Card>
        </div>

        <div className="grid g3">
          <Card title="Ranking de despesas" hint="Subgrupos de maior custo">
            <Table rows={data.topSubgroups} rowKey={(r) => r.code || r.name} columns={[
              { key: 'name', label: 'Subgrupo', render: (r) => <><div>{r.name || 'Sem subgrupo'}</div><div className="muted small">{r.group_name}</div></> },
              { key: 'total', label: 'R$ custo', align: 'r', render: (r) => brl(r.total) },
            ]} />
          </Card>
          <Card title="Principais fornecedores" right={<button className="btn sm" onClick={() => nav('/fornecedores')}>Curva ABC</button>}>
            <Table rows={data.topSuppliers} rowKey={(r) => r.name} onRow={(r) => nav(`/fornecedores?s=${encodeURIComponent(r.name)}`)} columns={[
              { key: 'name', label: 'Fornecedor' },
              { key: 'total', label: 'R$ custo', align: 'r', render: (r) => <>{brl(r.total)}<ShareBar value={k.total ? r.total / k.total : 0} /></> },
            ]} />
          </Card>
          <Card title="Produtos de maior custo" right={<button className="btn sm" onClick={() => nav('/produtos')}>Ver todos</button>}>
            <Table rows={data.topProducts} onRow={(r) => nav(`/produtos?p=${r.id}`)} columns={[
              { key: 'item', label: 'Produto', render: (r) => <><div>{r.item}</div><div className="muted small">{num(r.qty)} {r.unit}</div></> },
              { key: 'total', label: 'R$ custo', align: 'r', render: (r) => brl(r.total) },
            ]} />
          </Card>
        </div>

        <Card title="Participação por grupo">
          <Table rows={data.byGroup} rowKey={(r) => r.code} columns={[
            { key: 'name', label: 'Grupo' },
            { key: 'n', label: 'Lançamentos', align: 'r', render: (r) => num(r.n) },
            { key: 'total', label: 'R$ custo', align: 'r', render: (r) => <span className={r.total < 0 ? 'neg' : ''}>{brl(r.total)}</span> },
            { key: 'share', label: '%', align: 'r', sortValue: (r) => r.total, render: (r) => pct(totalGroups ? r.total / totalGroups : 0) },
          ]} footer={{ name: 'Total', n: num(data.byGroup.reduce((s, g) => s + g.n, 0)), total: brl(totalGroups), share: '100,0%' }} />
          {data.byGroup.some((g) => g.total < 0) && <div style={{ marginTop: 10 }}><Notice>Valores negativos são abatimentos e devoluções preservados conforme a regra da planilha.</Notice></div>}
        </Card>
      </>}
    </Layout>
  );
}
