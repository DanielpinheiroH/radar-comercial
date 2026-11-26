import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Feedback, Field, Loading, errorMessage } from '../ui';
import type { Usuario } from '../types';
export function Login() {
  const auth = useAuth(); const navigate = useNavigate(); const [show, setShow] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  if (auth.loading) return <Loading />;
  if (auth.user) return <Navigate to="/dashboard" replace />;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const data = new FormData(event.currentTarget); setBusy(true); setError('');
    try { const result = await api<{ usuario: Usuario }>('/auth/login', { method: 'POST', body: JSON.stringify({ email: data.get('email'), senha: data.get('senha') }) }); auth.setUser(result.usuario); navigate('/dashboard', { replace: true }); }
    catch (error) { setError(errorMessage(error)); } finally { setBusy(false); }
  };
  return <div className="login-page"><div className="login-brand">METRÓPOLES<span>RADAR COMERCIAL</span></div><main className="login-card"><div className="login-icon"><LockKeyhole size={24} /></div><h1>Bem-vindo ao<br />Radar Comercial</h1><p>Acesse sua área de trabalho.</p><form onSubmit={submit}><Field label="E-mail"><input name="email" type="email" autoComplete="username" maxLength={254} required placeholder="seu.email@empresa.com" /></Field><Field label="Senha"><div className="password-input"><input name="senha" type={show ? 'text' : 'password'} autoComplete="current-password" required maxLength={256} /><button type="button" className="icon-button" onClick={() => setShow(!show)} aria-label={show ? 'Ocultar senha' : 'Mostrar senha'}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></Field><Feedback error={error || auth.error} /><button className="primary" type="submit" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button></form><p className="login-help">Acesso restrito a usuários cadastrados.</p></main><footer>desenvolvido por daniel</footer></div>;
}
