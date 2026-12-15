import { useState, useEffect } from 'react';
import { Save, DatabaseBackup, UserPlus, Download } from 'lucide-react';
import Layout from '../components/Layout';
import { Card, Loading, ErrorBox, Table, Notice, Tabs } from '../components/ui';
import { useApp, useFetch, api, num, dateTimeBR, isAdmin, download, STATIC } from '../lib';

const LABELS = {
  tolerancia_orcamento: ['Tolerância do orçamento', '% acima do orçado que ainda fica amarelo (planilha: 5%)', true],
  proximidade_orcamento: ['Alerta de proximidade', 'Consumo do orçado a partir do qual fica amarelo mesmo abaixo do orçado', true],
  alerta_aumento_preco: ['Aumento de preço relevante', 'Variação do preço médio de um produto', true],
  alerta_diferenca_hoteis: ['Diferença de preço entre hotéis', 'Mesmo produto/unidade', true],
  alerta_variacao_fornecedores: ['Variação entre fornecedores', 'Mesmo produto/unidade', true],
  alerta_crescimento_grupo: ['Crescimento de grupo', 'Último mês completo × média dos 3 anteriores', true],
  alerta_crescimento_subgrupo: ['Crescimento de subgrupo', 'Último mês completo × média dos 3 anteriores', true],
  alerta_concentracao_fornecedor: ['Concentração em fornecedor', 'Participação de um fornecedor no grupo', true],
  prioridade_alta_valor: ['Prioridade alta a partir de (R$)', 'Impacto observado do alerta', false],
  prioridade_media_valor: ['Prioridade média a partir de (R$)', 'Abaixo disso: baixa', false],
  abc_limite_a: ['Curva ABC — limite da classe A', 'Planilha: 80%', true],
  abc_limite_b: ['Curva ABC — limite da classe B', 'Planilha: 95%', true],
};

export default function SettingsPage() {
  const { user } = useApp();
  const [tab, setTab] = useState('parametros');
  const tabs = STATIC ? [['parametros', 'Parâmetros'], ['cadastros', 'Cadastros']] : [['parametros', 'Parâmetros'], ['cadastros', 'Cadastros'], ['senha', 'Minha senha'], ...(isAdmin(user) ? [['usuarios', 'Usuários'], ['backups', 'Backups'], ['auditoria', 'Auditoria']] : [])];
  return (
    <Layout filters={false}>
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'parametros' && <Params admin={isAdmin(user)} />}
      {tab === 'cadastros' && <Cadastros />}
      {tab === 'senha' && <Password />}
      {tab === 'usuarios' && <Users me={user} />}
      {tab === 'backups' && <Backups />}
      {tab === 'auditoria' && <Audit />}
    </Layout>
  );
}

function Params({ admin }) {
  const { refreshMeta } = useApp();
  const { data, loading, error } = useFetch('/settings');
  const [vals, setVals] = useState({});
  const [msg, setMsg] = useState(null);
  useEffect(() => { if (data) setVals(data.settings); }, [data]);
  if (loading && !data) return <Loading />;
  const save = async () => {
    try { await api('/settings', { method: 'PUT', body: vals }); setMsg({ t: 'ok', m: 'Parâmetros salvos. Alertas recalculados.' }); refreshMeta(); } catch (e) { setMsg({ t: 'error', m: e.message }); }
  };
  return <Card title="Parâmetros de análise" hint={`Percentuais em fração (0,05 = 5%). Alterações recalculam os alertas.${STATIC ? ' Na versão Google Sheets ficam salvos neste navegador.' : ''}`} right={admin && <button className="btn primary" onClick={save}><Save size={14} /> Salvar</button>}>
    <ErrorBox error={error} />
    {msg && <Notice type={msg.t}>{msg.m}</Notice>}
    <div className="table-wrap"><table className="t"><tbody>
      {Object.entries(LABELS).map(([k, [l, h, isPct]]) => (
        <tr key={k}><td><b>{l}</b><div className="muted small">{h}</div></td>
          <td style={{ width: 160 }}><input type="number" step={isPct ? 0.01 : 100} min={0} disabled={!admin} value={vals[k] ?? ''} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} style={{ width: 120 }} /></td>
          <td className="muted small" style={{ width: 120 }}>{isPct && vals[k] !== undefined ? `${(Number(vals[k]) * 100).toFixed(1).replace('.', ',')}%` : ''}</td>
        </tr>))}
    </tbody></table></div>
    {!admin && <div className="muted small" style={{ marginTop: 8 }}>Somente administradores alteram parâmetros.</div>}
  </Card>;
}

function Cadastros() {
  const { data, loading, error } = useFetch('/cadastros');
  if (loading && !data) return <Loading />;
  return <>
    <ErrorBox error={error} />
    <Notice>Os cadastros são atualizados pela importação da aba CADASTROS da planilha. Novos itens entram automaticamente; mudanças de efeito no custo não são aplicadas sozinhas.</Notice>
    <div className="grid g2">
      <Card title={`Hotéis (${data.hotels.length})`}><Table rows={data.hotels} rowKey={(r) => r.code} columns={[{ key: 'code', label: 'Código' }, { key: 'name', label: 'Hotel' }, { key: 'usos', label: 'Lançamentos', align: 'r', render: (r) => num(r.usos) }]} /></Card>
      <Card title="Como o hotel aparece nas notas"><Table rows={data.aliases} maxHeight={300} columns={[{ key: 'name_on_invoice', label: 'Nome na nota' }, { key: 'cnpj', label: 'CNPJ' }, { key: 'hotel_code', label: 'Hotel' }]} /></Card>
      <Card title={`Grupos (${data.groups.length})`}><Table rows={data.groups} rowKey={(r) => r.code} columns={[{ key: 'code', label: 'Código' }, { key: 'name', label: 'Grupo' }, { key: 'usos', label: 'Lançamentos', align: 'r', render: (r) => num(r.usos) }]} /></Card>
      <Card title="Tipos de compra e efeito no custo"><Table rows={data.types} rowKey={(r) => r.name} columns={[{ key: 'name', label: 'Tipo' }, { key: 'effect', label: 'Efeito' }, { key: 'description', label: 'Descrição' }, { key: 'usos', label: 'Usos', align: 'r' }]} /></Card>
      <Card title={`Subgrupos (${data.subgroups.length})`}><Table rows={data.subgroups} rowKey={(r) => r.code} maxHeight={360} columns={[{ key: 'code', label: 'Código' }, { key: 'name', label: 'Subgrupo' }, { key: 'usos', label: 'Usos', align: 'r' }]} /></Card>
      <Card title={`Unidades (${data.units.length})`}><Table rows={data.units} rowKey={(r) => r.sigla} maxHeight={360} columns={[{ key: 'sigla', label: 'Sigla' }, { key: 'description', label: 'Descrição' }, { key: 'variations', label: 'Variações na nota' }]} /></Card>
    </div>
  </>;
}

function Password() {
  const [pw, setPw] = useState({ a: '', b: '' });
  const [msg, setMsg] = useState(null);
  const save = async (e) => {
    e.preventDefault();
    if (pw.a !== pw.b) return setMsg({ t: 'error', m: 'As senhas não conferem.' });
    try { await api('/me/password', { method: 'POST', body: { password: pw.a } }); setMsg({ t: 'ok', m: 'Senha alterada.' }); setPw({ a: '', b: '' }); } catch (err) { setMsg({ t: 'error', m: err.message }); }
  };
  return <Card title="Alterar minha senha"><form onSubmit={save} style={{ display: 'grid', gap: 10, maxWidth: 360 }}>
    {msg && <Notice type={msg.t}>{msg.m}</Notice>}
    <input type="password" placeholder="Nova senha (mín. 8, letras e números)" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} autoComplete="new-password" />
    <input type="password" placeholder="Repita a nova senha" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} autoComplete="new-password" />
    <button className="btn primary" disabled={!pw.a}>Salvar</button>
  </form></Card>;
}

function Users({ me }) {
  const { data, loading, error, reload } = useFetch('/users');
  const [f, setF] = useState({ username: '', name: '', password: '', role: 'leitor' });
  const [msg, setMsg] = useState(null);
  const create = async (e) => {
    e.preventDefault();
    try { await api('/users', { method: 'POST', body: f }); setF({ username: '', name: '', password: '', role: 'leitor' }); setMsg({ t: 'ok', m: 'Usuário criado.' }); reload(); } catch (err) { setMsg({ t: 'error', m: err.message }); }
  };
  const update = async (id, body) => { try { await api(`/users/${id}`, { method: 'PUT', body }); reload(); } catch (err) { setMsg({ t: 'error', m: err.message }); } };
  const resetPw = (u) => { const p = window.prompt(`Nova senha para ${u.username} (mín. 8, letras e números):`); if (p) update(u.id, { password: p }); };
  if (loading && !data) return <Loading />;
  return <>
    <ErrorBox error={error} />
    {msg && <Notice type={msg.t}>{msg.m}</Notice>}
    <Notice>Perfis: <b>Administrador</b> (tudo, inclusive usuários, parâmetros, reversão e backups) · <b>Gestor</b> (importa planilhas e trata alertas) · <b>Leitura</b> (consulta; CNPJs aparecem mascarados).</Notice>
    <Card title="Novo usuário"><form onSubmit={create} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <input type="text" placeholder="Usuário (login)" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />
      <input type="text" placeholder="Nome" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <input type="password" placeholder="Senha inicial" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" />
      <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="leitor">Leitura</option><option value="gestor">Gestor</option><option value="admin">Administrador</option></select>
      <button className="btn primary"><UserPlus size={14} /> Criar</button>
    </form></Card>
    <Card title="Usuários"><Table rows={data} columns={[
      { key: 'username', label: 'Usuário' }, { key: 'name', label: 'Nome' },
      { key: 'role', label: 'Perfil', render: (u) => <select value={u.role} disabled={u.id === me.id} onChange={(e) => update(u.id, { role: e.target.value })}><option value="leitor">Leitura</option><option value="gestor">Gestor</option><option value="admin">Administrador</option></select> },
      { key: 'active', label: 'Ativo', render: (u) => <input type="checkbox" checked={!!u.active} disabled={u.id === me.id} onChange={(e) => update(u.id, { active: e.target.checked })} /> },
      { key: 'created_at', label: 'Criado em', render: (u) => dateTimeBR(u.created_at) },
      { key: 'x', label: '', sort: false, render: (u) => <button className="btn sm" onClick={() => resetPw(u)}>Redefinir senha</button> },
    ]} /></Card>
  </>;
}

function Backups() {
  const { data, loading, error, reload } = useFetch('/backups');
  const make = async () => { await api('/backups', { method: 'POST' }); reload(); };
  if (loading && !data) return <Loading />;
  return <Card title="Backups do banco de dados" hint="Um backup é feito automaticamente antes de cada importação e de cada reversão. São mantidos os 30 mais recentes."
    right={<button className="btn primary" onClick={make}><DatabaseBackup size={14} /> Fazer backup agora</button>}>
    <ErrorBox error={error} />
    <Table rows={data} rowKey={(r) => r.name} columns={[
      { key: 'name', label: 'Arquivo' }, { key: 'at', label: 'Data', render: (r) => dateTimeBR(r.at.replace('T', ' ')) },
      { key: 'size', label: 'Tamanho', align: 'r', render: (r) => `${(r.size / 1024 / 1024).toFixed(1)} MB` },
      { key: 'x', label: '', sort: false, render: (r) => <button className="btn sm" onClick={() => download(`/backups/${encodeURIComponent(r.name)}`)}><Download size={12} /> Baixar</button> },
    ]} />
    <div className="muted small" style={{ marginTop: 8 }}>Para restaurar: pare o sistema, substitua o arquivo do banco (data/nano.db) pelo backup e inicie novamente. Veja o README.</div>
  </Card>;
}

function Audit() {
  const { data, loading } = useFetch('/audit');
  if (loading && !data) return <Loading />;
  return <Card title="Registro de operações" hint="300 mais recentes"><Table rows={data} maxHeight={600} columns={[
    { key: 'at', label: 'Data', render: (r) => dateTimeBR(r.at) }, { key: 'usuario', label: 'Usuário', render: (r) => r.usuario || '—' },
    { key: 'action', label: 'Operação' }, { key: 'details', label: 'Detalhes', sort: false, render: (r) => <span className="small muted">{(r.details || '').slice(0, 160)}</span> },
  ]} /></Card>;
}
