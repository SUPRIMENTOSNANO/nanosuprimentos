import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import Layout from '../components/Layout';
import { Card, Notice, Table } from '../components/ui';
import { useApp, num, brl, dateBR, dateTimeBR } from '../lib';
import { reload } from '../static/api';

export default function DataSource() {
  const { meta, refreshMeta } = useApp();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const info = meta.fonte;
  const doReload = async () => {
    setError('');
    try { await reload(setBusy); await refreshMeta(); } catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const ok = info && info.conferencia.registros !== null && info.conferencia.registros === info.linhas;
  return (
    <Layout filters={false} sub="Os dados vêm da planilha do Google. Para atualizar, altere a planilha e clique em Recarregar."
      actions={<button className="btn primary" onClick={doReload} disabled={!!busy}><RefreshCw size={14} /> {busy || 'Recarregar da planilha'}</button>}>
      {error && <Notice type="error">{error}</Notice>}
      {info && <>
        <Card title="Dados carregados">
          <div className="stat-row">
            <div className="stat"><span>Planilha</span><b style={{ fontSize: 15 }}>{info.arquivo}</b></div>
            <div className="stat"><span>Carregado em</span><b style={{ fontSize: 15 }}>{dateTimeBR(info.lidoEm.replace('T', ' '))}</b></div>
            <div className="stat"><span>Linhas na BASE</span><b>{num(info.linhas)}</b></div>
            <div className="stat"><span>Lançamentos válidos</span><b>{num(info.validas)}</b></div>
            <div className="stat"><span>Linhas com erro</span><b style={{ color: info.erros ? 'var(--bad-text)' : undefined }}>{num(info.erros)}</b></div>
            <div className="stat"><span>Período</span><b style={{ fontSize: 15 }}>{dateBR(info.periodo.inicio)} a {dateBR(info.periodo.fim)}</b></div>
            <div className="stat"><span>Linhas de orçamento</span><b>{num(info.budgetLines)}</b></div>
          </div>
          {info.conferencia.registros !== null && <div style={{ marginTop: 10 }}>
            <Notice type={ok ? 'ok' : 'warn'}>Conferência com a aba PARAMETROS: a planilha informa {num(info.conferencia.registros)} registros e {brl(info.conferencia.total)}.
              O sistema leu {num(info.linhas)} linhas. {!ok && 'Se a aba PARAMETROS não recalcula no Google Sheets, esta diferença pode ser só dela.'}</Notice>
          </div>}
        </Card>
        {Object.keys(info.avisos).length > 0 && <Card title="Avisos (as linhas entram nos cálculos)">
          {Object.entries(info.avisos).map(([k, v]) => <div key={k} className="small">• {k}: <b>{num(v)}</b></div>)}
        </Card>}
        {info.erros > 0 && <Card title="Linhas com erro (não entram nos cálculos)" hint="Corrija na planilha e recarregue">
          <Table rows={info.amostraErros} rowKey={(r) => r.linha} maxHeight={400} columns={[
            { key: 'linha', label: 'Linha', align: 'r' }, { key: 'nf', label: 'NF' }, { key: 'emissao', label: 'Emissão', render: (r) => dateBR(r.emissao) },
            { key: 'fornecedor', label: 'Fornecedor' }, { key: 'item', label: 'Produto' }, { key: 'total', label: 'R$/total', align: 'r', render: (r) => brl(r.total) },
            { key: 'erros', label: 'Erro', sort: false, render: (r) => <span className="small">{r.erros.join(' · ')}</span> },
          ]} />
        </Card>}
      </>}
      <Card title="Como atualizar os dados">
        <ol className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
          <li>Abra a planilha <b>Relatorio Geral</b> no Google Sheets.</li>
          <li>Atualize as abas <b>BASE</b> (lançamentos), <b>ORCAMENTO</b> e <b>CADASTROS</b> — mantenha os mesmos títulos de coluna. Para trazer um relatório novo do Excel: na aba BASE, <i>Arquivo → Importar → Fazer upload → Substituir a planilha atual</i>, escolhendo a aba BASE do arquivo.</li>
          <li>Volte aqui e clique em <b>Recarregar da planilha</b>. Todos os painéis e alertas são recalculados.</li>
        </ol>
        <div className="muted small" style={{ marginTop: 8 }}>A planilha é a fonte única: lançamentos repetidos ou apagados nela aparecem assim no painel. O histórico é o que estiver na aba BASE.</div>
      </Card>
    </Layout>
  );
}
