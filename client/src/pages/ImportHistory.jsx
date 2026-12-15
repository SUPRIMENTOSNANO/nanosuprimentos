import { useState } from 'react';
import { Undo2 } from 'lucide-react';
import Layout from '../components/Layout';
import { Card, Loading, ErrorBox, Table, Drawer, Notice } from '../components/ui';
import { PreviewView } from './Import';
import { useApp, useFetch, api, num, dateBR, dateTimeBR, isAdmin } from '../lib';

const ST = { previa: ['neutro', 'Prévia'], importada: ['verde', 'Importada'], revertida: ['amarelo', 'Revertida'], falhou: ['vermelho', 'Falhou'], descartada: ['neutro', 'Descartada'] };

export default function ImportHistory() {
  const { data, loading, error, reload } = useFetch('/imports');
  const [sel, setSel] = useState(null);
  return (
    <Layout filters={false}>
      <ErrorBox error={error} />
      <Card title="Importações realizadas" hint="Clique para ver a validação e o resultado de cada importação">
        {loading && !data ? <Loading /> : <Table rows={data || []} onRow={(r) => setSel(r.id)} columns={[
          { key: 'id', label: '#', align: 'r' },
          { key: 'filename', label: 'Arquivo' },
          { key: 'created_at', label: 'Data e horário', render: (r) => dateTimeBR(r.committed_at || r.created_at) },
          { key: 'usuario', label: 'Usuário', render: (r) => r.usuario || 'linha de comando' },
          { key: 'period', label: 'Período importado', sortValue: (r) => r.period_start, render: (r) => `${dateBR(r.period_start)} a ${dateBR(r.period_end)}` },
          { key: 'rows_in_file', label: 'Linhas', align: 'r', render: (r) => num(r.rows_in_file) },
          { key: 'inserted', label: 'Importados', align: 'r', render: (r) => num(r.inserted) },
          { key: 'updated', label: 'Atualizados', align: 'r', render: (r) => num(r.updated) },
          { key: 'ignored', label: 'Ignorados', align: 'r', render: (r) => num(r.ignored) },
          { key: 'errors', label: 'Erros', align: 'r', render: (r) => <span className={r.errors ? 'neg' : ''}>{num(r.errors)}</span> },
          { key: 'status', label: 'Status', render: (r) => <span className={`badge ${ST[r.status][0]}`}>{ST[r.status][1]}</span> },
        ]} />}
      </Card>
      {sel && <ImportDrawer id={sel} onClose={() => setSel(null)} onChanged={reload} />}
    </Layout>
  );
}

function ImportDrawer({ id, onClose, onChanged }) {
  const { user, refreshMeta } = useApp();
  const { data, loading, error, reload } = useFetch(`/imports/${id}`);
  const [msg, setMsg] = useState(null);
  const revert = async () => {
    if (!window.confirm('Reverter esta importação? Os lançamentos incluídos por ela serão removidos e os atualizados voltam ao valor anterior. Um backup é feito antes.')) return;
    try { const r = await api(`/imports/${id}/revert`, { method: 'POST' }); setMsg({ type: 'ok', text: `Revertida: ${r.removidos} removidos, ${r.restaurados} restaurados, ${r.versoesOrcamentoRemovidas} versões de orçamento removidas. Backup: ${r.backup}` }); reload(); onChanged(); refreshMeta(); }
    catch (e) { setMsg({ type: 'error', text: e.message }); }
  };
  const i = data?.import;
  return (
    <Drawer title={i ? `Importação #${i.id} · ${i.filename}` : 'Importação'} sub={i && `${ST[i.status][1]} · ${i.usuario || 'linha de comando'} · ${dateTimeBR(i.committed_at || i.created_at)}`} onClose={onClose}
      actions={i && i.status === 'importada' && isAdmin(user) && <button className="btn danger" disabled={!data.revert?.safe} onClick={revert}><Undo2 size={14} /> Reverter</button>}>
      <ErrorBox error={error} />
      {msg && <Notice type={msg.type}>{msg.text}</Notice>}
      {loading && !data ? <Loading /> : data && <>
        {data.revert && !data.revert.safe && <Notice type="warn">Reversão indisponível: {data.revert.conflicts} lançamentos desta importação foram alterados por importações posteriores{data.revert.laterBudget ? ' e há versão de orçamento posterior' : ''}. Reverta primeiro as mais recentes.</Notice>}
        {data.revert?.safe && <Notice>Reversão segura: remove apenas o que esta importação incluiu ou alterou, sem afetar outras importações. Atenção: se uma importação posterior trouxe as mesmas linhas, elas foram ignoradas lá como já existentes e deixarão de existir; reimporte o arquivo mais recente depois de reverter.</Notice>}
        {data.summary.resultado && <Card title="Resultado">
          <div className="stat-row">
            {[['Importados', 'importados'], ['Atualizados', 'atualizados'], ['Ignorados', 'ignorados'], ['Com erro', 'erros'], ['Revisão importada', 'revisaoImportados'], ['Alterações de orçamento', 'orcamentoAlteracoes']].map(([l, k]) =>
              <div className="stat" key={k}><span>{l}</span><b>{num(data.summary.resultado[k])}</b></div>)}
          </div>
          {i.justification && <div className="small" style={{ marginTop: 8 }}>Justificativa das atualizações: {i.justification}</div>}
          <div className="small muted" style={{ marginTop: 8 }}>Registro de alterações: {data.actions.map((a) => `${a.action}: ${num(a.n)}`).join(' · ') || 'nenhuma'}</div>
        </Card>}
        {i.error_message && <Notice type="error">{i.error_message}</Notice>}
        {data.summary.totais && <PreviewView s={data.summary} readOnly />}
      </>}
    </Drawer>
  );
}
