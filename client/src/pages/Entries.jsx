import { useState, Fragment } from 'react';
import { Download, Search } from 'lucide-react';
import Layout from '../components/Layout';
import { Card, Loading, ErrorBox, Pager, Drawer } from '../components/ui';
import { useApp, useFetch, qs, brl, num, dateBR, dateTimeBR, download } from '../lib';

const COLS = [
  ['emissao', 'Emissão'], ['nf', 'NF'], ['fornecedor', 'Fornecedor'], ['hotel', 'Hotel'], [null, 'Tipo'], [null, 'Grupo / subgrupo'],
  ['item', 'Produto'], [null, 'Qtd'], [null, 'R$/unt'], ['total', 'R$/total'], [null, 'Efeito'], ['cost', 'R$ custo'],
];

export default function Entries() {
  const { filters, meta } = useApp();
  const [form, setForm] = useState({ q: '', nf: '', tipo: '' });
  const [query, setQuery] = useState({ q: '', nf: '', tipo: '' });
  const [sort, setSort] = useState({ sort: 'emissao', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState(null);
  const params = { ...filters, ...query, ...sort };
  const { data, loading, error } = useFetch(`/entries${qs({ ...params, page })}`);
  const hn = (c) => meta.hotels.find((h) => h.code === c)?.name || c;
  const toggle = (k) => { if (!k) return; setSort((s) => ({ sort: k, dir: s.sort === k && s.dir === 'desc' ? 'asc' : 'desc' })); setPage(1); };
  return (
    <Layout actions={<button className="btn" onClick={() => download(`/entries/export${qs(params)}`)}><Download size={14} /> Exportar CSV</button>}>
      <form className="filters" onSubmit={(e) => { e.preventDefault(); setQuery(form); setPage(1); }}>
        <div className="field" style={{ flex: 1, minWidth: 240 }}><label>Busca (produto, fornecedor, CNPJ)</label>
          <input type="search" value={form.q} onChange={(e) => setForm({ ...form, q: e.target.value })} placeholder="Ex.: coca cola, Solmar…" /></div>
        <div className="field" style={{ width: 150 }}><label>Nota fiscal</label>
          <input type="search" value={form.nf} onChange={(e) => setForm({ ...form, nf: e.target.value })} placeholder="Nº da NF" /></div>
        <div className="field" style={{ width: 200 }}><label>Tipo de compra</label>
          <select value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })}><option value="">Todos</option>{meta.tipos.map((t) => <option key={t.name} value={t.name}>{t.name} ({t.effect})</option>)}</select></div>
        <button className="btn primary"><Search size={14} /> Buscar</button>
      </form>
      <Card title={data ? `${num(data.total)} lançamentos · ${brl(data.custo)} em R$ CUSTO` : 'Lançamentos'} hint="Clique em uma linha para ver os detalhes. A exportação respeita todos os filtros.">
        <ErrorBox error={error} />
        {loading && !data ? <Loading /> : data && <>
          <div className="table-wrap">
            <table className="t">
              <thead><tr>{COLS.map(([k, l]) => <th key={l} className={`${['R$/unt', 'R$/total', 'R$ custo', 'Qtd'].includes(l) ? 'r' : ''} ${k ? 'sortable' : ''}`} onClick={() => toggle(k)}>
                {l}{sort.sort === k ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>)}</tr></thead>
              <tbody>
                {data.rows.map((e) => (
                  <tr key={e.id} className="click" onClick={() => setSel(e.id)}>
                    <td>{dateBR(e.emissao)}</td><td>{e.nf}</td><td>{e.nome_fantasia}</td><td>{hn(e.hotel_code)}</td><td className="small">{e.tipo_compra}</td>
                    <td className="small">{e.group_name}<div className="muted">{e.subgroup_name}</div></td>
                    <td>{e.item}</td><td className="r">{num(e.qty)} {e.unit}</td><td className="r">{brl(e.unit_price)}</td><td className="r">{brl(e.total)}</td>
                    <td><span className={`badge ${e.effect === 'ENTRA' ? 'neutro' : e.effect === 'ABATE' ? 'vermelho' : 'amarelo'}`}>{e.effect}</span></td>
                    <td className={`r ${e.cost < 0 ? 'neg' : ''}`}><b>{brl(e.cost)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!data.rows.length && <div className="empty">Nenhum lançamento encontrado.</div>}
          <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>}
      </Card>
      {sel && <EntryDrawer id={sel} onClose={() => setSel(null)} />}
    </Layout>
  );
}

function EntryDrawer({ id, onClose }) {
  const { data, loading, error } = useFetch(`/entries/${id}`);
  const e = data?.entry;
  const rows = e && [
    ['Nota fiscal', e.nf], ['Emissão', dateBR(e.emissao)], ['Fornecedor', `${e.nome_fantasia} — ${e.razao_social}`], ['CNPJ emissor', e.supplier_cnpj],
    ['Hotel', `${e.hotel_name} (${e.hotel_code})`], ['CNPJ hotel', e.hotel_cnpj], ['Faturamento original', e.faturamento_orig], ['Tipo de compra', e.tipo_compra],
    ['Grupo', `${e.group_name || '—'} (${e.group_code || '—'})`], ['Subgrupo', `${e.subgroup_name || '—'} (${e.subgroup_code || '—'})`], ['Produto', e.item], ['Unidade', e.unit],
    ['Quantidade', num(e.qty)], ['R$/unt', brl(e.unit_price)], ['R$/total', e.total === null ? 'vazio' : brl(e.total)], ['Efeito no custo', e.effect], ['R$ CUSTO', brl(e.cost)],
    ['R$ CUSTO na planilha', e.sheet_cost === null ? '—' : brl(e.sheet_cost)], ['Origem / obs', e.origem_obs || '—'], ['Importado de', `${e.import_file} (importação #${e.import_id})`],
    ['Gravado em', dateTimeBR(e.created_at)], ['Atualizado em', dateTimeBR(e.updated_at)],
  ];
  return (
    <Drawer title={e ? `NF ${e.nf} · ${e.item}` : 'Lançamento'} onClose={onClose}>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : e && <>
        <Card title="Detalhes do lançamento"><dl className="kv">{rows.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v ?? '—'}</dd></Fragment>)}</dl></Card>
        <Card title="Rastreabilidade">
          {data.history.map((h, i) => <div key={i} className="small" style={{ padding: '3px 0' }}><b>{dateTimeBR(h.at)}</b> · {{ insert: 'Incluído', update: 'Atualizado', revert_insert: 'Removido por reversão', revert_update: 'Restaurado por reversão' }[h.action]} · importação #{h.import_id} ({h.filename}) · {h.usuario || 'linha de comando'}</div>)}
        </Card>
      </>}
    </Drawer>
  );
}
