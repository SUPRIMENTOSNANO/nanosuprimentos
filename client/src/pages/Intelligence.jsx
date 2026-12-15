import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import Layout from '../components/Layout';
import { Card, Loading, ErrorBox, Priority, Notice, Tabs, Table, Kpi } from '../components/ui';
import { Projection } from './Budget';
import { useApp, useFetch, api, brl, spct, dateTimeBR, canEdit, STATIC } from '../lib';

const TYPE_LABEL = {
  orcamento: 'Orçamento', projecao: 'Projeção', crescimento_grupo: 'Grupo em alta', crescimento_subgrupo: 'Subgrupo em alta',
  fora_do_historico: 'Fora do histórico', aumento_preco: 'Aumento de preço', aumento_recorrente: 'Aumento recorrente',
  diferenca_preco_hoteis: 'Preço entre hotéis', variacao_fornecedores: 'Preço entre fornecedores', concentracao_fornecedor: 'Concentração', hotel_acima_media: 'Hotel acima da média',
};
const STATUS_LABEL = { novo: 'Novo', em_analise: 'Em análise', resolvido: 'Resolvido' };

export default function Intelligence() {
  const { filters, user, meta, setAlertCount } = useApp();
  const [tab, setTab] = useState('alertas');
  const [f, setF] = useState({ priority: '', status: '', type: '', hotel_code: '' });
  const alerts = useFetch(`/alerts?${new URLSearchParams(Object.entries(f).filter(([, v]) => v))}`);
  const intel = useFetch(`/intelligence?year=${filters.year || ''}`);
  const [busy, setBusy] = useState(false);
  const recalc = async () => { setBusy(true); try { await api('/alerts/recalculate', { method: 'POST' }); alerts.reload(); intel.reload(); } finally { setBusy(false); } };
  const counts = intel.data?.counts || [];
  const c = (p) => counts.filter((x) => x.priority === p && x.status !== 'resolvido').reduce((s, x) => s + x.n, 0);
  const afterChange = () => { alerts.reload(); intel.reload(); api('/alerts?status=novo').then((a) => setAlertCount(a.length)); };
  return (
    <Layout filters={['year']} actions={canEdit(user) && <button className="btn" onClick={recalc} disabled={busy}><RefreshCw size={14} /> Reanalisar dados</button>}>
      <Notice>As análises são calculadas automaticamente a cada importação, a partir dos dados reais. Os alertas apontam <b>variações observadas</b> e o que vale avaliar;
        não afirmam causas nem garantem economia (diferenças de especificação, qualidade, unidade e condições comerciais precisam ser conferidas).
        {STATIC && ' O status de tratamento (Novo / Em análise / Resolvido) fica salvo neste navegador.'}</Notice>
      <div className="kpis">
        <Kpi label="Prioridade alta" value={c('alta')} foot="Não resolvidos" tone={c('alta') ? 'neg' : ''} />
        <Kpi label="Prioridade média" value={c('media')} foot="Não resolvidos" />
        <Kpi label="Prioridade baixa" value={c('baixa')} foot="Não resolvidos" />
        <Kpi label="Resolvidos" value={counts.filter((x) => x.status === 'resolvido').reduce((s, x) => s + x.n, 0)} />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[['alertas', 'Central de alertas'], ['projecao', 'Projeção e previsibilidade'], ['tendencias', 'Tendência por grupo']]} />
      {tab === 'alertas' && <>
        <div className="filters">
          {[['priority', 'Prioridade', { alta: 'Alta', media: 'Média', baixa: 'Baixa' }], ['status', 'Status', STATUS_LABEL], ['type', 'Tipo', TYPE_LABEL],
            ['hotel_code', 'Hotel', Object.fromEntries(meta.hotels.map((h) => [h.code, h.name]))]].map(([k, l, opts]) => (
            <div className="field" key={k} style={{ width: 190 }}><label>{l}</label>
              <select value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}><option value="">Todos</option>{Object.entries(opts).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
            </div>
          ))}
        </div>
        <ErrorBox error={alerts.error} />
        {alerts.loading && !alerts.data ? <Loading /> : (alerts.data || []).length === 0 ? <Card><div className="empty">Nenhum alerta para os filtros.</div></Card>
          : alerts.data.map((a) => <AlertCard key={a.id} a={a} canEdit={canEdit(user)} onChange={afterChange} />)}
      </>}
      {tab === 'projecao' && (intel.loading && !intel.data ? <Loading /> : intel.data && <Projection p={intel.data.projecao} />)}
      {tab === 'tendencias' && (intel.loading && !intel.data ? <Loading /> : intel.data && <Card title="Tendência dos grupos — últimos 6 meses completos" hint="Inclinação da reta de tendência (regressão linear) sobre o custo mensal. Indicativo, não previsão.">
        <Table rows={intel.data.tendencias} rowKey={(r) => r.code} initialSort={{ key: 'inclinacaoMensal', dir: 'desc' }} columns={[
          { key: 'name', label: 'Grupo' },
          { key: 'media', label: 'Média mensal', align: 'r', render: (r) => brl(r.media) },
          { key: 'inclinacaoMensal', label: 'Variação/mês (tendência)', align: 'r', render: (r) => <span className={r.inclinacaoMensal > 0 ? 'neg' : 'pos-good'}>{brl(r.inclinacaoMensal)}</span> },
          { key: 'tendenciaPct', label: '% da média/mês', align: 'r', render: (r) => spct(r.tendenciaPct) },
          { key: 'serie', label: 'Meses usados', sort: false, render: (r) => <span className="muted small">{r.serie.map((s) => s.label).join(', ')}</span> },
        ]} />
      </Card>)}
    </Layout>
  );
}

function AlertCard({ a, canEdit: editable, onChange }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const events = useFetch(open ? `/alerts/${a.id}/events` : null, [open]);
  const set = async (status) => { await api(`/alerts/${a.id}/status`, { method: 'POST', body: { status, note } }); setNote(''); events.reload(); onChange(); };
  return (
    <div className={`card alert-card ${a.priority}`} style={{ padding: '14px 18px', opacity: a.status === 'resolvido' ? 0.7 : 1 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <Priority p={a.priority} />
        <span className="badge neutro">{TYPE_LABEL[a.type] || a.type}</span>
        <b style={{ fontSize: 14 }}>{a.title}</b>
        <span style={{ marginLeft: 'auto' }} className={`badge ${a.status === 'resolvido' ? 'verde' : a.status === 'em_analise' ? 'amarelo' : 'baixa'}`}>{STATUS_LABEL[a.status]}</span>
      </div>
      <dl className="alert-grid">
        <dt>1. Identificado</dt><dd>{a.finding}</dd>
        <dt>2. Hotel</dt><dd>{a.hotel_name || 'Rede (todos os hotéis)'}</dd>
        <dt>3. Relacionado a</dt><dd>{a.ref_type}: {a.ref_label}</dd>
        <dt>4. Variação</dt><dd>{a.variation}</dd>
        <dt>5. Período comparado</dt><dd>{a.period}</dd>
        <dt>6. Ação a avaliar</dt><dd>{a.action}</dd>
      </dl>
      <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="muted small">Identificado em {dateTimeBR(a.first_detected_at)} · última análise {dateTimeBR(a.last_detected_at)}{!a.active && ' · condição não detectada na última análise'}</span>
        <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => setOpen(!open)}>{open ? 'Ocultar tratamento' : 'Tratamento'}</button>
      </div>
      {open && <div style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
        {editable && <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
          <input type="text" style={{ flex: 1, minWidth: 220 }} placeholder="Anotação (opcional): o que foi verificado, decisão tomada…" value={note} onChange={(e) => setNote(e.target.value)} />
          {a.status !== 'novo' && <button className="btn sm" onClick={() => set('novo')}>Reabrir</button>}
          {a.status !== 'em_analise' && <button className="btn sm" onClick={() => set('em_analise')}>Em análise</button>}
          {a.status !== 'resolvido' && <button className="btn sm primary" onClick={() => set('resolvido')}>Resolvido</button>}
        </div>}
        {(events.data || []).length === 0 ? <div className="muted small">Sem histórico de tratamento.</div> :
          events.data.map((e) => <div key={e.id} className="small" style={{ padding: '4px 0' }}>
            <b>{dateTimeBR(e.at)}</b> · {e.usuario}: {STATUS_LABEL[e.from_status]} → {STATUS_LABEL[e.to_status]}{e.note && ` — ${e.note}`}
          </div>)}
      </div>}
    </div>
  );
}
