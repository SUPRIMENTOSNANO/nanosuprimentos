import { useState, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, Building2, Wallet, Layers, Truck, Package, Brain, ListOrdered, Upload, History, Settings, LogOut, Menu, X, FilterX,
} from 'lucide-react';
import { useApp, MONTHS, EMPTY_FILTERS, STATIC } from '../lib';

const NAV = [
  ['Gestão', [
    ['/', 'Visão Geral', LayoutDashboard],
    ['/hoteis', 'Análise por Hotel', Building2],
    ['/orcamento', 'Orçamento', Wallet],
    ['/grupos', 'Grupos e Subgrupos', Layers],
    ['/fornecedores', 'Fornecedores', Truck],
    ['/produtos', 'Produtos e Compras', Package],
    ['/inteligencia', 'Inteligência de Custos', Brain],
    ['/lancamentos', 'Consulta de Lançamentos', ListOrdered],
  ]],
  ['Dados', STATIC ? [
    ['/importacao', 'Fonte de Dados (Google)', Upload],
    ['/configuracoes', 'Configurações', Settings],
  ] : [
    ['/importacao', 'Importação de Dados', Upload],
    ['/historico', 'Histórico de Importações', History],
    ['/configuracoes', 'Configurações', Settings],
  ]],
];

export const TITLES = Object.fromEntries(NAV.flatMap(([, items]) => items.map(([p, t]) => [p, t])));

export default function Layout({ children, title, sub, actions, filters = true }) {
  const { user, logout, alertCount } = useApp();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  return (
    <div className="app">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-logo">N</div>
          <div><div style={{ fontWeight: 600 }}>Nano Suprimentos</div><small>Custos · Compras · Orçamento</small></div>
          <button className="btn ghost menu-btn" style={{ marginLeft: 'auto', color: '#fff' }} onClick={() => setOpen(false)}><X size={18} /></button>
        </div>
        <nav className="nav">
          {NAV.map(([section, items]) => (
            <div key={section} style={{ display: 'contents' }}>
              <div className="nav-section">{section}</div>
              {items.map(([path, label, Icon]) => (
                <NavLink key={path} to={path} end={path === '/'} onClick={() => setOpen(false)}>
                  <Icon size={17} strokeWidth={1.8} /> {label}
                  {path === '/inteligencia' && alertCount > 0 && <span className="badge-count">{alertCount}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div style={{ color: '#fff' }}>{user?.name}</div>
          <div style={{ color: '#8fa6c2' }}>{STATIC ? 'Dados da planilha Google' : { admin: 'Administrador', gestor: 'Gestor', leitor: 'Leitura' }[user?.role]}</div>
          <button onClick={logout}><LogOut size={14} /> {STATIC ? 'Desconectar' : 'Sair'}</button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="btn ghost menu-btn" onClick={() => setOpen(true)} aria-label="Menu"><Menu size={20} /></button>
          <div style={{ minWidth: 0 }}>
            <h1>{title || TITLES[loc.pathname] || ''}</h1>
            {sub && <div className="sub">{sub}</div>}
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>{actions}</div>
        </header>
        <div className="content">
          {filters && <FilterBar mode={filters} />}
          {children}
        </div>
      </div>
    </div>
  );
}

/** Filtros globais. mode pode limitar os campos exibidos: true = todos, ou array de campos. */
export function FilterBar({ mode }) {
  const { meta, filters, setFilters } = useApp();
  if (!meta) return null;
  const show = (k) => mode === true || (Array.isArray(mode) && mode.includes(k));
  const set = (k, v) => setFilters((f) => {
    const n = { ...f, [k]: v };
    if (k === 'group') n.subgroup = '';
    if (k === 'month') { n.from = v; n.to = v; delete n.month; }
    return n;
  });
  const subgroups = meta.subgroups.filter((s) => !filters.group || s.group_code === filters.group);
  const singleMonth = filters.from && filters.from === filters.to;
  const active = Object.entries(filters).some(([k, v]) => v && k !== 'year' && k !== 'productLabel');
  return (
    <div className="filters">
      {show('year') && (
        <div className="field" style={{ width: 92 }}>
          <label>Ano</label>
          <select value={filters.year} onChange={(e) => set('year', e.target.value)}>
            {meta.years.map((y) => <option key={y} value={y}>{y}</option>)}
            <option value="">Todos</option>
          </select>
        </div>
      )}
      {show('period') && <>
        <div className="field" style={{ width: 110 }}>
          <label>Mês</label>
          <select value={singleMonth ? filters.from : ''} onChange={(e) => set('month', e.target.value)}>
            <option value="">{filters.from || filters.to ? 'Período' : 'Todos'}</option>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </div>
        <div className="field" style={{ width: 92 }}>
          <label>De</label>
          <select value={filters.from} onChange={(e) => set('from', e.target.value)}>
            <option value="">—</option>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </div>
        <div className="field" style={{ width: 92 }}>
          <label>Até</label>
          <select value={filters.to} onChange={(e) => set('to', e.target.value)}>
            <option value="">—</option>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </div>
      </>}
      {show('hotel') && (
        <div className="field" style={{ width: 160 }}>
          <label>Hotel</label>
          <select value={filters.hotel} onChange={(e) => set('hotel', e.target.value)}>
            <option value="">Todos os hotéis</option>
            {meta.hotels.map((h) => <option key={h.code} value={h.code}>{h.name}</option>)}
          </select>
        </div>
      )}
      {show('group') && (
        <div className="field" style={{ width: 220 }}>
          <label>Grupo</label>
          <select value={filters.group} onChange={(e) => set('group', e.target.value)}>
            <option value="">Todos os grupos</option>
            {meta.groups.map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}
          </select>
        </div>
      )}
      {show('subgroup') && (
        <div className="field" style={{ width: 200 }}>
          <label>Subgrupo</label>
          <select value={filters.subgroup} onChange={(e) => set('subgroup', e.target.value)}>
            <option value="">Todos</option>
            {subgroups.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
          </select>
        </div>
      )}
      {show('supplier') && (
        <div className="field" style={{ width: 220 }}>
          <label>Fornecedor</label>
          <SupplierInput value={filters.supplier} options={meta.suppliers} onCommit={(v) => set('supplier', v)} />
          <datalist id="dl-suppliers">{meta.suppliers.map((s) => <option key={s} value={s} />)}</datalist>
        </div>
      )}
      {show('product') && filters.product && (
        <div className="field" style={{ maxWidth: 240 }}>
          <label>Produto</label>
          <button className="btn" onClick={() => setFilters((f) => ({ ...f, product: '', productLabel: '' }))} title="Remover filtro de produto">
            {String(filters.productLabel || filters.product).slice(0, 26)} ✕
          </button>
        </div>
      )}
      <div style={{ marginLeft: 'auto' }}>
        <button className="btn" disabled={!active} onClick={() => setFilters({ ...EMPTY_FILTERS, year: filters.year })}><FilterX size={15} /> Limpar filtros</button>
      </div>
    </div>
  );
}

function SupplierInput({ value, options, onCommit }) {
  const [v, setV] = useState(value || '');
  useEffect(() => setV(value || ''), [value]);
  const commit = (x) => { if (!x) onCommit(''); else if (options.includes(x)) onCommit(x); };
  return (
    <input type="search" list="dl-suppliers" value={v} placeholder="Todos (digite para buscar)"
      onChange={(e) => { setV(e.target.value); if (!e.target.value || options.includes(e.target.value)) commit(e.target.value); }}
      onBlur={() => { if (v && !options.includes(v)) setV(value || ''); }} />
  );
}
