import type { Aggregate, Comparison, DashboardData, Evolution, Fill, RecordRow } from '../analytics/model';
import type { Week } from '../radar/model';
export const sectionDefinitions=[
  ['capa','Capa'],['panorama','Panorama comercial'],['oportunidades','Oportunidades'],['projetos','Projetos especiais'],['travadas','Contas travadas'],['potencial','Potencial para aumentar o investimento'],['novas','Contas que entraram no radar'],['financeiro','Panorama financeiro'],['evolucao','Evolução comercial'],['comparativo','Comparativo semanal'],['resumo','Resumo executivo'],['preenchimento','Controle de preenchimento'],['encerramento','Encerramento'],
] as const;
export type Section=typeof sectionDefinitions[number][0];
export const allSections=sectionDefinitions.map(([id])=>id);
export const intervals=[5,10,15,20,30] as const;
export interface Settings {ano:string;semana_id:string;executivo_id:string;janela:'4'|'8'|'12';canceladas:boolean;secoes:Section[];automatico:boolean;intervalo:number;repetir:boolean}
export function readSettings(params:URLSearchParams):Settings {
  const list=params.has('secoes')?params.get('secoes')!.split(',').filter((key):key is Section=>allSections.includes(key as Section)):allSections;
  return {ano:params.get('ano')??'',semana_id:params.get('semana_id')??'',executivo_id:params.get('executivo_id')??'',janela:['4','8','12'].includes(params.get('janela')??'')?params.get('janela') as Settings['janela']:'8',canceladas:params.get('canceladas')==='1',secoes:[...new Set(list)],automatico:params.get('automatico')==='1',intervalo:intervals.includes(Number(params.get('intervalo')) as typeof intervals[number])?Number(params.get('intervalo')):15,repetir:params.get('repetir')==='1'};
}
export function settingsQuery(settings:Settings,player=false) {
  const query=new URLSearchParams();for(const key of ['ano','semana_id','executivo_id','janela'] as const)if(settings[key])query.set(key,settings[key]);
  query.set('secoes',settings.secoes.join(','));if(settings.canceladas)query.set('canceladas','1');
  if(player){query.set('automatico',settings.automatico?'1':'0');query.set('intervalo',String(settings.intervalo));query.set('repetir',settings.repetir?'1':'0');}return query.toString();
}
export interface Snapshot {
  semana:Week|null;consultado_em:string;secoes:Section[];escopo:{executivo_id:string|null;nome:string;perfil:'ADMIN'|'GESTOR'|'EXECUTIVO'};preenchimento:Fill;
  totais?:Aggregate;anterior?:DashboardData['anterior'];nomes_sobrepostos?:number;resumo?:string[];evolucao?:Evolution[];comparativo?:Comparison;contas?:RecordRow[];participantes?:{executivo_id:string;nome:string;situacao:string}[];
}
export interface AccountFragment {account:RecordRow;nameLines:string[];executiveLines:string[];noteLines:string[];text:string;part:number;parts:number;height:number}
export interface Slide {id:string;section:Section;title:string;page:number;pages:number;accounts?:AccountFragment[];bullets?:string[];comparison?:Comparison['itens'];participants?:NonNullable<Snapshot['participantes']>}
export type Measure=(text:string,size:number)=>number;
const slideTitles:Partial<Record<Section,string>>={panorama:'Panorama da semana',comparativo:'O que mudou nesta semana',preenchimento:'Adesão ao Radar Comercial',evolucao:'Evolução comercial semanal'};
export const sectionTitle=(section:Section)=>slideTitles[section]??sectionDefinitions.find(([id])=>id===section)![1];
