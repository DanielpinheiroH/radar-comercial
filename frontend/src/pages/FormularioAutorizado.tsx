import { useEffect,useRef,useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { Feedback,Loading,Modal,errorMessage,useResource } from '../ui';
import { Wizard } from '../radar/Wizard';
import { categories,emptyGroups,labels,period,timestamp,validateGroups,weekLabel,type Receipt,type Week } from '../radar/model';
import { FormularioGeral } from './Formulario';

// Capture once in memory and immediately remove credentials from the browser history.
const fragment=new URLSearchParams(window.location.hash.slice(1));
const query=new URLSearchParams(window.location.search);
let incomingToken=fragment.get('token')??query.get('token');
if(incomingToken){query.delete('token');window.history.replaceState(null,'',window.location.pathname+(query.size?`?${query}`:''));}
let exchange:Promise<unknown>|null=null;
function exchangeToken(){if(incomingToken){const token=incomingToken;incomingToken=null;exchange=api('/public/radar/autorizar',{method:'POST',body:JSON.stringify({token})});}return exchange??Promise.resolve();}
export function Formulario(){
  const mode=useResource<{modo:'GERAL'|'INDIVIDUAL'}>('/public/radar/modo');const auth=useAuth();
  if(mode.loading)return <Loading />;if(mode.error)return <Feedback error={mode.error} />;
  if(mode.data?.modo==='GERAL')return <FormularioGeral />;
  if(auth.user?.perfil==='EXECUTIVO'&&!incomingToken&&!exchange)return <FormularioGeral lockedExecutive={auth.user.executivo_id??undefined} />;
  return <AuthorizedForm />;
}
interface Authorization {nome:string;semana:Week;participante_id:string}
function AuthorizedForm(){
  const sending=useRef(false);
  const [data,setData]=useState<Authorization|null>(null);const [groups,setGroups]=useState(emptyGroups);const [loading,setLoading]=useState(true);const [error,setError]=useState('');const [busy,setBusy]=useState(false);const [confirm,setConfirm]=useState(false);const [empty,setEmpty]=useState(false);const [receipt,setReceipt]=useState<Receipt|null>(null);
  useEffect(()=>{let live=true;void exchangeToken().then(()=>api<Authorization>('/public/radar/autorizacao')).then(result=>{if(live){setData(result);setGroups(emptyGroups());}}).catch(error=>{if(live)setError(errorMessage(error));}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};},[]);
  const total=categories.reduce((sum,key)=>sum+groups[key].length,0);
  return <div className="radar-public app-layout"><header className="public-header"><div className="app-brand">Radar Comercial<span>METRÓPOLES</span></div><Link to="/login">Área de acesso</Link></header><main className="public-content"><h1>Radar Comercial</h1><Feedback error={error} />{loading?<Loading />:receipt?<section className="panel form-section"><h2>Radar Comercial enviado com sucesso!</h2><p>{receipt.nome} · {weekLabel(receipt.semana)}</p><p>{timestamp(receipt.enviado_em,receipt.semana.timezone)}</p><p>Seu preenchimento foi registrado. Para alterações, entre em contato com o administrador.</p></section>:!data?<section className="panel form-section"><h2>Acesso individual</h2><p>Acesse o link pessoal recebido por e-mail. Se ele estiver expirado ou já tiver sido utilizado, solicite orientação ao administrador.</p><Link to="/login">Entrar com minha conta de executivo</Link></section>:<><section className="panel form-section"><h2>{data.nome}</h2><p>{weekLabel(data.semana)} · {period(data.semana)}</p><p>Encerramento: {timestamp(data.semana.encerramento_em,data.semana.timezone)}</p><p>Este acesso é pessoal e temporário. Não compartilhe seu link.</p></section><form onSubmit={event=>{event.preventDefault();if(!event.currentTarget.querySelector('[data-review-ready="true"]'))return;try{validateGroups(groups);setEmpty(false);setConfirm(true);}catch(error){setError(errorMessage(error));}}}><Wizard key={`${data.semana.id}-${data.participante_id}`} week={data.semana} executive={data.nome} value={groups} onChange={setGroups} disabled={busy} draftPath={`/public/radar/rascunho?participante_id=${data.participante_id}&semana_id=${data.semana.id}`}/></form></>}
  {confirm&&data&&<Modal title="Confirmar envio" onClose={()=>setConfirm(false)} busy={busy}><p>{data.nome} · {weekLabel(data.semana)}</p><ul>{categories.map(key=><li key={key}>{labels[key]}: {groups[key].length}</li>)}</ul>{!total&&<label className="checkbox"><input type="checkbox" checked={empty} onChange={event=>setEmpty(event.target.checked)} />Confirmo o envio sem contas registradas.</label>}<p>Confirme que revisou as informações. O envio será único.</p><div className="form-actions"><button disabled={busy} onClick={()=>setConfirm(false)}>Voltar à revisão</button><button className="primary" disabled={busy||!total&&!empty} onClick={async()=>{if(sending.current)return;sending.current=true;setBusy(true);setError('');try{const result=await api<Receipt>('/public/radar/resposta-autorizada',{method:'POST',body:JSON.stringify({participante_id:data.participante_id,semana_id:data.semana.id,contas:groups,confirmar_sem_contas:!total,confirmar:true})});setReceipt(result);setConfirm(false);}catch(error){setError(errorMessage(error));setConfirm(false);}finally{sending.current=false;setBusy(false);}}}>{busy?'Enviando…':'Confirmar envio'}</button></div></Modal>}</main><footer className="public-footer">Radar Comercial | Metrópoles</footer></div>;
}
