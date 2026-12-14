import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, Users, Contact, Settings, UserRound, LogOut, Menu, X, CalendarDays, MonitorPlay } from 'lucide-react';
import { api } from './api';
import { useAuth } from './auth';
import { Feedback, errorMessage } from './ui';
const entries = [
  { to: '/dashboard', title: 'Dashboard', icon: LayoutDashboard, admin: false },
  { to: '/historico', title: 'Histórico comercial', icon: CalendarDays, admin: false },
  { to: '/apresentacao', title: 'Apresentação', icon: MonitorPlay, admin: false },
  { to: '/semanas', title: 'Semanas comerciais', icon: CalendarDays, admin: true },
  { to: '/automacao', title: 'Automação', icon: Settings, admin: true },
  { to: '/emails', title: 'Histórico de e-mails', icon: Contact, admin: true },
  { to: '/executivos', title: 'Executivos', icon: Contact, admin: true },
  { to: '/usuarios', title: 'Usuários', icon: Users, admin: true },
  { to: '/configuracoes', title: 'Configurações', icon: Settings, admin: true },
  { to: '/meu-perfil', title: 'Meu perfil', icon: UserRound, admin: false },
];
export const roleLabel = { CONSULTA: 'Consulta', ADMIN: 'Administrador', GESTOR: 'Gestor', EXECUTIVO: 'Executivo' };
export function Layout() {
  const { user, setUser } = useAuth(); const location = useLocation(); const navigate = useNavigate();
  const [open, setOpen] = useState(false); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const logout = async () => { setBusy(true); setError(''); try { await api('/auth/logout', { method: 'POST' }); setUser(null); navigate('/login'); } catch (error) { setError(errorMessage(error)); } finally { setBusy(false); } };
  return <div className="app-layout">{open && <button className="menu-overlay" aria-label="Fechar navegação" onClick={() => setOpen(false)} />}
    <aside className={`sidebar ${open ? 'is-open' : ''}`}><Link to="/dashboard" className="app-brand" onClick={() => setOpen(false)}>Radar Comercial<span>METRÓPOLES</span></Link><button className="mobile-close icon-button" onClick={() => setOpen(false)} aria-label="Fechar menu"><X /></button><p className="nav-label">ÁREA DE TRABALHO</p><nav aria-label="Navegação principal">{entries.filter(entry => user?.perfil==='CONSULTA' ? ['/dashboard','/apresentacao','/semanas'].includes(entry.to) : !entry.admin || user?.perfil === 'ADMIN').map(entry => <NavLink key={entry.to} to={entry.to} onClick={() => setOpen(false)}><entry.icon size={19} />{user?.perfil === 'EXECUTIVO' && entry.to === '/dashboard' ? 'Meu dashboard' : user?.perfil === 'EXECUTIVO' && entry.to === '/historico' ? 'Meu histórico' : user?.perfil === 'EXECUTIVO' && entry.to === '/apresentacao' ? 'Minha apresentação' : entry.title}</NavLink>)}</nav><button className="logout" disabled={busy} onClick={logout}><LogOut size={19} />{busy ? 'Saindo…' : 'Sair'}</button><div className="sidebar-footer">Radar Comercial | Metrópoles</div></aside>
    <div className="app-body"><header className="app-header"><div><button className="mobile-menu icon-button" aria-label="Abrir menu" aria-expanded={open} onClick={() => setOpen(true)}><Menu /></button><span>{entries.find(entry => entry.to === location.pathname)?.title ?? 'Radar Comercial'}</span></div><details className="user-menu"><summary><span className="avatar">{user?.nome.charAt(0)}</span><span>{user?.nome}<small>{user && roleLabel[user.perfil]}</small></span></summary><div>{user?.perfil!=='CONSULTA'&&<Link to="/meu-perfil">Meu perfil</Link>}<button disabled={busy} onClick={logout}>Sair</button></div></details></header><main className="app-content"><Feedback error={error} /><Outlet /></main><footer className="app-footer">Radar Comercial | Metrópoles<span>desenvolvido por daniel</span></footer></div>
  </div>;
}
