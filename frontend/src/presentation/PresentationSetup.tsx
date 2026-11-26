import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { MonitorPlay } from 'lucide-react';
import { useAuth } from '../auth';
import { Feedback, Field, useResource } from '../ui';
import { Skeleton } from '../analytics/components';
import type { Options } from '../analytics/model';
import { period, weekLabel } from '../radar/model';
import { allSections, intervals, readSettings, sectionDefinitions, settingsQuery, type Settings, type Snapshot } from './model';
import { browserMeasure, buildSlides } from './slideBuilder';
import './presentation.css';
export function PresentationSetup() {
  const {user}=useAuth();const [params,setParams]=useSearchParams();const navigate=useNavigate();
  const settings=readSettings(params);if(user?.perfil==='EXECUTIVO')settings.executivo_id=user.executivo_id??'';
  const patch=(change:Partial<Settings>)=>setParams(settingsQuery({...settings,...change},true));
  const optionsQuery=new URLSearchParams();if(settings.ano)optionsQuery.set('ano',settings.ano);if(settings.canceladas)optionsQuery.set('canceladas','1');
  const options=useResource<Options>(`/historico/filtros?${optionsQuery}`);
  // Preview uses the exact builder and complete authorized dataset; nothing is persisted.
  const previewSettings={...settings,secoes:settings.secoes.length?settings.secoes:['capa' as const]};
  const resource=useResource<Snapshot>(`/apresentacao?${settingsQuery(previewSettings)}`);
  const measure=useMemo(browserMeasure,[]);
  const slides=useMemo(()=>resource.data?buildSlides(resource.data,measure):[],[resource.data,measure]);
  return <div className="presentation-setup"><div className="page-title"><p className="overline">REUNIÃO COMERCIAL</p><h1>Modo apresentação</h1><p>Prepare o Radar Comercial para sua reunião semanal.</p></div>
    <Feedback error={options.error||resource.error}/><section className="panel"><h2>1. Semana e visão</h2><div className="setup-grid">
      <Field label="Ano ISO"><select value={settings.ano} onChange={e=>patch({ano:e.target.value,semana_id:''})}><option value="">Todos os anos</option>{options.data?.anos.map(year=><option key={year}>{year}</option>)}</select></Field>
      <Field label="Semana comercial"><select value={settings.semana_id} onChange={e=>patch({semana_id:e.target.value})}><option value="">Coleta operacional mais recente</option>{options.data?.semanas.map(week=><option key={week.id} value={week.id}>{weekLabel(week)} · {week.status}</option>)}</select></Field>
      <Field label="Tipo de apresentação"><select value={settings.executivo_id?'individual':'consolidada'} disabled={user?.perfil==='EXECUTIVO'} onChange={e=>patch({executivo_id:e.target.value==='individual'?options.data?.executivos[0]?.id??'':''})}><option value="consolidada">Visão consolidada</option><option value="individual">Visão individual</option></select></Field>
      <Field label="Executivo"><select value={settings.executivo_id} disabled={user?.perfil==='EXECUTIVO'} onChange={e=>patch({executivo_id:e.target.value})}>{user?.perfil!=='EXECUTIVO'&&<option value="">Todos os executivos</option>}{options.data?.executivos.map(row=><option key={row.id} value={row.id}>{row.nome}</option>)}</select></Field>
      <Field label="Evolução histórica"><select value={settings.janela} onChange={e=>patch({janela:e.target.value as Settings['janela']})}>{['4','8','12'].map(n=><option key={n} value={n}>Últimas {n} semanas</option>)}</select></Field>
    </div><label className="setup-check"><input type="checkbox" checked={settings.canceladas} onChange={e=>patch({canceladas:e.target.checked,semana_id:''})}/> Incluir coletas canceladas na seleção e no histórico</label>
    {resource.loading?<Skeleton/>:!resource.error&&resource.data?.semana?<div className="setup-preview"><strong>{weekLabel(resource.data.semana)}</strong><span>{period(resource.data.semana)} · {resource.data.semana.status}</span><span>{resource.data.preenchimento.respondidos} resposta(s) · Preenchimento: {resource.data.preenchimento.taxa===null?'Não aplicável':`${resource.data.preenchimento.taxa.toLocaleString('pt-BR')}%`}</span>{resource.data.semana.status==='ABERTA'&&<small>Coleta em andamento — dados parciais.</small>}</div>:!resource.error&&<p className="empty">Nenhuma semana operacional disponível. Uma coleta programada pode ser selecionada explicitamente.</p>}</section>
    <section className="panel"><h2>2. Seções da apresentação</h2><p>Escolha pelo menos uma seção. As contas serão distribuídas em quantos slides forem necessários.</p><div className="section-checks">{sectionDefinitions.map(([key,label])=><label key={key}><input type="checkbox" checked={settings.secoes.includes(key)} onChange={e=>patch({secoes:e.target.checked?allSections.filter(id=>id===key||settings.secoes.includes(id)):settings.secoes.filter(id=>id!==key)})}/>{key==='preenchimento'&&user?.perfil==='EXECUTIVO'?'Meu preenchimento':label}</label>)}</div>{!settings.secoes.length&&<Feedback error="Selecione pelo menos uma seção."/>}</section>
    <section className="panel"><h2>3. Reprodução</h2><div className="setup-grid"><Field label="Navegação"><select value={settings.automatico?'auto':'manual'} onChange={e=>patch({automatico:e.target.value==='auto'})}><option value="manual">Manual</option><option value="auto">Automática</option></select></Field><Field label="Intervalo entre slides"><select value={settings.intervalo} onChange={e=>patch({intervalo:Number(e.target.value)})}>{intervals.map(n=><option key={n} value={n}>{n} segundos</option>)}</select></Field></div><label className="setup-check"><input type="checkbox" checked={settings.repetir} onChange={e=>patch({repetir:e.target.checked})}/> Repetir continuamente</label><p className="help">A tela cheia é ativada pelo botão do player ou pela tecla F. Os dados ficam em memória e só mudam quando você solicitar uma atualização.</p></section>
    <div className="setup-actions"><span>{resource.loading?'Calculando slides…':`${settings.secoes.length?slides.length:0} slides estimados com o conteúdo atual`}</span><button className="primary" disabled={resource.loading||!!resource.error||!resource.data?.semana||!settings.secoes.length} onClick={()=>navigate(`/apresentacao/exibir?${settingsQuery({...settings,semana_id:resource.data!.semana!.id},true)}`)}><MonitorPlay size={18}/> Iniciar apresentação</button><button onClick={()=>setParams({})}>Restaurar configurações padrão</button><Link to="/dashboard">Voltar ao dashboard</Link></div>
  </div>;
}
