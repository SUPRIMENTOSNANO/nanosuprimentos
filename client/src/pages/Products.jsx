import { useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Filter } from 'lucide-react';
import Layout from '../components/Layout';
import { Card, Loading, ErrorBox, Table, Drawer, Kpi, Pager, Notice } from '../components/ui';
import { PriceLine } from '../components/charts';
import { useApp, useFetch, qs, brl, num, dateBR, spct } from '../lib';

export default function Products() {
  const { filters } = useApp();
  const [params, setParams] = useSearchParams();
  const sel = params.get('p');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('total');
  const [page, setPage] = useState(1);
  const { data, loading, error } = useFetch(`/products${qs({ ...filters, product: '', q: search, sort, page })}`);
  return (
    <Layout filters={['year', 'period', 'hotel', 'group', 'subgroup', 'supplier']}>
      <Card title="Produtos comprados" hint="Produto = mesma descrição (normalizada) e mesma unidade. Preço médio = Σ R$/TOTAL ÷ Σ QNT das compras com efeito ENTRA."
        right={<form onSubmit={(e) => { e.preventDefault(); setSearch(q); setPage(1); }} style={{ display: 'flex', gap: 6 }}>
          <input type="search" placeholder="Buscar produto" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>
            <option value="total">Maior custo</option><option value="qty">Maior quantidade</option><option value="n">Mais compras</option><option value="preco">Maior preço médio</option><option value="item">Nome</option>
          </select>
          <button className="btn">Buscar</button>
        </form>}>
        <ErrorBox error={error} />
        {loading && !data ? <Loading /> : data && <>
          <Table rows={data.rows} onRow={(r) => setParams({ p: r.id })} columns={[
            { key: 'item', label: 'Produto', sort: false, render: (r) => <><div>{r.item}</div><div className="muted small">{r.group_name} · {r.subgroup_name}</div></> },
            { key: 'unit', label: 'Un.', sort: false },
            { key: 'n', label: 'Compras', align: 'r', sort: false, render: (r) => num(r.n) },
            { key: 'qty', label: 'Quantidade', align: 'r', sort: false, render: (r) => num(r.qty) },
            { key: 'preco_medio', label: 'Preço médio', align: 'r', sort: false, render: (r) => brl(r.preco_medio) },
            { key: 'faixa', label: 'Mín – máx', align: 'r', sort: false, render: (r) => <span className="muted small">{brl(r.preco_min)} – {brl(r.preco_max)}</span> },
            { key: 'total', label: 'R$ custo', align: 'r', sort: false, render: (r) => brl(r.total) },
            { key: 'fornecedores', label: 'Forn.', align: 'r', sort: false },
            { key: 'hoteis', label: 'Hotéis', align: 'r', sort: false },
            { key: 'ultima', label: 'Última', sort: false, render: (r) => dateBR(r.ultima) },
          ]} />
          <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>}
      </Card>
      {sel && <ProductDrawer id={sel} onClose={() => setParams({})} />}
    </Layout>
  );
}

function ProductDrawer({ id, onClose }) {
  const { filters, setFilters, meta } = useApp();
  const nav = useNavigate();
  const { data, loading, error } = useFetch(`/products/${id}${qs({ ...filters, product: '' })}`);
  const hn = (c) => meta.hotels.find((h) => h.code === c)?.name || c;
  const k = data?.kpis;
  const first = data?.monthly[0]?.preco, last = data?.monthly[data.monthly.length - 1]?.preco;
  return (
    <Drawer title={data?.product.item || 'Produto'} sub={data ? `Unidade: ${data.product.unit || '—'}` : ''} onClose={onClose}
      actions={data && <button className="btn" onClick={() => { setFilters((f) => ({ ...f, product: String(id), productLabel: data.product.item })); nav('/lancamentos'); }}><Filter size={14} /> Ver lançamentos</button>}>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data && <>
        <div className="kpis">
          <Kpi accent label="R$ custo" value={brl(k.total)} foot={`${num(k.n)} compras`} />
          <Kpi label="Quantidade" value={`${num(k.qty)} ${data.product.unit}`} />
          <Kpi label="Preço médio" value={brl(k.precoMedio)} foot={`mín ${brl(k.precoMin)} · máx ${brl(k.precoMax)}`} />
          <Kpi label="Variação no período" value={first && last ? spct(last / first - 1) : '—'} foot="Preço médio do último mês vs. primeiro" />
        </div>
        {data.variants.length > 0 && <Notice>Existem compras com a mesma descrição em outra unidade ({data.variants.map((v) => `${v.unit || 'sem unidade'}: ${v.n}`).join(', ')}). Elas não entram nesta comparação de preço.</Notice>}
        <Card title="Evolução do preço médio unitário"><PriceLine data={data.monthly} /></Card>
        <div className="grid g2">
          <Card title="Fornecedores que vendem este produto">
            <Table rows={data.bySupplier} rowKey={(r) => r.name} columns={[
              { key: 'name', label: 'Fornecedor' },
              { key: 'preco', label: 'Preço médio', align: 'r', render: (r) => brl(r.preco) },
              { key: 'qty', label: 'Qtd', align: 'r', render: (r) => num(r.qty) },
              { key: 'ultima', label: 'Última', render: (r) => dateBR(r.ultima) },
            ]} />
          </Card>
          <Card title="Hotéis que compram este produto">
            <Table rows={data.byHotel} rowKey={(r) => r.hotel_code} columns={[
              { key: 'hotel_code', label: 'Hotel', render: (r) => hn(r.hotel_code) },
              { key: 'preco', label: 'Preço médio', align: 'r', render: (r) => brl(r.preco) },
              { key: 'qty', label: 'Qtd', align: 'r', render: (r) => num(r.qty) },
              { key: 'valor', label: 'Valor', align: 'r', render: (r) => brl(r.valor) },
            ]} />
          </Card>
        </div>
        <Card title="Histórico de compras" hint="300 mais recentes">
          <Table rows={data.purchases} maxHeight={380} columns={[
            { key: 'emissao', label: 'Emissão', render: (r) => dateBR(r.emissao) },
            { key: 'nf', label: 'NF' },
            { key: 'hotel_code', label: 'Hotel', render: (r) => hn(r.hotel_code) },
            { key: 'nome_fantasia', label: 'Fornecedor' },
            { key: 'qty', label: 'Qtd', align: 'r', render: (r) => num(r.qty) },
            { key: 'unit_price', label: 'R$/unt', align: 'r', render: (r) => brl(r.unit_price) },
            { key: 'cost', label: 'R$ custo', align: 'r', render: (r) => <span className={r.cost < 0 ? 'neg' : ''}>{brl(r.cost)}</span> },
          ]} />
        </Card>
      </>}
    </Drawer>
  );
}
