import { useState } from 'react';
import { LogIn } from 'lucide-react';
import { api, useApp } from '../lib';
import { Notice } from '../components/ui';

export default function Login() {
  const { setUser } = useApp();
  const [form, setForm] = useState({ username: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { const r = await api('/auth/login', { method: 'POST', body: form }); setUser(r.user); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  return (
    <div className="login">
      <form className="card" onSubmit={submit}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 18 }}>
          <div className="brand-logo" style={{ color: '#fff' }}>N</div>
          <div><h1>Nano Suprimentos</h1><div className="muted small">Gestão de custos, compras e orçamento</div></div>
        </div>
        <div className="field" style={{ marginBottom: 12 }}>
          <label htmlFor="u">Usuário</label>
          <input id="u" type="text" autoComplete="username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoFocus />
        </div>
        <div className="field" style={{ marginBottom: 16 }}>
          <label htmlFor="p">Senha</label>
          <input id="p" type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </div>
        {error && <div style={{ marginBottom: 12 }}><Notice type="error">{error}</Notice></div>}
        <button className="btn primary" style={{ width: '100%', justifyContent: 'center' }} disabled={busy || !form.username || !form.password}>
          <LogIn size={16} /> {busy ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </div>
  );
}
