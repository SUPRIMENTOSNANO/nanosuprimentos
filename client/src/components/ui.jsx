import { useState, useEffect } from 'react';
import { X, AlertTriangle, Info, CheckCircle2, ArrowUpDown } from 'lucide-react';
import { STATUS_LABEL } from '../lib';

export function Card({ title, hint, right, children, className = '', bodyClass = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || right) && (
        <div className="card-h">
          <div>
            {title && <h3>{title}</h3>}
            {hint && <div className="hint">{hint}</div>}
          </div>
          {right && <div className="right">{right}</div>}
        </div>
      )}
      <div className={`card-b ${bodyClass}`}>{children}</div>
    </section>
  );
}

export function Kpi({ label, value, foot, icon: Icon, accent, tone }) {
  return (
    <div className={`card kpi ${accent ? 'accent' : ''}`}>
      <div className="label">{Icon && <Icon size={14} />} {label}</div>
      <div className={`value num ${tone || ''}`}>{value}</div>
      {foot && <div className="foot">{foot}</div>}
    </div>
  );
}

export function Status({ s, short }) {
  if (!s) return null;
  const cls = s === 'sem_orcamento' ? 'neutro' : s;
  return <span className={`badge ${cls}`}>{short ? STATUS_LABEL[s].split(' ')[0] : STATUS_LABEL[s]}</span>;
}

export function Priority({ p }) {
  const label = { alta: 'Alta', media: 'Média', baixa: 'Baixa' }[p];
  return <span className={`badge ${p}`}>{p === 'alta' ? '▲' : p === 'media' ? '■' : '●'} {label}</span>;
}

export function Notice({ type = 'info', children }) {
  const Icon = type === 'warn' || type === 'error' ? AlertTriangle : type === 'ok' ? CheckCircle2 : Info;
  return <div className={`notice ${type}`}><Icon size={16} style={{ flex: 'none', marginTop: 1 }} /><div>{children}</div></div>;
}

export function Loading({ text = 'Carregando…' }) { return <div className="loading">{text}</div>; }
export function ErrorBox({ error }) { return error ? <Notice type="error">{error}</Notice> : null; }
export function Empty({ children = 'Nenhum dado para os filtros selecionados.' }) { return <div className="empty">{children}</div>; }

export function Drawer({ title, sub, onClose, children, actions }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="drawer" role="dialog" aria-modal="true">
        <div className="drawer-h">
          <div style={{ minWidth: 0 }}>
            <h2>{title}</h2>
            {sub && <div className="muted small">{sub}</div>}
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
            {actions}
            <button className="btn ghost" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
          </div>
        </div>
        <div className="drawer-b">{children}</div>
      </div>
    </div>
  );
}

/** Tabela simples com ordenação no cliente. columns: [{key, label, render, align, sort}] */
export function Table({ columns, rows, onRow, selected, footer, maxHeight, initialSort, rowKey = (r, i) => r.id ?? i }) {
  const [sort, setSort] = useState(initialSort || null);
  let data = rows || [];
  if (sort) {
    const col = columns.find((c) => c.key === sort.key);
    const val = col?.sortValue || ((r) => r[sort.key]);
    data = [...data].sort((a, b) => {
      const x = val(a), y = val(b);
      if (x === y) return 0;
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return (x > y ? 1 : -1) * (sort.dir === 'asc' ? 1 : -1);
    });
  }
  const toggle = (c) => {
    if (c.sort === false) return;
    setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key: c.key, dir: c.align === 'r' ? 'desc' : 'asc' }));
  };
  if (!data.length) return <Empty />;
  return (
    <div className="table-wrap" style={maxHeight ? { maxHeight, overflowY: 'auto' } : undefined}>
      <table className="t">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={`${c.align === 'r' ? 'r' : ''} ${c.sort === false ? '' : 'sortable'}`} onClick={() => toggle(c)} style={c.width ? { width: c.width } : undefined}>
                {c.label}{sort?.key === c.key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : c.sort === false ? '' : <ArrowUpDown size={10} style={{ marginLeft: 4, opacity: 0.35 }} />}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((r, i) => (
            <tr key={rowKey(r, i)} className={`${onRow ? 'click' : ''} ${selected !== undefined && selected === rowKey(r, i) ? 'sel' : ''}`} onClick={onRow ? () => onRow(r) : undefined}>
              {columns.map((c) => <td key={c.key} className={c.align === 'r' ? 'r' : ''}>{c.render ? c.render(r) : r[c.key]}</td>)}
            </tr>
          ))}
        </tbody>
        {footer && <tfoot><tr>{columns.map((c) => <td key={c.key} className={c.align === 'r' ? 'r' : ''}>{footer[c.key] ?? ''}</td>)}</tr></tfoot>}
      </table>
    </div>
  );
}

export function Pager({ page, pageSize, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pager">
      <span>{total.toLocaleString('pt-BR')} registros · página {page} de {pages}</span>
      <button className="btn sm" disabled={page <= 1} onClick={() => onPage(1)}>«</button>
      <button className="btn sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>‹ Anterior</button>
      <button className="btn sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Próxima ›</button>
      <button className="btn sm" disabled={page >= pages} onClick={() => onPage(pages)}>»</button>
    </div>
  );
}

export function ShareBar({ value }) {
  return <div className="bar-inline" title={`${(value * 100).toFixed(1)}%`}><span style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} /></div>;
}

export function Tabs({ tabs, value, onChange }) {
  return <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}</div>;
}
