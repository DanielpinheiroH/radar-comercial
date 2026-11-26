import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { Feedback, Field, Table, useResource } from '../ui';
import { categories, labels, currency, dateBR, timestamp, weekLabel } from '../radar/model';
import type { Options, Page, RecordRow } from './model';

export function Skeleton() { return <div className="analytics-skeleton" role="status" aria-label="Carregando indicadores"><span/><span/><span/><span/></div>; }
export function useFilters() {
  const [params,setParams]=useSearchParams();
  const update=(changes:Record<string,string>)=>{const next=new URLSearchParams(params);next.delete('pagina');for(const [key,value] of Object.entries(changes)) {if(value)next.set(key,value);else next.delete(key);}setParams(next);};
  return {params,update,clear:()=>setParams({})};
}
export function Filters({history=false,lockedWeek=false}:{history?:boolean;lockedWeek?:boolean}) {
  const {params,update,clear}=useFilters();const {user}=useAuth();
  const optionQuery=new URLSearchParams();for(const key of ['ano','canceladas','executivo_id']) if(params.has(key)) optionQuery.set(key,params.get(key)!);
  const resource=useResource<Options>(`/historico/filtros?${optionQuery}`);
  const [custom,setCustom]=useState(params.has('inicio'));
  const submit=(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();const data=new FormData(event.currentTarget);update({inicio:String(data.get('inicio')),fim:String(data.get('fim'))});};
  return <section className="panel analytics-filters" aria-label="Filtros comerciais"><Feedback error={resource.error}/><div className="filter-grid">
    <Field label="Ano ISO"><select value={params.get('ano')??''} disabled={lockedWeek} onChange={e=>update({ano:e.target.value,semana_id:''})}><option value="">Todos os anos</option>{resource.data?.anos.map(year=><option key={year}>{year}</option>)}</select></Field>
    <Field label="Semana comercial"><select value={params.get('semana_id')??''} disabled={lockedWeek} onChange={e=>update({semana_id:e.target.value})}><option value="">{history?'Todas as semanas':'Seleção automática'}</option>{resource.data?.semanas.map(week=><option key={week.id} value={week.id}>{weekLabel(week)} · {week.status}</option>)}</select></Field>
    <Field label="Executivo"><select value={user?.perfil==='EXECUTIVO'?user.executivo_id??'':params.get('executivo_id')??''} disabled={user?.perfil==='EXECUTIVO'} onChange={e=>update({executivo_id:e.target.value})}>{user?.perfil!=='EXECUTIVO'&&<option value="">Todos os executivos</option>}{resource.data?.executivos.map(person=><option key={person.id} value={person.id}>{person.nome}</option>)}</select></Field>
    <Field label="Categoria"><select value={params.get('categoria')??''} onChange={e=>update({categoria:e.target.value})}><option value="">Todas as categorias</option>{categories.map(category=><option key={category} value={category}>{labels[category]}</option>)}</select></Field>
    {!history&&<Field label="Evolução histórica"><select value={custom?'custom':params.get('janela')??'8'} onChange={e=>{setCustom(e.target.value==='custom');if(e.target.value!=='custom')update({janela:e.target.value,inicio:'',fim:''});}}><option value="4">Últimas 4 semanas</option><option value="8">Últimas 8 semanas</option><option value="12">Últimas 12 semanas</option><option value="custom">Período personalizado</option></select></Field>}
    {history&&<Field label="Situação da coleta"><select value={params.get('situacao_coleta')??''} onChange={e=>update({situacao_coleta:e.target.value,...(e.target.value==='CANCELADA'?{canceladas:'1'}:{})})}><option value="">Todas as situações</option>{['PROGRAMADA','ABERTA','ENCERRADA','CANCELADA'].map(status=><option key={status}>{status}</option>)}</select></Field>}
  </div>{(custom||history)&&<form className="filter-dates" onSubmit={submit}><Field label="Início do intervalo"><input name="inicio" type="date" required defaultValue={params.get('inicio')??''}/></Field><Field label="Fim do intervalo"><input name="fim" type="date" required defaultValue={params.get('fim')??''}/></Field><button type="submit">Aplicar intervalo</button><small>Até 104 semanas. Datas agrupadas pela semana ISO.</small></form>}
  <div className="filter-actions"><label><input type="checkbox" checked={params.get('canceladas')==='1'} onChange={e=>update({canceladas:e.target.checked?'1':'',situacao_coleta:params.get('situacao_coleta')==='CANCELADA'?'':params.get('situacao_coleta')??''})}/> Incluir coletas canceladas</label><button onClick={()=>{setCustom(false);clear();}}>Limpar filtros</button></div></section>;
}
export function Pager({total}:{total:number}) {
  const {params,update}=useFilters();const page=Number(params.get('pagina')??1);const size=Number(params.get('tamanho')??25);const pages=Math.max(1,Math.ceil(total/size));
  return <div className="pagination"><span>{total.toLocaleString('pt-BR')} registro(s) · Página {page} de {pages}</span><label>Por página <select aria-label="Registros por página" value={size} onChange={e=>update({tamanho:e.target.value})}>{[25,50,100].map(n=><option key={n}>{n}</option>)}</select></label><button disabled={page<=1} onClick={()=>update({pagina:String(page-1)})}>Anterior</button><button disabled={page>=pages} onClick={()=>update({pagina:String(page+1)})}>Próxima</button></div>;
}
export function Records({items}:{items:RecordRow[]}) {
  const {params}=useFilters(); const cancelled=params.get('canceladas')==='1'?'?canceladas=1':'';
  return <Table empty={!items.length} headers={['Conta e observação','Categoria','Executivo','Semana','Mensal atual','Mensal potencial','Incremento mensal','Campanha pontual','Registro']}>
    {items.map(row=><tr key={row.id}><td><Link to={`/historico/contas/${row.id}${cancelled}`}>{row.nome_conta}</Link><p className="record-note">{row.observacao||'Sem observação'}</p>{row.associacao&&<small>{row.associacao}</small>}{row.alteracoes&&<small className="block">{row.alteracoes.join(", ")||"Sem mudanças identificadas"}</small>}</td><td>{labels[row.categoria]}</td><td>{row.executivo_nome}</td><td><Link to={`/historico/semanas/${row.semana_id}${row.status==='CANCELADA'?'?canceladas=1':''}`}>{row.ano_iso} · S{row.semana_iso}</Link><small className="block">{row.status}</small></td><td>{currency(row.valor_atual_mensal)}</td><td>{currency(row.valor_potencial_mensal)}</td><td>{currency(row.incremento_mensal)}</td><td>{currency(row.valor_campanha)}</td><td>{timestamp(row.registrado_em,row.timezone)}</td></tr>)}
  </Table>;
}
export function RecordList({query}:{query?:string}) {
  const {params,update}=useFilters();const resource=useResource<Page<RecordRow>>(`/historico?${query??params.toString()}`);
  return <section className="panel"><div className="list-controls"><form onSubmit={event=>{event.preventDefault();update({busca:String(new FormData(event.currentTarget).get('busca')??'')});}}><Field label="Buscar nome da conta"><input name="busca" key={params.get('busca')??''} defaultValue={params.get('busca')??''} maxLength={200} placeholder="Nome do anunciante"/></Field><button type="submit">Buscar</button></form><Field label="Ordenar por"><select value={params.get('ordem')??'semana'} onChange={e=>update({ordem:e.target.value})}>{Object.entries({semana:'Semana',conta:'Conta',executivo:'Executivo',categoria:'Categoria',atual:'Mensal atual',potencial:'Mensal potencial',incremento:'Incremento mensal',campanha:'Campanha pontual'}).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></Field><Field label="Direção"><select value={params.get('direcao')??'desc'} onChange={e=>update({direcao:e.target.value})}><option value="desc">Decrescente</option><option value="asc">Crescente</option></select></Field></div>
  <Feedback error={resource.error}/>{resource.loading?<Skeleton/>:!resource.error&&resource.data&&<><Records items={resource.data.itens}/><Pager total={resource.data.total}/></>}<p className="help">O histórico reflete as correções administrativas atuais. Valores mensais e pontuais permanecem separados.</p></section>;
}
export const dateRange=(start:string,end:string)=>`${dateBR(start)} a ${dateBR(end)}`;
