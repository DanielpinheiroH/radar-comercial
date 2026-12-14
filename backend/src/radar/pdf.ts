import PDFDocument from 'pdfkit';
import {createRequire} from 'node:module';
import {categories} from './validation.js';
import {names,records,period,label,count,metrics,financeValues,groups,type collections} from './commercial.js';

const resolve=createRequire(import.meta.url).resolve;
const red='#C8102E',ink='#18181B',gray='#71717A',line='#E4E4E7',pale='#F4F4F5',white='#FFFFFF',green='#15803D';
const titles=['Oportunidades','Projetos especiais enviados nessa semana','Contas travadas',
  'Potencial para aumentar o investimento','Contas novas que entraram no radar'];
const rate=(n:number|null)=>n===null?'—':n.toLocaleString('pt-BR',{style:'percent',maximumFractionDigits:2});
const money=(n:string|null)=>n===null?'—':'R$ '+BigInt(n.split('.')[0]!).toLocaleString('pt-BR')+','+(n.split('.')[1]??'00');
const left=36,width=523,end=786;
export function commercialPdf({rows,individual,period:scope}:Awaited<ReturnType<typeof collections>>){
  const doc=new PDFDocument({size:'A4',margin:0,autoFirstPage:false,info:{Title:'Radar Comercial | Metrópoles',Author:'Metrópoles'}});
  for(const weight of [400,700])doc.registerFont(String(weight),resolve('@fontsource/inter/files/inter-latin-'+weight+'-normal.woff'));
  const people=rows.flatMap(w=>w.people), totals=count(people);
  const reference=individual&&rows[0]?label(rows[0])+'   /   '+period(rows[0]):scope+'   /   '+rows.length+(rows.length===1?' semana':' semanas');
  let y=0,page=0;
  function box(x:number,top:number,w:number,h:number,color:string){
    doc.rect(x,top,w,h).fill(color);
  }
  function font(size:number,bold:boolean){
    return doc.font(bold?'700':'400').fontSize(size);
  }
  function text(value:string,x:number,top:number,size=10,bold=false,color=ink){
    font(size,bold).fillColor(color).text(value,x,top,{lineBreak:false});
  }
  function wrap(value:string,max:number,size=10,bold=false){
    const lines:string[]=[];
    const fits=(s:string)=>font(size,bold).widthOfString(s)<=max;
    for(const paragraph of value.replace(/\r\n?/g,'\n').replaceAll('\t','    ').split('\n')){
      let current='';
      for(const word of paragraph.match(/\S+| +/gu)??[]){
        if(!fits(current+word)){
          if(current.trim())lines.push(current.trimEnd());
          current='';
          if(!word.trim())continue;
          if(!fits(word)){
            for(const c of word){
              if(!fits(current+c)){lines.push(current);current='';}
              current+=c;
            }
            continue;
          }
        }
        current+=word;
      }
      lines.push(current.trimEnd());
    }
    return lines;
  }
  function next(){
    doc.addPage();page++;
    box(left,803,width,1,line);
    text('Radar Comercial | Metrópoles',left,810,8,true);
    text(reference,205,810,8,false,gray);
    text('Pág. '+page,506,810,8,true);
    text('Uso interno — Informações comerciais.',left,822,7,false,gray);
    if(page>1){
      text('METRÓPOLES  |  RADAR COMERCIAL',left,21,9,true,red);
      box(left,40,width,1,line);y=51;
    }
  }
  function band(value:string,bg:string,color=ink,size=10){
    const lines=wrap(value,width-20,size,true);
    box(left,y,width,12+lines.length*14,bg);
    for(const [i,l] of lines.entries())text(l,left+10,y+6+14*i,size,true,color);
    y+=12+14*lines.length;
  }
  let section='00 — Resumo executivo';
  function heading(){text(section,left,y,16,true);y+=30;}
  next();
  box(0,0,596,126,ink);box(0,126,596,4,red);
  text('METRÓPOLES',left,18,12,true,white);
  text('INTELIGÊNCIA COMERCIAL',425,21,9,true,white);
  text('Radar Comercial',left,41,27,true,white);
  text(individual?'Relatório semanal de acompanhamento':'Relatório comercial consolidado',left,80,11,false,white);
  text(reference,left,99,10,true,white);
  y=149;heading();
  const [expected,received,pending,ratio]=metrics(people);
  const labels=individual?['Participantes esperados','Responderam','Respostas pendentes','Participação']:['Participações previstas','Respostas recebidas','Respostas pendentes','Participação geral'];
  [expected,received,pending,rate(ratio)].forEach((value,i)=>{
    const x=left+i*133;
    box(x,y,124,58,pale);
    text(labels[i]!,x+7,y+8,8,true);
    text(String(value),x+7,y+22,19,true,i===1||i===3?green:ink);
  });
  y+=66;
  if(!individual){text('Participações acumuladas por semana. Um executivo pode participar em várias semanas.',left,y,9,false,gray);y+=18;}
  y+=6;text('Movimentações comerciais',left,y,13,true);y+=26;
  const max=Math.max(1,...totals.slice(0,5));
  names.forEach((n,i)=>{
    text('0'+(i+1),left,y,9,true,red);text(n,left+24,y,10);
    box(212,y+3,292,7,pale);
    if(totals[i])box(212,y+3,292*totals[i]!/max,7,red);
    text(String(totals[i]),515,y,10,true);y+=21;
  });
  band('TOTAL DE REGISTROS COMERCIAIS     '+totals[5],ink,white);y+=16;
  function table(title:string,headers:string[],widths:number[],data:string[][]){
    function start(){
      band(title,red,white);
      row(headers,true);
    }
    function row(values:string[],header=false){
      const lines=values.map((v,i)=>wrap(v,widths[i]!-9,8.5,header));
      const height=10+Math.max(...lines.map(l=>l.length))*12;
      if(y+height>end){next();heading();start();}
      if(header)box(left,y,width,height,pale);
      let x=left;
      lines.forEach((ls,i)=>{
        ls.forEach((l,j)=>text(l,x+4,y+5+j*12,8.5,header,l==='Respondido'?green:ink));
        x+=widths[i]!;
      });
      y+=height;box(left,y-1,width,0.6,line);
    }
    if(y+115>end){next();heading();}
    start();data.forEach(v=>row(v));y+=15;
  }
  if(!individual)table('INDICADORES POR SEMANA',['Semana','Período','Esperados','Respostas','Pendentes','Taxa','Registros'],
    [66,124,67,65,68,60,73],rows.map(w=>{
      const [a,b,c,d]=metrics(w.people);
      return [w.week+' / '+w.year,period(w),String(a),String(b),String(c),rate(d),String(count(w.people)[5])];
    }));
  for(const w of rows)table('PARTICIPAÇÃO POR EXECUTIVO   /   '+label(w),
    ['Executivo','Situação','Envio local','01','02','03','04','05','Total'],[141,75,105,32,32,32,32,32,42],
    w.people.map(p=>[p.name,p.sent?'Respondido':p.exempt?'Dispensado':'Pendente',p.sent??'—',...count([p]).map(String)]));

  categories.forEach((category,i)=>{
    section='0'+(i+1)+' — '+titles[i];
    let week='',person='';
    const financial=i===3;
    function resume(){
      next();heading();
      if(week)band(week,red,white);
      if(person)band(person,line);
    }
    if(y+245>end)next();
    heading();
    if(financial){
      text('Os valores apresentados representam estimativas comerciais, não receitas realizadas.',left,y,10,false,gray);
      y+=23;
    }
    if(!totals[i]){
      text('Nenhum registro informado nesta categoria.',left,y,10,false,gray);y+=22;
    }
    for(const w of rows){
      const blocks=groups(w,category);
      if(!blocks.length)continue;
      week=individual?'':label(w)+'    /    '+period(w);
      let first=true,subtotal=0;
      for(const {p,items} of blocks){
        person=p.name.toLocaleUpperCase('pt-BR')+' — '+records(items.length);
        subtotal+=items.length;
        let initial=true;
        for(const item of items){
          const name=wrap(item.name,width-20,11,true);
          const notes=wrap([item.advertisers?'Anunciantes: '+item.advertisers:'',item.notes].filter(Boolean).join('\n'),width-20);
          const base=14+name.length*16+(financial?90:0);
          const height=base+14*notes.length+10;
          const prefix=(first&&week?26:0)+(initial?12+wrap(person,width-20,10,true).length*14:0);
          if(y+prefix+(height<=590?height:base+28)>end)resume();
          else{
            if(first&&week)band(week,red,white);
            if(initial)band(person,line);
          }
          initial=false;first=false;y+=8;
          for(const l of name){text(l,left+10,y,11,true);y+=16;}
          if(financial){
            const {a,b,sum,growth,delta}=financeValues(item);
            const legacy=item.model===1;
            const values=legacy?[
              ['Histórico • Atual mensal',money(item.monthly)],['Potencial mensal',money(item.target)],
              ['Incremento mensal',money(delta)],['Campanha',money(item.campaign)]
            ]:[
              ['Investimento atual',money(a)],['Possível aumento',(Number(b)>0?'+ ':'')+money(b)],
              ['Investimento total potencial',money(sum)],['Crescimento potencial',(growth&&growth>0?'+':'')+rate(growth)]
            ];
            values.forEach(([key,value],j)=>{
              const x=left+10+(j%2)*254,top=y+Math.floor(j/2)*41;
              box(x,top,246,38,j===2?line:pale);
              text(key!,x+8,top+4,8,true);
              text(value!,x+8,top+15,12,true,value!.startsWith('+')?green:ink);
            });
            y+=90;
          }
          for(const l of notes){
            if(y+14>end){
              resume();y+=8;
              for(const part of name){text(part,left+10,y,11,true);y+=16;}
              text('Continuação',left+10,y,8,true,gray);y+=14;
            }
            text(l,left+10,y);y+=14;
          }
          y+=7;box(left,y,width,0.6,line);y+=5;
        }
      }
      person='';
      if(!individual){
        if(y+26>end)resume();
        band('TOTAL DA SEMANA '+w.week+'    /    '+records(subtotal),pale);y+=8;
      }
    }
    week='';
    if(y+26>end)resume();
    band('TOTAL DA CATEGORIA    /    '+records(totals[i]!),ink,white);y+=19;
  });
  doc.end();
  return doc;
}
