import { useState, useEffect } from 'react';
import { LogIn } from 'lucide-react';
import { useApp } from '../lib';
import { Notice } from '../components/ui';
import { connect, defaultUrl, savedConnection, STATIC_USER } from '../static/api';

export default function StaticLogin() {
  const { setUser } = useApp();
  const fixedUrl = import.meta.env.VITE_SHEETS_URL || '';
  const saved = savedConnection();
  const [form, setForm] = useState({ url: defaultUrl(), key: saved?.key || '', remember: !!saved?.key });
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);

  const go = async (f = form) => {
    setBusy(true); setError('');
    try { await connect(f, setProgress); setUser(STATIC_USER); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); setProgress(''); }
  };
  // entra direto se a chave foi lembrada neste navegador
  useEffect(() => { if (saved?.key && form.url) go(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="login">
      <form className="card" style={{ width: 440 }} onSubmit={(e) => { e.preventDefault(); go(); }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 18 }}>
          <div className="brand-logo" style={{ color: '#fff' }}>N</div>
          <div><h1>Nano Suprimentos</h1><div className="muted small">Gestão de custos, compras e orçamento</div></div>
        </div>
        {!fixedUrl && (
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="url">Link da planilha (Apps Script, termina em /exec)</label>
            <input id="url" type="text" value={form.url} placeholder="https://script.google.com/macros/s/…/exec" onChange={(e) => setForm({ ...form, url: e.target.value.trim() })} />
          </div>
        )}
        <div className="field" style={{ marginBottom: 12 }}>
          <label htmlFor="k">Chave de acesso</label>
          <input id="k" type="password" autoComplete="current-password" value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} autoFocus />
        </div>
        <label className="small muted" style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 16 }}>
          <input type="checkbox" checked={form.remember} onChange={(e) => setForm({ ...form, remember: e.target.checked })} /> Lembrar neste computador
        </label>
        {error && <div style={{ marginBottom: 12 }}><Notice type="error">{error}</Notice></div>}
        {progress && <div style={{ marginBottom: 12 }}><Notice>{progress}</Notice></div>}
        <button className="btn primary" style={{ width: '100%', justifyContent: 'center' }} disabled={busy || !form.url || !form.key}>
          <LogIn size={16} /> {busy ? 'Carregando dados…' : 'Entrar'}
        </button>
        <div className="muted small" style={{ marginTop: 12 }}>Os dados vêm direto da planilha do Google a cada acesso; nada fica guardado no GitHub.</div>
      </form>
    </div>
  );
}
