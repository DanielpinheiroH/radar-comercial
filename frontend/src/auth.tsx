import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useLocation, Navigate, Outlet } from 'react-router-dom';
import { api, ApiError } from './api';
import type { Usuario } from './types';
import { Feedback, Loading, errorMessage } from './ui';
interface AuthState { user: Usuario | null; loading: boolean; error: string; reload: () => void; setUser: (user: Usuario | null) => void }
const Context = createContext<AuthState | null>(null);
export const useAuth = () => { const value = useContext(Context); if (!value) throw new Error('Contexto indisponível'); return value; };
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Usuario | null>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true; setLoading(true); setError('');
    api<{ usuario: Usuario }>('/auth/me').then(data => { if (active) setUser(data.usuario); }).catch(error => { if (active) { setUser(null); if (!(error instanceof ApiError && error.status === 401)) setError(errorMessage(error)); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);
  useEffect(() => { const clear = () => setUser(null); window.addEventListener('radar:unauthorized', clear); return () => window.removeEventListener('radar:unauthorized', clear); }, []);
  return <Context.Provider value={{ user, setUser: value => { setUser(value); setError(''); }, loading, error, reload: () => setAttempt(value => value + 1) }}>{children}</Context.Provider>;
}
export function Protected({ admin = false }: { admin?: boolean }) {
  const auth = useAuth();
  const {pathname}=useLocation();
  if (auth.loading) return <Loading />;
  if (auth.error) return <div className="auth-check"><Feedback error={auth.error} /><button onClick={auth.reload}>Tentar novamente</button></div>;
  if (!auth.user) return <Navigate to="/login" replace />;
  if (auth.user.perfil==='CONSULTA') {
    const allowed=/^\/(dashboard|apresentacao(?:\/exibir)?|semanas(?:\/[\da-f-]+(?:\/respostas\/[\da-f-]+)?)?)\/?$/i;
    return allowed.test(pathname)?<Outlet/>:<Navigate to="/dashboard" replace/>;
  }
  if (admin && auth.user.perfil !== 'ADMIN') return <div className="panel"><h2>Acesso não permitido</h2><p>Esta página é exclusiva para administradores.</p></div>;
  return <Outlet />;
}
