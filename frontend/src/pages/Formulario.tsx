import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, RefreshCw } from 'lucide-react';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { Confirmation, Feedback, Field, Loading, Modal, errorMessage, useResource } from '../ui';
import { Wizard } from '../radar/Wizard';
import { categories, emptyGroups, labels, period, timestamp, validateGroups, weekLabel, type Groups, type Receipt, type Week } from '../radar/model';
const already = 'Seu Radar Comercial desta semana já foi enviado. Caso precise realizar alguma alteração, entre em contato com o administrador.';
export function FormularioGeral({lockedExecutive}:{lockedExecutive?:string}) {
  const auth = useAuth(); const resource = useResource<{ semana: Week | null }>('/public/radar/semana-atual');
  const participants = useResource<{ id: string; nome: string }[]>('/public/radar/participantes');
  const week = resource.data?.semana; const [selected,setSelected] = useState(lockedExecutive??''); const [groups,setGroups] = useState(emptyGroups);
  const [checking,setChecking] = useState(false); const [eligible,setEligible] = useState(false); const [answered,setAnswered] = useState(false);
  const [error,setError] = useState(''); const [busy,setBusy] = useState(false); const [confirm,setConfirm] = useState(false); const [emptyConfirmed,setEmptyConfirmed] = useState(false);
  const [receipt,setReceipt] = useState<Receipt | null>(null); const [uncertain,setUncertain] = useState(false); const [selectionChange,setSelectionChange] = useState<string | null>(null); const [reuse,setReuse] = useState(false); const [editorVersion,setEditorVersion] = useState(0);
  const canReuse = auth.user?.perfil === 'EXECUTIVO' && auth.user.executivo_id === selected;
  const total = categories.reduce((sum,category) => sum+groups[category].length,0);
  const name = participants.data?.find(item => item.id===selected)?.nome ?? '';
  const scope=`${week?.id??''}:${selected}:${auth.user?.id??''}`;
  const [loadedScope,setLoadedScope]=useState(scope);const sending=useRef(false);
  if(loadedScope!==scope){setLoadedScope(scope);setGroups(emptyGroups());setEligible(false);setAnswered(false);setConfirm(false);setReceipt(null);setUncertain(false);setReuse(false);setEditorVersion(version=>version+1);}
  useEffect(() => {
    if (!selected || !week) { setEligible(false); return; }
    const controller = new AbortController(); setChecking(true); setError(''); setEligible(false);
    api<{ apto: boolean; respondeu: boolean }>(`/public/radar/status/${selected}?semana_id=${week.id}`,{ signal: controller.signal }).then(result => { if (!controller.signal.aborted) { setEligible(result.apto); setAnswered(result.respondeu); } }).catch(error => { if (!controller.signal.aborted) setError(errorMessage(error)); }).finally(() => { if (!controller.signal.aborted) setChecking(false); });
    return () => controller.abort();
  },[selected,week?.id,week?.status,auth.user?.id]);
  const verify = async () => {
    if (!week) return;
    setChecking(true); setError('');
    try { const result = await api<{ apto: boolean; respondeu: boolean }>(`/public/radar/status/${selected}?semana_id=${week.id}`); setAnswered(result.respondeu); setEligible(result.apto); setUncertain(false); if (!result.apto && !result.respondeu) setError('Esta coleta não está disponível para envio. Os dados preenchidos foram mantidos.'); return result; }
    catch(error) { setError(errorMessage(error)); setUncertain(true); }
    finally { setChecking(false); }
  };
  const send = async () => {
    if (!week || sending.current || busy || (total===0 && !emptyConfirmed)) return;
    sending.current=true;setBusy(true); setError('');
    try { const result = await api<Receipt>(canReuse ? '/radar/respostas' : '/public/radar/respostas',{ method: 'POST',body: JSON.stringify({ semana_id: week.id,executivo_id: selected,contas: groups,confirmar_sem_contas: total===0 }) }); setReceipt(result); setConfirm(false); }
    catch(error) { setConfirm(false); setError(errorMessage(error)); if (error instanceof ApiError && (error.status===0 || error.status>=500 || error.status===409)) { setUncertain(true); const status=await verify(); if(!status?.respondeu)setError(errorMessage(error)); } }
    finally { sending.current=false;setBusy(false); }
  };
  const beforeSend = (event: FormEvent) => { event.preventDefault(); if(!event.currentTarget.querySelector('[data-review-ready="true"]'))return;try { validateGroups(groups); setEmptyConfirmed(false); setConfirm(true); } catch(error) { setError(errorMessage(error)); } };
  const select = (value: string) => { setSelected(value); setGroups(emptyGroups()); setEditorVersion(version => version+1); setAnswered(false); setUncertain(false); setError(''); };
  return <div className="radar-public app-layout"><header className="public-header"><div className="app-brand">Radar Comercial<span>METRÓPOLES</span></div><Link to="/login">Área de acesso</Link></header><main className="public-content">
    {resource.loading ? <Loading /> : <><div className="page-title"><p className="overline">ACOMPANHAMENTO SEMANAL</p><h1>{week ? weekLabel(week) : 'Radar Comercial'}</h1>{week && <><p>{period(week)}</p><p><span className={`week-status ${week.status}`}>{week.status}</span> Encerramento: {timestamp(week.encerramento_em,week.timezone)} · {week.timezone}</p></>}</div><Feedback error={resource.error || participants.error || error} />
      {receipt ? <section className="panel form-section receipt"><CheckCircle2 size={40} /><h2>Radar Comercial enviado com sucesso!</h2><p>{receipt.nome} · {weekLabel(receipt.semana)}</p><p>{period(receipt.semana)}</p><p>Enviado em {timestamp(receipt.enviado_em,receipt.semana.timezone)}</p><ul>{categories.map(category => <li key={category}>{labels[category]}: {receipt.quantidades[category]}</li>)}</ul><p>Seu preenchimento foi registrado. Caso precise realizar alguma alteração, entre em contato com o administrador.</p></section>
      : !week || week.suspensa || week.status!=='ABERTA' ? <section className="panel form-section"><h2>{week?.suspensa ? 'Coleta suspensa' : !week ? 'Nenhuma coleta disponível' : week.status==='PROGRAMADA' ? 'Coleta ainda não aberta' : week.status==='CANCELADA' ? 'Coleta cancelada' : 'Coleta encerrada'}</h2>{week?.status==='PROGRAMADA' && <p>Abertura em {timestamp(week.abertura_em,week.timezone)}.</p>}<button onClick={() => { resource.reload(); participants.reload(); }}><RefreshCw size={16} />Verificar disponibilidade</button></section>
      : <><section className="panel form-section"><Field label="Selecione seu nome"><select value={selected} disabled={!!lockedExecutive || busy || uncertain} onChange={event => total>0 ? setSelectionChange(event.target.value) : select(event.target.value)}><option value="">Selecione um executivo</option>{participants.data?.map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}</select></Field><p className="help">{lockedExecutive ? 'Identidade vinculada à sua conta autenticada.' : 'O formulário não exige login. A seleção do nome não verifica a identidade de quem preenche.'}</p></section>
        {checking && <Loading />}{answered ? <Feedback success={already} /> : selected && eligible && <form onSubmit={beforeSend} className="radar-form">
          {canReuse ? <button type="button" onClick={() => setReuse(true)}>Reaproveitar minha última resposta</button> : <p className="help">O reaproveitamento de respostas anteriores não está disponível no acesso público. Seus dados históricos permanecem protegidos.</p>}
          <Wizard key={`${selected}-${week.id}-${editorVersion}`} week={week} executive={name} value={groups} onChange={setGroups} disabled={busy || uncertain || checking} draftPath={canReuse?`/radar/rascunho/${week.id}?executivo_id=${selected}`:undefined}/>

        </form>}
        {selected && !answered && !checking && (!eligible || uncertain) && <div className="panel form-section"><p>{uncertain ? 'Não foi possível confirmar o resultado do envio. Seus dados foram mantidos. Verifique antes de tentar novamente.' : 'Verifique se você está apto a responder esta coleta.'}</p><button disabled={checking} onClick={() => void verify()}>Verificar situação do envio</button></div>}
      </>}
    </>}
  </main><footer className="public-footer">Radar Comercial | Metrópoles<span>desenvolvido por daniel</span></footer>
    {confirm && week && <Modal title="Confirmar envio" onClose={() => setConfirm(false)} busy={busy}><p><strong>{name}</strong> · {weekLabel(week)}</p><ul>{categories.map(category => <li key={category}>{labels[category]}: {groups[category].length}</li>)}</ul><p>Total: {total} conta(s).</p>{total===0 && <label className="checkbox"><input type="checkbox" checked={emptyConfirmed} onChange={event => setEmptyConfirmed(event.target.checked)} />Você está enviando o Radar Comercial desta semana sem contas registradas. Deseja continuar?</label>}<div className="form-actions"><button disabled={busy} onClick={() => setConfirm(false)}>Revisar</button><button className="primary" disabled={busy || (total===0 && !emptyConfirmed)} onClick={() => void send()}>{busy ? 'Enviando…' : 'Confirmar envio'}</button></div></Modal>}
    {selectionChange!==null && <Confirmation title="Trocar executivo" description="Ao trocar o executivo, as contas ainda não enviadas serão limpas. Deseja continuar?" onClose={() => setSelectionChange(null)} onConfirm={async () => select(selectionChange)} />}
    {reuse && week && <Confirmation title="Reaproveitar última resposta" description="As contas do rascunho serão substituídas pelas da sua última resposta anterior. O histórico será preservado." onClose={() => setReuse(false)} onConfirm={async () => { const result = await api<{ origem: Week | null; contas: Groups }>(`/radar/reaproveitamento?semana_id=${week.id}&executivo_id=${selected}`); if (!result.origem) throw new Error('Não há resposta anterior disponível.'); setGroups(result.contas); }} />}
  </div>;
}
