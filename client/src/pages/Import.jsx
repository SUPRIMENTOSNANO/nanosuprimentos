import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { UploadCloud, FileSpreadsheet, CheckCircle2 } from 'lucide-react';
import Layout from '../components/Layout';
import { Card, Notice, Table, Tabs } from '../components/ui';
import { useApp, api, brl, num, dateBR, MONTHS, canEdit } from '../lib';

const STEPS = ['Upload', 'Leitura', 'Validação', 'Prévia', 'Confirmação', 'Atualização', 'Resultado'];

export default function ImportPage() {
  const { user, refreshMeta } = useApp();
  const nav = useNavigate();
  const [file, setFile] = useState(null);
  const [step, setStep] = useState(0);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const [opts, setOpts] = useState({ applyUpdates: false, includeReview: false, updateBudget: true, justification: '' });
  const input = useRef();

  if (!canEdit(user)) return <Layout filters={false}><Notice type="warn">Seu perfil é somente leitura. Peça a um gestor ou administrador para importar planilhas.</Notice></Layout>;

  const pick = (f) => {
    if (!f) return;
    if (!/\.(xlsx|xlsm)$/i.test(f.name)) { setError('Selecione um arquivo .xlsx ou .xlsm'); return; }
    setFile(f); setError(''); setPreview(null); setResult(null); setStep(0);
  };
  const send = async () => {
    setError(''); setStep(1);
    const fd = new FormData();
    fd.append('file', file);
    try {
      const t = setTimeout(() => setStep(2), 800);
      const r = await api('/imports/preview', { method: 'POST', body: fd });
      clearTimeout(t);
      setPreview(r); setStep(3);
      setOpts((o) => ({ ...o, updateBudget: !!r.summary.orcamento?.alteracoes }));
    } catch (e) { setError(e.message); setStep(0); }
  };
  const confirm = async () => {
    setError(''); setStep(5);
    try {
      const r = await api(`/imports/${preview.importId}/commit`, { method: 'POST', body: opts });
      setResult(r); setStep(6);
      refreshMeta();
    } catch (e) { setError(e.message); setStep(3); }
  };
  const discard = async () => { await api(`/imports/${preview.importId}/discard`, { method: 'POST' }).catch(() => {}); setPreview(null); setFile(null); setStep(0); };
  const s = preview?.summary;
  const blocked = s && (s.estrutura.erros.length > 0 || (s.totais.novos + (opts.includeReview ? s.totais.revisao : 0) + (opts.applyUpdates ? s.totais.alterados : 0) === 0 && !(opts.updateBudget && s.orcamento?.alteracoes)));

  return (
    <Layout filters={false} sub="Envie a planilha Relatório Geral atualizada. Nada é gravado antes da sua confirmação.">
      <div className="steps">{STEPS.map((t, i) => <div key={t} className={`step ${i === step ? 'on' : i < step ? 'done' : ''}`}><span className="n">{i < step ? '✓' : i + 1}</span>{t}</div>)}</div>
      {error && <Notice type="error">{error}</Notice>}

      {!preview && !result && <Card title="1. Selecione a planilha" hint="Formatos aceitos: .xlsx e .xlsm (as macros não são executadas). Abas lidas: BASE, ORCAMENTO, CADASTROS, PARAMETROS, PAINEL ORÇAMENTO, REVISÃO.">
        <div className={`dropzone ${over ? 'over' : ''}`} onClick={() => input.current.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0]); }}>
          <UploadCloud size={36} color="#1e4a7a" />
          <div style={{ marginTop: 8, fontWeight: 600 }}>{file ? file.name : 'Arraste a planilha aqui ou clique para escolher'}</div>
          {file && <div className="muted small">{(file.size / 1024 / 1024).toFixed(1)} MB</div>}
          <input ref={input} type="file" accept=".xlsx,.xlsm" hidden onChange={(e) => pick(e.target.files[0])} />
        </div>
        <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
          <button className="btn primary" disabled={!file || step > 0} onClick={send}><FileSpreadsheet size={15} /> {step > 0 ? 'Lendo e validando…' : 'Ler e validar planilha'}</button>
        </div>
      </Card>}

      {preview && !result && <PreviewView s={s} opts={opts} setOpts={setOpts} />}
      {preview && !result && <Card title="5. Confirmação">
        {s.arquivoJaImportado && <div style={{ marginBottom: 10 }}><Notice type="warn">Este mesmo arquivo já foi importado (importação #{s.arquivoJaImportado.importacao}). Os registros existentes serão ignorados.</Notice></div>}
        <div style={{ display: 'grid', gap: 10 }}>
          <label><input type="checkbox" checked={opts.updateBudget} disabled={!s.orcamento?.alteracoes} onChange={(e) => setOpts({ ...opts, updateBudget: e.target.checked })} /> Atualizar o orçamento ({num(s.orcamento?.alteracoes || 0)} alterações; a versão atual fica guardada)</label>
          <label><input type="checkbox" checked={opts.applyUpdates} disabled={!s.totais.alterados} onChange={(e) => setOpts({ ...opts, applyUpdates: e.target.checked })} /> Atualizar {num(s.totais.alterados)} registros já existentes que vieram diferentes</label>
          {opts.applyUpdates && <textarea rows={2} placeholder="Justificativa obrigatória (ex.: reclassificação de grupos feita na planilha)" value={opts.justification} onChange={(e) => setOpts({ ...opts, justification: e.target.value })} />}
          <label><input type="checkbox" checked={opts.includeReview} disabled={!s.totais.revisao} onChange={(e) => setOpts({ ...opts, includeReview: e.target.checked })} /> Importar também {num(s.totais.revisao)} registros marcados para revisão manual (conferi e não são duplicados)</label>
        </div>
        <div style={{ marginTop: 14, display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn" onClick={discard}>Descartar</button>
          <button className="btn primary" disabled={blocked || step === 5 || (opts.applyUpdates && !opts.justification.trim())} onClick={confirm}>
            <CheckCircle2 size={15} /> {step === 5 ? 'Importando…' : `Confirmar importação (${num(s.totais.novos + (opts.includeReview ? s.totais.revisao : 0))} novos)`}
          </button>
        </div>
        {blocked && <div className="muted small" style={{ marginTop: 6, textAlign: 'right' }}>Nada novo para importar com as opções escolhidas.</div>}
      </Card>}

      {result && <Card title="7. Relatório de importação">
        <Notice type="ok">Importação concluída. Indicadores e alertas recalculados. Backup do banco feito antes da gravação: {result.backup}.</Notice>
        <div className="stat-row" style={{ marginTop: 12 }}>
          <div className="stat"><span>Total importado</span><b>{num(result.importados)}</b></div>
          <div className="stat"><span>Total atualizado</span><b>{num(result.atualizados)}</b></div>
          <div className="stat"><span>Total ignorado</span><b>{num(result.ignorados)}</b></div>
          <div className="stat"><span>Registros com erro</span><b>{num(result.erros)}</b></div>
          <div className="stat"><span>Período processado</span><b style={{ fontSize: 15 }}>{dateBR(result.periodo.inicio)} a {dateBR(result.periodo.fim)}</b></div>
          <div className="stat"><span>Orçamento</span><b>{result.orcamentoAlteracoes ? `${result.orcamentoAlteracoes} alterações` : 'sem mudança'}</b></div>
          <div className="stat"><span>Alertas ativos</span><b>{num(result.alertas.active)}</b><span>{result.alertas.created} novos</span></div>
        </div>
        <div style={{ marginTop: 14, display: 'flex', gap: 8 }}>
          <button className="btn primary" onClick={() => nav('/')}>Ver indicadores</button>
          <button className="btn" onClick={() => nav('/historico')}>Histórico de importações</button>
          <button className="btn" onClick={() => { setResult(null); setPreview(null); setFile(null); setStep(0); }}>Nova importação</button>
        </div>
      </Card>}
    </Layout>
  );
}

export function PreviewView({ s, readOnly }) {
  const [tab, setTab] = useState('erros');
  const t = s.totais;
  const sampleCols = [
    { key: 'linha', label: 'Linha', align: 'r' }, { key: 'nf', label: 'NF' }, { key: 'emissao', label: 'Emissão', render: (r) => dateBR(r.emissao) },
    { key: 'fornecedor', label: 'Fornecedor' }, { key: 'hotel', label: 'Hotel' }, { key: 'item', label: 'Produto' },
    { key: 'total', label: 'R$/total', align: 'r', render: (r) => brl(r.total) },
    { key: 'msg', label: 'Observação', sort: false, render: (r) => <span className="small">{[...(r.erros || []), r.motivo, ...(r.avisos || [])].filter(Boolean).join(' · ')}</span> },
  ];
  const tabs = [['erros', `Erros (${t.erros})`], ['revisao', `Revisão manual (${t.revisao})`], ['alterados', `Alterados (${t.alterados})`], ['avisos', 'Avisos'],
    ['fornecedores', `Novos fornecedores (${s.novosFornecedores.length})`], ['produtos', `Novos produtos (${s.novosProdutos.length})`], ['cadastros', 'Cadastros'], ['orcamento', 'Orçamento'], ['revisaoPlanilha', 'REVISÃO da planilha']];
  return <>
    <Card title={readOnly ? 'Resumo da validação' : '4. Prévia da importação'} hint={`${s.arquivo} · período ${dateBR(s.periodo.inicio)} a ${dateBR(s.periodo.fim)}`}>
      {s.estrutura.erros.map((e) => <Notice key={e} type="error">{e}</Notice>)}
      <div className="stat-row">
        <div className="stat"><span>Lançamentos encontrados</span><b>{num(t.linhas)}</b></div>
        <div className="stat"><span>Novos registros</span><b style={{ color: 'var(--good-text)' }}>{num(t.novos)}</b><span>{brl(t.custoNovos)}</span></div>
        <div className="stat"><span>Já existentes (ignorados)</span><b>{num(t.existentes)}</b></div>
        <div className="stat"><span>Alterados</span><b>{num(t.alterados)}</b></div>
        <div className="stat"><span>Possíveis duplicidades</span><b style={{ color: t.revisao ? 'var(--warn-text)' : undefined }}>{num(t.revisao)}</b></div>
        <div className="stat"><span>Erros</span><b style={{ color: t.erros ? 'var(--bad-text)' : undefined }}>{num(t.erros)}</b></div>
        <div className="stat"><span>Novos fornecedores</span><b>{num(s.novosFornecedores.length)}</b></div>
        <div className="stat"><span>Novos produtos</span><b>{num(s.novosProdutos.length)}</b></div>
      </div>
      {t.custoPlanilhaInformado !== null && <div style={{ marginTop: 10 }}>
        <Notice type={Math.abs(t.custoPlanilhaInformado - t.custoArquivo) < 0.005 && t.registrosPlanilhaInformado === t.linhas ? 'ok' : 'warn'}>
          Conferência com a aba PARAMETROS: a planilha informa {num(t.registrosPlanilhaInformado)} registros e {brl(t.custoPlanilhaInformado)};
          o sistema leu {num(t.linhas)} linhas e calculou {brl(t.custoArquivo)} em R$ CUSTO nas linhas válidas.
        </Notice></div>}
    </Card>
    <Card>
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      <div style={{ marginTop: 12 }}>
        {tab === 'erros' && <>{Object.entries(s.errosPorTipo).map(([k, v]) => <div key={k} className="small">• {k}: <b>{v}</b></div>)}<Table rows={s.amostras.erros} rowKey={(r) => r.linha} columns={sampleCols} maxHeight={400} /></>}
        {tab === 'revisao' && <><Notice type="warn">Registros cuja correspondência é duvidosa. Por padrão NÃO são importados.</Notice><Table rows={s.amostras.revisao} rowKey={(r) => r.linha} columns={sampleCols} maxHeight={400} /></>}
        {tab === 'alterados' && <Table rows={s.amostras.alterados} rowKey={(r) => r.linha} columns={sampleCols} maxHeight={400} />}
        {tab === 'avisos' && <>{Object.entries(s.avisosPorTipo).map(([k, v]) => <div key={k} className="small">• {k}: <b>{v}</b></div>)}<Table rows={s.amostras.avisos} rowKey={(r) => r.linha} columns={sampleCols} maxHeight={400} /></>}
        {tab === 'fornecedores' && <Table rows={s.novosFornecedores} rowKey={(r) => r.cnpj} columns={[{ key: 'nome', label: 'Fornecedor' }, { key: 'cnpj', label: 'CNPJ' }]} maxHeight={400} />}
        {tab === 'produtos' && <Table rows={s.novosProdutos} rowKey={(r, i) => i} columns={[{ key: 'item', label: 'Produto' }, { key: 'med', label: 'Unidade' }]} maxHeight={400} />}
        {tab === 'cadastros' && <div className="small">
          {[['hoteis', 'Hotéis'], ['apelidosHotel', 'Nomes/CNPJs de hotel nas notas'], ['grupos', 'Grupos'], ['subgrupos', 'Subgrupos'], ['tipos', 'Tipos de compra'], ['unidades', 'Unidades']].map(([k, l]) =>
            <div key={k}>• {l} novos: <b>{s.cadastros[k].length}</b> {s.cadastros[k].slice(0, 8).map((x) => x.name || x.sigla || x.name_on_invoice || x.code).join(', ')}{s.cadastros[k].length > 8 ? '…' : ''}</div>)}
          {s.cadastros.mudancasEfeito.length > 0 && <Notice type="warn">Mudança de efeito no custo detectada ({s.cadastros.mudancasEfeito.map((m) => `${m.name}: ${m.de} → ${m.para}`).join('; ')}). Não é aplicada automaticamente, para não alterar a lógica financeira do histórico.</Notice>}
        </div>}
        {tab === 'orcamento' && (s.orcamento ? <>
          <div className="small">Ano {s.orcamento.ano} · total {brl(s.orcamento.total)} · {s.orcamento.alteracoes} alterações em relação à versão vigente{!s.orcamento.temVersaoAtual && ' (primeira versão)'}</div>
          {s.orcamento.erros.map((e) => <Notice key={e} type="error">{e}</Notice>)}
          <Table rows={s.orcamento.detalheAlteracoes} rowKey={(r) => `${r.hotel_code}${r.month}`} maxHeight={360} columns={[
            { key: 'hotel_code', label: 'Hotel' }, { key: 'month', label: 'Mês', render: (r) => MONTHS[r.month - 1] },
            { key: 'antes', label: 'Antes', align: 'r', render: (r) => (r.antes === null ? 'novo' : brl(r.antes)) }, { key: 'depois', label: 'Depois', align: 'r', render: (r) => brl(r.depois) },
          ]} />
        </> : <div className="muted">A planilha não tem a aba ORCAMENTO no formato esperado.</div>)}
        {tab === 'revisaoPlanilha' && <Table rows={s.revisaoPlanilha} rowKey={(r) => r.check} columns={[{ key: 'check', label: 'Verificação' }, { key: 'expected', label: 'Esperado' }, { key: 'obtained', label: 'Obtido', render: (r) => (typeof r.obtained === 'number' ? num(r.obtained) : r.obtained) }, { key: 'status', label: 'Status' }]} />}
      </div>
    </Card>
  </>;
}
