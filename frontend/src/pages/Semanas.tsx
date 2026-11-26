import { WeekAutomation,ParticipantMail } from '../automation/WeekAutomation';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Plus, ExternalLink, Copy, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { Confirmation, Counters, Feedback, Field, Loading, Modal, Table, errorMessage, useResource } from '../ui';
import { AccountEditor } from '../radar/AccountEditor';
import { categories, currency, emptyGroups, groupAccounts, labels, localInput, period, timestamp, validateGroups, weekLabel, type Groups, type Participant, type RadarResponse, type Week } from '../radar/model';

function WeekHeading({ week }: { week: Week }) { return <div className="page-title"><h1>{weekLabel(week)}</h1><p>{period(week)} · <span className={`week-status ${week.status}`}>{week.status}</span></p><p>Abertura: {timestamp(week.abertura_em,week.timezone)} · Encerramento: {timestamp(week.encerramento_em,week.timezone)}</p><p>Horários em {week.timezone}</p></div>; }
function WeekCounters({ week }: { week: Week }) { return <Counters values={[{ label: 'Participantes esperados',value: week.participantes ?? 0 },{ label: 'Responderam',value: week.respostas ?? 0 },{ label: 'Pendentes',value: week.pendentes ?? 0 },{ label: 'Preenchimento (%)',value: Number(week.taxa ?? 0) }]} />; }
function FormLink() {
  const [message,setMessage] = useState('');
  return <div className="form-link"><Link to="/formulario" target="_blank" rel="noreferrer"><ExternalLink size={16} />Abrir formulário público</Link><button onClick={async () => { try { await navigator.clipboard.writeText(`${window.location.origin}/formulario`); setMessage('Link copiado.'); } catch { setMessage(`Endereço do formulário: ${window.location.origin}/formulario`); } }}><Copy size={15} />Copiar link</button><span role="status">{message}</span></div>;
}
export function Semanas() {
  const list = useResource<Week[]>('/semanas'); const [creating,setCreating] = useState(false); const [selected,setSelected] = useState('');
  const week = list.data?.find(item => item.id===selected) ?? list.data?.[0];
  return <><div className="page-title page-title-actions"><div><h1>Semanas comerciais</h1><p>Gerencie as coletas semanais do Radar Comercial.</p></div><button className="primary" onClick={() => setCreating(true)}><Plus size={18} />Criar semana</button></div><FormLink /><Feedback error={list.error} />
    {week && <><Field label="Semana dos indicadores"><select value={week.id} onChange={event => setSelected(event.target.value)}>{list.data?.map(item => <option key={item.id} value={item.id}>{weekLabel(item)}</option>)}</select></Field><WeekCounters week={week} /></>}
    <section className="panel">{list.loading ? <Loading /> : <Table headers={['Semana','Período','Abertura / encerramento','Status','Participantes','Respostas','Pendentes','Ações']} empty={!list.data?.length}>{list.data?.map(item => <tr key={item.id}><td>{weekLabel(item)}</td><td>{period(item)}</td><td>{timestamp(item.abertura_em,item.timezone)}<br />{timestamp(item.encerramento_em,item.timezone)}</td><td><span className={`week-status ${item.status}`}>{item.status}</span></td><td>{item.participantes}</td><td>{item.respostas}</td><td>{item.pendentes}</td><td><Link to={`/semanas/${item.id}`}>Detalhes e ações</Link></td></tr>)}</Table>}</section>
    {creating && <CreateWeek onClose={() => setCreating(false)} />}
  </>;
}
function CreateWeek({ onClose }: { onClose: () => void }) {
  const config = useResource<{ timezone: string; dia_envio: number; horario_envio: string; horario_encerramento: string }>('/configuracoes');
  const navigate = useNavigate(); const [busy,setBusy] = useState(false); const [error,setError] = useState('');
  return <Modal title="Criar semana comercial" onClose={onClose} busy={busy}><form onSubmit={async event => {
    event.preventDefault(); const values = new FormData(event.currentTarget); setBusy(true); setError('');
    try { const week = await api<Week>('/semanas',{ method: 'POST',body: JSON.stringify({ data_referencia: values.get('data_referencia'), ...(values.get('abertura_local') ? { abertura_local: values.get('abertura_local') } : {}),...(values.get('encerramento_local') ? { encerramento_local: values.get('encerramento_local') } : {}) }) }); navigate(`/semanas/${week.id}`); }
    catch(error) { setError(errorMessage(error)); } finally { setBusy(false); }
  }}><Field label="Data de referência da semana"><input name="data_referencia" type="date" required /></Field><p className="help">O período comercial será de segunda a sexta-feira da semana ISO desta data. Antecipar a abertura não altera esse período.</p><p>Fuso: {config.data?.timezone ?? 'Carregando…'}</p><Field label="Abertura alternativa (opcional)"><input name="abertura_local" type="datetime-local" /></Field><Field label="Encerramento alternativo (opcional)"><input name="encerramento_local" type="datetime-local" /></Field><p className="help">Sem horários alternativos, serão usados o dia e os horários das configurações atuais. A coleta abre automaticamente quando atingir a data programada.</p><label className="checkbox"><input type="checkbox" required />Confirmo a programação desta coleta.</label><Feedback error={error || config.error} /><div className="form-actions"><button type="button" disabled={busy} onClick={onClose}>Cancelar</button><button className="primary" disabled={busy || config.loading}>{busy ? 'Criando…' : 'Criar semana'}</button></div></form></Modal>;
}
function WeekAction({ week, action, onClose, onSaved }: { week: Week; action: string; onClose: () => void; onSaved: () => void }) {
  const [busy,setBusy] = useState(false); const [error,setError] = useState('');
  const titles: Record<string,string> = { horarios: 'Alterar horários',abrir: 'Abrir coleta',encerrar: 'Encerrar coleta',reabrir: 'Reabrir coleta',cancelar: 'Cancelar coleta' };
  return <Modal title={titles[action] ?? ''} onClose={onClose} busy={busy}><form onSubmit={async event => {
    event.preventDefault(); const data = new FormData(event.currentTarget); setBusy(true); setError('');
    try { const body = { confirmar: true,...(action==='horarios' ? { abertura_local: data.get('abertura_local') } : {}),...(data.get('encerramento_local') ? { encerramento_local: data.get('encerramento_local') } : {}) }; await api(`/semanas/${week.id}${action==='horarios' ? '' : `/${action}`}`,{ method: action==='horarios' ? 'PATCH' : 'POST',body: JSON.stringify(body) }); onSaved(); onClose(); }
    catch(error) { setError(errorMessage(error)); } finally { setBusy(false); }
  }}><p>{weekLabel(week)} · {period(week)}</p><p className="help">Fuso: {week.timezone}. O período comercial e as respostas serão preservados.</p>
    {action==='horarios' && <Field label="Data e horário de abertura"><input name="abertura_local" type="datetime-local" required defaultValue={localInput(week.abertura_em,week.timezone)} /></Field>}
    {['horarios','abrir','reabrir'].includes(action) && <Field label="Data e horário de encerramento"><input name="encerramento_local" type="datetime-local" required defaultValue={localInput(week.encerramento_em,week.timezone)} /></Field>}
    {action==='cancelar' && <p className="radar-warning">A coleta cancelada não aceitará novos envios e não poderá ser reaberta. Os registros serão mantidos.</p>}
    <label className="checkbox"><input type="checkbox" required />Confirmo esta operação administrativa.</label><Feedback error={error} /><div className="form-actions"><button type="button" disabled={busy} onClick={onClose}>Voltar</button><button className="primary" disabled={busy}>{busy ? 'Salvando…' : 'Confirmar'}</button></div></form></Modal>;
}
interface Audit { id: string; acao: string; usuario_nome: string | null; created_at: string; dados_anteriores: unknown; dados_posteriores: unknown }
export function SemanaDetalhes() {
  const [mailParticipant,setMailParticipant]=useState(''); const [automation,setAutomation]=useState(false);
  const { id } = useParams(); const resource = useResource<Week>(`/semanas/${id}`); const [search,setSearch] = useState(''); const [status,setStatus] = useState(''); const [action,setAction] = useState(''); const [change,setChange] = useState<Participant | null>(null); const [include,setInclude] = useState(false); const [success,setSuccess] = useState('');
  const participants = useResource<Participant[]>(`/semanas/${id}/participantes?${new URLSearchParams({ busca: search,...(status ? { status } : {}) })}`);
  const audits = useResource<Audit[]>(`/semanas/${id}/auditoria`);
  const refresh = () => { resource.reload(); participants.reload(); audits.reload(); setSuccess('Alteração registrada com sucesso.'); };
  if (resource.loading) return <Loading />;
  const week = resource.data; if (!week) return <Feedback error={resource.error} />;
  return <><Link to="/semanas">Voltar às semanas</Link><WeekHeading week={week} /><FormLink /><button onClick={()=>setAutomation(true)} disabled={!['PROGRAMADA','ABERTA'].includes(week.status)}>Exceções da automação</button><Feedback error={resource.error || participants.error || audits.error} success={success} /><WeekCounters week={week} />
    <div className="week-actions"><button onClick={() => { resource.reload(); participants.reload(); audits.reload(); }}><RefreshCw size={16} />Atualizar</button>{['PROGRAMADA','ABERTA'].includes(week.status) && <button onClick={() => setAction('horarios')}>Alterar horários</button>}{week.status==='PROGRAMADA' && <button onClick={() => setAction('abrir')}>Abrir coleta</button>}{week.status==='ABERTA' && <><button onClick={() => setAction('encerrar')}>Encerrar coleta</button><button onClick={() => setInclude(true)}>Incluir participante</button></>}{week.status==='ENCERRADA' && <button onClick={() => setAction('reabrir')}>Reabrir coleta</button>}{week.status!=='CANCELADA' && <button onClick={() => setAction('cancelar')}>Cancelar coleta</button>}</div>
    <section className="panel"><div className="filters"><Field label="Buscar participante"><input value={search} placeholder="Nome" onChange={event => setSearch(event.target.value)} /></Field><Field label="Preenchimento"><select value={status} onChange={event => setStatus(event.target.value)}><option value="">Todos</option>{['Respondido','Pendente','Dispensado'].map(value => <option key={value}>{value}</option>)}</select></Field></div>{participants.loading ? <Loading /> : <Table headers={['Nome','Situação','Envio','Contas','Ações']} empty={!participants.data?.length}>{participants.data?.map(item => <tr key={item.id}><td>{item.nome_snapshot}</td><td>{item.situacao}{item.dispensado && item.resposta_id ? ' (dispensado)' : ''}</td><td>{item.enviado_em ? timestamp(item.enviado_em,week.timezone) : '—'}</td><td>{item.quantidade_contas}</td><td><div className="row-actions"><button onClick={()=>setMailParticipant(item.id)}>E-mails</button>{item.resposta_id ? <Link to={`/semanas/${id}/respostas/${item.resposta_id}`}>Ver resposta</Link> : week.status==='ABERTA' && !item.dispensado && <Link to={`/semanas/${id}/preencher/${item.executivo_id}`}>Preencher</Link>}{week.status==='ABERTA' && <button onClick={() => setChange(item)}>{item.dispensado ? 'Reincluir' : 'Dispensar'}</button>}</div></td></tr>)}</Table>}</section>
    <section className="panel form-section audit-section"><h2>Registro de alterações administrativas</h2>{!audits.data?.length && <p>Nenhuma alteração registrada.</p>}{audits.data?.map(entry => <details key={entry.id}><summary>{timestamp(entry.created_at,week.timezone)} · {entry.acao.replaceAll('_',' ')} · {entry.usuario_nome ?? 'Sistema'}</summary><div className="audit-data"><h3>Antes</h3><pre>{JSON.stringify(entry.dados_anteriores,null,2)}</pre><h3>Depois</h3><pre>{JSON.stringify(entry.dados_posteriores,null,2)}</pre></div></details>)}</section>
    {automation && <WeekAutomation week={week} onClose={()=>setAutomation(false)} onSaved={refresh} />}
    {mailParticipant && <ParticipantMail id={mailParticipant} onClose={()=>setMailParticipant('')} onSaved={refresh} />}
    {action && <WeekAction week={week} action={action} onClose={() => setAction('')} onSaved={refresh} />}
    {change && <Confirmation title={change.dispensado ? 'Reincluir participante' : 'Dispensar participante'} description={`${change.nome_snapshot}. Respostas existentes serão preservadas e esta alteração será auditada.`} onClose={() => setChange(null)} onConfirm={async () => { await api(`/semanas/${id}/participantes/${change.id}`,{ method: 'PATCH',body: JSON.stringify({ dispensado: !change.dispensado,confirmar: true }) }); refresh(); }} />}
    {include && <IncludeParticipant week={week} onClose={() => setInclude(false)} onSaved={refresh} />}
  </>;
}
function IncludeParticipant({ week,onClose,onSaved }: { week: Week; onClose: () => void; onSaved: () => void }) {
  const list = useResource<{ id: string; nome: string }[]>('/executivos?ativo=true'); const [busy,setBusy] = useState(false); const [error,setError] = useState('');
  return <Modal title="Incluir participante" onClose={onClose} busy={busy}><form onSubmit={async event => { event.preventDefault(); const data = new FormData(event.currentTarget); setBusy(true); try { await api(`/semanas/${week.id}/participantes`,{ method: 'POST',body: JSON.stringify({ executivo_id: data.get('executivo'),confirmar: true }) }); onSaved(); onClose(); } catch(error) { setError(errorMessage(error)); } finally { setBusy(false); } }}><Field label="Executivo ativo"><select name="executivo" required><option value="">Selecione</option>{list.data?.map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}</select></Field><p className="help">Participantes já cadastrados devem ser reincluídos pela tabela, se dispensados.</p><label className="checkbox"><input type="checkbox" required />Confirmo a inclusão nesta coleta.</label><Feedback error={error || list.error} /><div className="form-actions"><button type="button" onClick={onClose} disabled={busy}>Cancelar</button><button className="primary" disabled={busy || list.loading}>Incluir participante</button></div></form></Modal>;
}
export function RespostaPage() {
  const { id,respostaId,executivoId } = useParams();
  const resource = useResource<Week>(`/semanas/${id}`);
  if (resource.loading) return <Loading />;
  if (!resource.data) return <Feedback error={resource.error} />;
  return respostaId ? <ExistingResponse key={respostaId} week={resource.data} responseId={respostaId} /> : <AdminFill week={resource.data} executiveId={executivoId!} />;
}
function ExistingResponse({ week,responseId }: { week: Week; responseId: string }) {
  const resource = useResource<RadarResponse>(`/semanas/${week.id}/respostas/${responseId}`);
  const [editing,setEditing] = useState(false); const [success,setSuccess] = useState('');
  if (resource.loading) return <Loading />;
  if (!resource.data) return <Feedback error={resource.error} />;
  const response = resource.data;
  return <><Link to={`/semanas/${week.id}`}>Voltar à coleta</Link><WeekHeading week={week} /><h2>{response.nome_snapshot}</h2><p>Envio original: {timestamp(response.enviado_em,week.timezone)} · Última alteração: {timestamp(response.atualizado_em,week.timezone)}</p><Feedback error={resource.error} success={success} />
    {editing ? <AdminResponseEditor week={week} executiveId={response.executivo_id} initial={groupAccounts(response.contas)} response={response} onSaved={() => { setEditing(false); resource.reload(); setSuccess('Resposta atualizada e alteração registrada na auditoria.'); }} onCancel={() => setEditing(false)} /> : <><button onClick={() => setEditing(true)}>Editar resposta{week.status==='CANCELADA' ? ' cancelada' : ''}</button>{categories.map(category => <section className="category-card" key={category}><h2>{labels[category]}</h2>{!response.contas.some(item => item.categoria===category) && <p>Nenhuma conta registrada.</p>}{response.contas.filter(item => item.categoria===category).map((item,index) => <article className="response-account" key={item.id ?? index}><h3>{item.nome_conta}</h3><p className="multiline">{item.observacao || 'Sem observação.'}</p>{category==='POTENCIAL_INVESTIMENTO' && <dl className="money-summary"><dt>Mensal atual</dt><dd>{currency(item.valor_atual_mensal)}</dd><dt>Mensal potencial</dt><dd>{currency(item.valor_potencial_mensal)}</dd><dt>Incremento mensal estimado</dt><dd>{currency(item.incremento_mensal ?? null)}</dd><dt>Campanha pontual</dt><dd>{currency(item.valor_campanha)}</dd></dl>}</article>)}</section>)}</>}
  </>;
}
function AdminFill({ week,executiveId }: { week: Week; executiveId: string }) {
  const participants = useResource<Participant[]>(`/semanas/${week.id}/participantes`); const navigate = useNavigate();
  const person = participants.data?.find(item => item.executivo_id===executiveId);
  return <><Link to={`/semanas/${week.id}`}>Voltar à coleta</Link><WeekHeading week={week} /><h2>Preenchimento administrativo{person ? ` — ${person.nome_snapshot}` : ''}</h2><Feedback error={participants.error} />{participants.loading ? <Loading /> : person && week.status==='ABERTA' && person.situacao==='Pendente' ? <AdminResponseEditor week={week} executiveId={executiveId} initial={emptyGroups()} onSaved={() => navigate(`/semanas/${week.id}`)} /> : <p>Este participante não está pendente em uma coleta aberta.</p>}</>;
}
function AdminResponseEditor({ week,executiveId,initial,response,onSaved,onCancel }: { week: Week; executiveId: string; initial: Groups; response?: RadarResponse; onSaved: () => void; onCancel?: () => void }) {
  const [groups,setGroups] = useState(initial); const [confirm,setConfirm] = useState(false); const [reuse,setReuse] = useState(false); const [busy,setBusy] = useState(false); const [error,setError] = useState(''); const [reason,setReason] = useState(''); const [cancelAllowed,setCancelAllowed] = useState(false); const [emptyAllowed,setEmptyAllowed] = useState(false); const [version,setVersion] = useState(0);
  const total = categories.reduce((count,category) => count+groups[category].length,0);
  const check = (event: FormEvent) => { event.preventDefault(); try { validateGroups(groups); setConfirm(true); setEmptyAllowed(false); } catch(error) { setError(errorMessage(error)); } };
  const save = async () => {
    setBusy(true); setError('');
    try {
      await api(`/semanas/${week.id}/respostas${response ? `/${response.id}` : ''}`,{ method: response ? 'PATCH' : 'POST',body: JSON.stringify(response ? { contas: groups,confirmar: true,atualizado_em: response.atualizado_em,...(week.status==='CANCELADA' ? { autorizar_cancelada: cancelAllowed,motivo: reason } : {}) } : { semana_id: week.id,executivo_id: executiveId,contas: groups,confirmar: true,confirmar_sem_contas: total===0 }) }); onSaved();
    } catch(error) { setError(errorMessage(error)); setConfirm(false); } finally { setBusy(false); }
  };
  return <><form onSubmit={check}><p className="help">O conteúdo anterior será preservado na auditoria. Esta edição não modifica respostas de outras semanas.</p><button type="button" onClick={() => setReuse(true)} disabled={busy}>Reaproveitar última resposta anterior</button><Feedback error={error} /><AccountEditor key={version} value={groups} onChange={setGroups} disabled={busy} />
    {week.status==='CANCELADA' && <section className="panel form-section"><label className="checkbox"><input type="checkbox" checked={cancelAllowed} onChange={event => setCancelAllowed(event.target.checked)} required />Autorizo explicitamente a correção de uma resposta de coleta cancelada.</label><Field label="Motivo da correção"><textarea value={reason} onChange={event => setReason(event.target.value)} required minLength={5} maxLength={500} /></Field></section>}
    <div className="form-actions">{onCancel && <button type="button" onClick={onCancel}>Cancelar edição</button>}<button className="primary" disabled={busy}>Revisar e salvar</button></div></form>
    {confirm && <Modal title={response ? 'Confirmar edição administrativa' : 'Confirmar preenchimento administrativo'} onClose={() => setConfirm(false)} busy={busy}><p>{weekLabel(week)} · {total} conta(s).</p><ul>{categories.map(category => <li key={category}>{labels[category]}: {groups[category].length}</li>)}</ul>{total===0 && <label className="checkbox"><input type="checkbox" checked={emptyAllowed} onChange={event => setEmptyAllowed(event.target.checked)} />Você está enviando o Radar Comercial desta semana sem contas registradas. Deseja continuar?</label>}<p>A operação será registrada na auditoria.</p><div className="form-actions"><button onClick={() => setConfirm(false)} disabled={busy}>Revisar</button><button className="primary" disabled={busy || (total===0 && !emptyAllowed)} onClick={() => void save()}>{busy ? 'Salvando…' : 'Confirmar e salvar'}</button></div></Modal>}
    {reuse && <Confirmation title="Reaproveitar contas anteriores" description="As contas atuais serão substituídas pelas da última resposta enviada em uma semana anterior. O histórico original não será alterado." onClose={() => setReuse(false)} onConfirm={async () => { const data = await api<{ origem: Week | null; contas: Groups }>(`/radar/reaproveitamento?semana_id=${week.id}&executivo_id=${executiveId}`); if (!data.origem) throw new Error('Não há resposta anterior disponível.'); setGroups(data.contas); setVersion(value => value+1); }} />}
  </>;
}
