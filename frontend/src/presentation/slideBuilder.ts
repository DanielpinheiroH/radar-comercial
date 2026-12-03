import { currency } from '../radar/model';
import { allSections, sectionTitle, type AccountFragment, type Measure, type Section, type Slide, type Snapshot } from './model';
export const CONTENT_HEIGHT=592;
export const TEXT_WIDTH=1376;
export const fallbackMeasure:Measure=(text,size)=>Array.from(text).reduce((sum,char)=>sum+(char==='\t'?4:1)*size,0);
// Retain every code point, including whitespace and explicit line endings. No ellipsis.
export function wrapText(text:string,width:number,size:number,measure:Measure=fallbackMeasure):string[] {
  if(!text) return [];
  const lines:string[]=[];let line='';
  for(const {segment} of new Intl.Segmenter('pt-BR',{granularity:'grapheme'}).segment(text)) {
    if(segment==='\n'||segment==='\r\n'||segment==='\r'){lines.push(line+segment);line='';continue;}
    if(line&&measure((line+segment).replaceAll('\t','    '),size)>width){lines.push(line);line='';}
    line+=segment;
  }
  if(line)lines.push(line);return lines;
}
export function accountFragments(account:NonNullable<Snapshot['contas']>[number],consolidated:boolean,measure:Measure):AccountFragment[] {
  const nameLines=wrapText(account.nome_conta,TEXT_WIDTH,28,measure);
  const executiveLines=consolidated?wrapText(account.executivo_nome,TEXT_WIDTH,22,measure):[];
  const financial=account.categoria==='POTENCIAL_INVESTIMENTO';
  const base=28+nameLines.length*34+executiveLines.length*28+(financial?112:0)+24;
  const lines=wrapText((account.anunciantes?.length?'Anunciantes: '+account.anunciantes.join(', ')+'\n':'')+(account.observacao??''),TEXT_WIDTH,24,measure);
  const needsContinuation=base+Math.max(lines.length,1)*32>CONTENT_HEIGHT;
  const maxLines=Math.max(1,Math.floor((CONTENT_HEIGHT-base-(needsContinuation?24:0))/32));
  const chunks:string[][]=[];for(let i=0;i<lines.length;i+=maxLines)chunks.push(lines.slice(i,i+maxLines));if(!chunks.length)chunks.push([]);
  return chunks.map((noteLines,index)=>({account,nameLines,executiveLines,noteLines,text:noteLines.join(''),part:index+1,parts:chunks.length,height:base+Math.max(noteLines.length,1)*32+(chunks.length>1?24:0)}));
}
const categorySections:Partial<Record<Section,string>>={oportunidades:'OPORTUNIDADES',projetos:'PROJETOS_ESPECIAIS',travadas:'CONTAS_TRAVADAS',potencial:'POTENCIAL_INVESTIMENTO',novas:'NOVAS_CONTAS_RADAR'};
export function buildSlides(snapshot:Snapshot,measure:Measure=fallbackMeasure):Slide[] {
  if(!snapshot.semana)return [];
  const slides:Slide[]=[];
  for(const section of allSections.filter(id=>snapshot.secoes.includes(id))) {
    const pages:Omit<Slide,'id'|'section'|'title'|'page'|'pages'>[]=[];
    const category=categorySections[section];
    if(category) {
      const records=(snapshot.contas??[]).filter(row=>row.categoria===category);
      let current:AccountFragment[]=[];let height=0;
      const max=section==='potencial'?3:4;
      for(const record of records)for(const fragment of accountFragments(record,!snapshot.escopo.executivo_id,measure)) {
        if(current.length&&(current.length>=max||height+16+fragment.height>CONTENT_HEIGHT)){pages.push({accounts:current});current=[];height=0;}
        current.push(fragment);height+=fragment.height+(current.length>1?16:0);
      }
      if(current.length)pages.push({accounts:current});
    } else if(section==='comparativo') {
      const items=snapshot.comparativo?.itens??[];
      // One record per slide leaves room for long account/executive names and changes.
      for(const item of items)pages.push({comparison:[item]});
    } else if(section==='resumo') {
      const t=snapshot.totais;const f=snapshot.preenchimento;
      const facts=[`${f.respondidos} de ${f.previstos} participantes previstos responderam.`,...(t?[`${t.oportunidades} oportunidades · ${t.travadas} contas travadas · ${t.potenciais} potenciais de investimento · ${t.novas} novas contas no radar.`,
        ...(snapshot.semana.versao_formulario===2?[`${t.projetos} projetos especiais. Total potencial informado: ${currency(t.total_v2)}.`, `Possível aumento: ${currency(t.aumento_v2)}. Estimativas declaradas, não receita contratada.`]:[`Mensal potencial: ${t.potencial===null?'sem valores informados':currency(t.potencial)}.`,
        `Incremento mensal estimado: ${t.incremento===null?'sem pares completos':currency(t.incremento)}. Campanhas pontuais: ${t.campanha===null?'sem valores informados':currency(t.campanha)}.`])]:[]),...(snapshot.resumo??[])];
      let bullets:string[]=[];let lines=0;
      for(const fact of facts){const length=wrapText(fact,1320,30,measure).length;if(bullets.length&&(lines+length>10||bullets.length>=4)){pages.push({bullets});bullets=[];lines=0;}bullets.push(fact);lines+=length;}
      if(bullets.length)pages.push({bullets});
    } else if(section==='preenchimento') {
      const participants=snapshot.escopo.perfil==='EXECUTIVO'?(snapshot.participantes??[]):(snapshot.participantes??[]).filter(row=>row.situacao==='Pendente');
      pages.push({participants:[]});
      let list:typeof participants=[];let height=0;
      for(const participant of participants) {
        const rowHeight=Math.max(95,wrapText(participant.nome,1180,28,measure).length*36.4+40);
        if(list.length&&(list.length===4||height+rowHeight>532)){pages.push({participants:list});list=[];height=0;}
        list.push(participant);height+=rowHeight;
      }
      if(list.length)pages.push({participants:list});
    }
    if(!pages.length)pages.push({});
    pages.forEach((page,index)=>slides.push({...page,id:`${section}:${index}`,section,title:sectionTitle(section),page:index+1,pages:pages.length}));
  }
  return slides;
}
export function preserveSection(previous:Slide|undefined,next:Slide[]) {
  if(!previous)return 0;const exact=next.findIndex(slide=>slide.id===previous.id);if(exact>=0)return exact;
  const section=next.findIndex(slide=>slide.section===previous.section);return Math.max(0,section);
}
export function move(index:number,total:number,action:'next'|'previous'|'first'|'last') {
  const end=Math.max(0,total-1);return action==='first'?0:action==='last'?end:Math.max(0,Math.min(end,index+(action==='next'?1:-1)));
}
export function autoStep(index:number,total:number,loop:boolean) {
  if(total<2)return {index:0,playing:false};
  const next=index+1>=total?(loop?0:total-1):index+1;
  return {index:next,playing:loop||next<total-1};
}
export function shortcutAction(key:string,context:{repeat?:boolean;modified?:boolean;editable?:boolean;button?:boolean}={}) {
  if(context.repeat||context.modified||context.editable||(context.button&&[' ','Enter'].includes(key)))return null;
  const keys:Record<string,'next'|'previous'|'first'|'last'|'fullscreen'|'play'|'exit'>={ArrowRight:'next',PageDown:'next',' ':'next',ArrowLeft:'previous',PageUp:'previous',Home:'first',End:'last',f:'fullscreen',F:'fullscreen',p:'play',P:'play',Escape:'exit'};
  return keys[key]??null;
}
export function browserMeasure():Measure {
  const context=document.createElement('canvas').getContext('2d');
  if(!context)return fallbackMeasure;
  return (text,size)=>{context.font=`${size===28?'600':'400'} ${size}px Arial`;return context.measureText(text).width;};
}
