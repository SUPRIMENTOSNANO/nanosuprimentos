import { createContext, useContext, useEffect, useState, useCallback } from 'react';

export const STATIC = import.meta.env.VITE_STATIC === 'true';

export async function api(path, opts = {}) {
  if (STATIC) {
    const { handle } = await import('./static/api');
    try { return await handle(path, opts); } catch (e) {
      if (e.status === 401 && path !== '/auth/me') window.dispatchEvent(new Event('nano-logout'));
      throw e;
    }
  }
  const res = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    headers: opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : undefined,
    ...opts,
    body: opts.body && !(opts.body instanceof FormData) ? JSON.stringify(opts.body) : opts.body,
  });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (res.status === 401 && path !== '/auth/login' && path !== '/auth/me') window.dispatchEvent(new Event('nano-logout'));
  if (!res.ok) throw new Error(data?.error || `Erro ${res.status}`);
  return data;
}

export const MONTHS = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];

const brlFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl0Fmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const numFmt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
// arredondamento SOMENTE na exibição; os cálculos usam o valor completo
export const brl = (v) => (v === null || v === undefined || Number.isNaN(v) ? '—' : brlFmt.format(v));
export const brl0 = (v) => (v === null || v === undefined ? '—' : brl0Fmt.format(v));
export const num = (v) => (v === null || v === undefined ? '—' : numFmt.format(v));
export const pct = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(d).replace('.', ',')}%`);
export const spct = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${pct(v, d)}`);
export const compact = (v) => {
  if (v === null || v === undefined) return '';
  const a = Math.abs(v);
  if (a >= 1e6) return `${(v / 1e6).toFixed(1).replace('.', ',')} mi`;
  if (a >= 1e3) return `${(v / 1e3).toFixed(0)} mil`;
  return numFmt.format(v);
};
export const dateBR = (s) => (s ? String(s).slice(0, 10).split('-').reverse().join('/') : '—');
export const dateTimeBR = (s) => (s ? `${dateBR(s)} ${String(s).slice(11, 16)}` : '—');

/** Cores categóricas validadas (ordem fixa); hotéis recebem a cor pelo código, nunca pela posição no ranking. */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const NAVY = '#16385f';
export const STATUS = { verde: '#0aac23', amarelo: '#fbb315', vermelho: '#dc3c3d' };
export const STATUS_LABEL = { verde: '✔ Dentro', amarelo: '⚠ Atenção', vermelho: '✖ Acima', sem_orcamento: 'Sem orçamento' };

export function hotelColor(code, hotels) {
  const i = (hotels || []).map((h) => h.code).sort().indexOf(code);
  return SERIES[(i < 0 ? 0 : i) % SERIES.length];
}

// ---------- contexto global: usuário, metadados e filtros ----------
export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

export const EMPTY_FILTERS = { year: '', from: '', to: '', hotel: '', group: '', subgroup: '', supplier: '', product: '', productLabel: '' };

export function qs(obj) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== '' && v !== null && v !== undefined && k !== 'productLabel') p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}

export function useFetch(path, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const load = useCallback(() => {
    if (!path) return;
    setState((s) => ({ ...s, loading: true, error: null }));
    api(path).then((data) => setState({ data, loading: false, error: null })).catch((e) => setState({ data: null, loading: false, error: e.message }));
  }, [path]);
  useEffect(load, [load, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, reload: load };
}

export async function download(path) {
  if (STATIC) {
    const r = await api(path);
    const url = URL.createObjectURL(r.__download);
    const a = document.createElement('a');
    a.href = url; a.download = r.filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return;
  }
  const a = document.createElement('a');
  a.href = `/api${path}`;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export const canEdit = (user) => user && (user.role === 'gestor' || user.role === 'admin');
export const isAdmin = (user) => user && (user.role === 'admin' || !!user.static);
