import { Link, useParams } from 'react-router-dom';
import { Feedback, useResource } from '../ui';
import { Filters, Pager, RecordList, Records, Skeleton, useFilters } from './components';
import type { Page, RecordRow } from './model';
import { dateBR } from '../radar/model';
export function History() {return <div className="analytics"><div className="page-title"><p className="overline">MEMÓRIA COMERCIAL</p><h1>Histórico comercial</h1><p>Consulte a evolução das contas e respostas registradas no Radar Comercial.</p></div><Filters history/><RecordList/></div>;}
export function AccountHistory() {
  const {id}=useParams();const {params,update}=useFilters();
  const resource=useResource<Page<RecordRow>&{conta:RecordRow;ultima_ocorrencia?:string}>(`/historico/contas/${id}?${params}`);
  return <div className="analytics"><div className="page-title"><p className="overline">HISTÓRICO POR CONTA</p><h1>{!resource.loading?resource.data?.conta.nome_conta??'Histórico da conta':'Histórico da conta'}</h1><Link to="/historico">Voltar ao histórico comercial</Link></div><Feedback error={resource.error}/>{resource.loading?<Skeleton/>:!resource.error&&resource.data&&<><section className="panel"><h2>{resource.data.conta.executivo_nome}</h2><p>Registros em ordem cronológica, do mais recente ao mais antigo. {resource.data.ultima_ocorrencia&&`Última ocorrência: ${dateBR(resource.data.ultima_ocorrencia)}.`}</p><p className="help">O vínculo de origem tem prioridade. A associação por nome normalizado é apenas uma aproximação e pode reunir registros ambíguos do mesmo executivo. Não existe cadastro mestre de anunciantes; executivos diferentes não são mesclados.</p><label><input type="checkbox" checked={params.get('canceladas')==='1'} onChange={e=>update({canceladas:e.target.checked?'1':''})}/> Incluir coletas canceladas</label></section><section className="panel"><Records items={resource.data.itens}/><Pager total={resource.data.total}/></section></>}</div>;
}
