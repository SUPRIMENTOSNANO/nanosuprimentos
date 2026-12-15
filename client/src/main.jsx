import { StrictMode, useEffect, useState, useCallback, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import './styles.css';
import { api, AppCtx, EMPTY_FILTERS, STATIC } from './lib';
import StaticLogin from './pages/StaticLogin';
import DataSource from './pages/DataSource';
import Login from './pages/Login';
import Overview from './pages/Overview';
import Hotels from './pages/Hotels';
import Budget from './pages/Budget';
import Groups from './pages/Groups';
import Suppliers from './pages/Suppliers';
import Products from './pages/Products';
import Intelligence from './pages/Intelligence';
import Entries from './pages/Entries';
import ImportPage from './pages/Import';
import ImportHistory from './pages/ImportHistory';
import SettingsPage from './pages/Settings';
import { Loading } from './components/ui';

function loadFilters() {
  try { return { ...EMPTY_FILTERS, ...JSON.parse(localStorage.getItem('nano-filters') || '{}') }; } catch { return { ...EMPTY_FILTERS }; }
}

function App() {
  const [user, setUser] = useState(undefined);
  const [meta, setMeta] = useState(null);
  const [filters, setFiltersState] = useState(loadFilters);
  const [alertCount, setAlertCount] = useState(0);

  const setFilters = useCallback((fn) => {
    setFiltersState((prev) => {
      const next = typeof fn === 'function' ? fn(prev) : fn;
      delete next._supplierTyping;
      try { localStorage.setItem('nano-filters', JSON.stringify(next)); } catch { /* armazenamento indisponível */ }
      return { ...next };
    });
  }, []);

  const refreshMeta = useCallback(async () => {
    const m = await api('/meta');
    setMeta(m);
    setFiltersState((f) => (f.year && m.years.includes(Number(f.year)) ? f : { ...f, year: String(m.defaultYear) }));
    api('/alerts?status=novo').then((a) => setAlertCount(a.length)).catch(() => {});
    return m;
  }, []);

  useEffect(() => {
    api('/auth/me').then((r) => setUser(r.user)).catch(() => setUser(null));
    const out = () => setUser(null);
    window.addEventListener('nano-logout', out);
    return () => window.removeEventListener('nano-logout', out);
  }, []);
  useEffect(() => { if (user) refreshMeta().catch(() => {}); }, [user, refreshMeta]);

  const logout = useCallback(async () => { await api('/auth/logout', { method: 'POST' }).catch(() => {}); setUser(null); setMeta(null); }, []);
  const ctx = useMemo(() => ({ user, setUser, meta, refreshMeta, filters, setFilters, logout, alertCount, setAlertCount }),
    [user, meta, refreshMeta, filters, setFilters, logout, alertCount]);

  if (user === undefined) return <Loading />;
  if (!user) return <AppCtx.Provider value={ctx}>{STATIC ? <StaticLogin /> : <Login />}</AppCtx.Provider>;
  if (!meta) return <Loading text="Carregando dados…" />;

  const Router = STATIC ? HashRouter : BrowserRouter;
  return (
    <AppCtx.Provider value={ctx}>
      <Router>
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/hoteis" element={<Hotels />} />
          <Route path="/orcamento" element={<Budget />} />
          <Route path="/grupos" element={<Groups />} />
          <Route path="/fornecedores" element={<Suppliers />} />
          <Route path="/produtos" element={<Products />} />
          <Route path="/inteligencia" element={<Intelligence />} />
          <Route path="/lancamentos" element={<Entries />} />
          <Route path="/importacao" element={STATIC ? <DataSource /> : <ImportPage />} />
          <Route path="/historico" element={STATIC ? <Navigate to="/importacao" replace /> : <ImportHistory />} />
          <Route path="/configuracoes" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Router>
    </AppCtx.Provider>
  );
}

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
