import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Radar, Server, Database, RefreshCw, CheckCircle2, CircleAlert, LoaderCircle } from 'lucide-react';
import { checkHealth } from './api';
import './styles.css';

type Status = 'loading' | 'ok' | 'error';
export function Home() {
  const [attempt, setAttempt] = useState(0);
  const [api, setApi] = useState<Status>('loading');
  const [database, setDatabase] = useState<Status>('loading');
  const [checked, setChecked] = useState<Date | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const check = async (path: '/health' | '/health/database', update: (value: Status) => void) => {
      try { await checkHealth(path, controller.signal); if (!controller.signal.aborted) update('ok'); }
      catch { if (!controller.signal.aborted) update('error'); }
    };
    void Promise.all([check('/health', setApi), check('/health/database', setDatabase)]).then(() => {
      if (!controller.signal.aborted) setChecked(new Date());
    });
    return () => controller.abort();
  }, [attempt]);
  const loading = api === 'loading' || database === 'loading';
  return <div className="shell">
    <header className="header"><a href="/" className="brand" aria-label="Metrópoles, início">METRÓPOLES<span>COMERCIAL</span></a><Link to="/login">Acessar sistema</Link></header>
    <main>
      <section className="hero"><div><p className="eyebrow">INTELIGÊNCIA COMERCIAL</p><h1>Radar<br /><span>Comercial.</span></h1><p className="intro">Um novo ponto de encontro para acompanhar oportunidades e conectar o nosso time comercial.</p><div className="phase"><span />Ambiente em preparação</div></div><div className="radar-art" aria-hidden="true"><Radar strokeWidth={0.7} /><span>METRÓPOLES / RADAR</span></div></section>
      <section className="services" aria-labelledby="services-title"><div className="section-heading"><div><p className="eyebrow">CONEXÕES DO SISTEMA</p><h2 id="services-title">Tudo começa com uma boa conexão.</h2></div><button disabled={loading} onClick={() => { setApi('loading'); setDatabase('loading'); setAttempt(value => value + 1); }}><RefreshCw size={16} className={loading ? 'animate-spin' : ''} />{loading ? 'Verificando' : 'Verificar novamente'}</button></div>
        <div className="status-grid" aria-live="polite"><StatusCard title="API" description="Comunicação com o sistema" status={api} icon={<Server size={23} />} /><StatusCard title="Banco de dados" description="Conexão com o PostgreSQL" status={database} icon={<Database size={23} />} /></div>
        <p className="checked">{checked ? `Última verificação às ${checked.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' })} · Horário de Brasília` : 'Consultando disponibilidade dos serviços…'}</p>
      </section>
      <aside className="note"><span className="note-line" /><div><h3>A base para os próximos passos.</h3><p>Estamos preparando o Radar Comercial. O acompanhamento semanal e as visões de resultados chegarão nas próximas etapas.</p></div></aside>
    </main><footer><span>RADAR COMERCIAL <b>/</b> METRÓPOLES</span><span>desenvolvido por daniel</span></footer>
  </div>;
}
function StatusCard({ title, description, status, icon }: { title: string; description: string; status: Status; icon: React.ReactNode }) {
  const Icon = status === 'loading' ? LoaderCircle : status === 'ok' ? CheckCircle2 : CircleAlert;
  return <article className="status-card"><div className="service-icon">{icon}</div><h3>{title}</h3><p>{description}</p><div className={`status ${status}`}><Icon size={16} className={status === 'loading' ? 'animate-spin' : ''} />{status === 'loading' ? 'Verificando conexão' : status === 'ok' ? 'Conectado' : 'Não foi possível conectar'}</div>{status === 'error' && <p className="error-help">Verifique o serviço e tente novamente.</p>}</article>;
}
