import ExcelJS from 'exceljs';
import { spreadsheetText } from '../analytics/export.js';
import { HttpError } from '../validation.js';
import { categories, cents, decimal } from './validation.js';
import { br, type collections, type Collection, type Person } from './commercial.js';

const names=['Oportunidades','Projetos especiais','Contas travadas','Potencial de investimento','Contas novas'];
const dark='18181B', red='C8102E', gray='E4E4E7', white='FFFFFF', green='15803D';
const percent='0.0%', money='"R$" #,##0.00';
const records=(n:number)=>n+(n===1?' REGISTRO':' REGISTROS');
const period=(w:Collection)=>br(w.start)+' a '+br(w.end);
const label=(w:Collection)=>'SEMANA '+w.week+' — '+w.year;
const count=(people:Person[])=>[...categories.map(c=>people.reduce((n,p)=>n+p.items.filter(i=>i.category===c).length,0)),people.reduce((n,p)=>n+p.items.length,0)];
function metrics(people:Person[]){
  const received=people.filter(p=>p.sent).length;
  const expected=people.filter(p=>p.sent||!p.exempt).length;
  return [expected,received,expected-received,expected?received/expected:null];
}
function numeric(value:string|null){
  if(value===null)return null;
  if(value.replace('.','').replace(/^0+|0+$/g,'').length>15)
    throw new HttpError(422,'Valor acima da precisão numérica do Excel. Nenhum dado foi truncado.');
  return Number(value);
}
type Value=string|number|null;
function layout(book:ExcelJS.Workbook,title:string,widths:number[],freeze:number){
  const sheet=book.addWorksheet(title,{views:[{state:'frozen',ySplit:freeze,showGridLines:false}]});
  sheet.columns=widths.map(width=>({width}));
  function row(values:Value[],bg?:string,span=false){
    const line=sheet.addRow(values.map(v=>{
      if(typeof v!=='string')return v;
      const text=spreadsheetText(v);
      if(text.length>32767)throw new HttpError(422,'Texto acima do limite de uma célula do Excel.');
      return text;
    }));
    const color=bg===gray||!bg?dark:white;
    line.height=bg?32:26;
    if(span)sheet.mergeCells(line.number,1,line.number,widths.length);
    for(let i=0;i<(span?1:values.length);i++){
      const cell=line.getCell(i+1);
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+(bg??(line.number%2?'F4F4F5':white))}};
      cell.font={name:'Calibri',size:line.number===1?14:11,bold:!!bg,color:{argb:'FF'+color}};
      cell.alignment={vertical:'middle',wrapText:true,indent:1};
      cell.border={bottom:{style:'hair',color:{argb:'FF'+gray}}};
      if(!span&&typeof values[i]==='string'){
        const lines=String(values[i]).split('\n').reduce((n,t)=>n+Math.max(1,Math.ceil(t.length/(widths[i]!*0.78))),0);
        line.height=Math.min(409,Math.max(line.height,lines*16+8));
      }
    }
    return line;
  }
  const band=(text:string,bg=dark)=>row([text],bg,true);
  band('RADAR COMERCIAL   /   '+title.slice(5).toUpperCase());
  return {sheet,row,band};
}

export async function commercialWorkbook({rows,individual,period:scope}:Awaited<ReturnType<typeof collections>>){
  const book=new ExcelJS.Workbook();
  const people=rows.flatMap(w=>w.people);
  const first=rows[0];
  const subtitle=individual&&first ? label(first)+'   |   '+period(first)+'   |   '+first.status : scope+'   |   '+rows.length+' semana(s)';
  const summary=layout(book,'00 - Resumo',[30,22,26,21,20,20,21,22,21,18,18],2);
  summary.band(subtitle,red);
  const indicators=['Esperados','Responderam','Pendentes','Participação'];
  const counts=[...names,'Total de registros'];
  summary.row(indicators,gray);
  summary.row(metrics(people),green).getCell(4).numFmt=percent;
  summary.row(counts,gray);
  summary.row(count(people),dark);
  if(!individual){
    summary.band('INDICADORES POR SEMANA',red);
    summary.row(['Semana / ano','Período comercial','Situação',...indicators,...['Registros']],gray);
    for(const w of rows)summary.row([label(w),period(w),w.status,...metrics(w.people),count(w.people)[5]!]).getCell(7).numFmt=percent;
  }
  summary.band('PARTICIPAÇÃO POR EXECUTIVO',red);
  const heading=summary.row([...(individual?[]:['Semana / ano']),'Executivo','Situação','Resposta (hora local)',...counts],gray);
  for(const w of rows)for(const p of w.people)
    summary.row([...(individual?[]:[label(w)]),p.name,p.sent?'Respondido':p.exempt?'Dispensado':'Pendente',p.sent,...count([p])]);
  if(people.length)summary.sheet.autoFilter={from:{row:heading.number,column:1},to:{row:heading.number+people.length,column:heading.cellCount}};

  categories.forEach((category,index)=>{
    const finance=index===3, project=index===1;
    const legacy=finance&&people.some(p=>p.items.some(i=>i.category===category&&i.model===1));
    const extra=legacy?['Modelo','Atual mensal (histórico)','Potencial mensal (histórico)','Incremento mensal (histórico)','Campanha (histórico)']:[];
    const columns=[...(individual?[]:['Ano','Semana','Período comercial']),'Executivo',project?'Projeto':'Conta',
      ...(project?['Anunciantes']:finance?['Investimento atual','Possível aumento','Investimento total potencial','Crescimento potencial (%)']:[]),'Observações',...extra];
    const widths=[...(individual?[]:[12,14,29]),30,32,...(project?[42]:finance?[24,24,26,23]:[]),55,...extra.map(()=>25)];
    const {sheet,band,row}=layout(book,'0'+(index+1)+' - '+names[index],widths,3);
    band(subtitle,red);
    row(columns,dark);
    let total=0;
    for(const w of rows){
      if(!individual){band(label(w),red);band(period(w),gray);}
      let subtotal=0;
      for(const p of w.people){
        const items=p.items.filter(i=>i.category===category);
        if(!items.length)continue;
        band(p.name.toLocaleUpperCase('pt-BR')+' — '+records(items.length),gray);
        subtotal+=items.length;
        for(const i of items){
          const values:Value[]=[...(individual?[]:[w.year,w.week,period(w)]),p.name,i.name];
          const offset=values.length;
          if(project)values.push(i.advertisers);
          if(finance){
            const a=i.current,b=i.increase;
            const sum=a!==null&&b!==null?decimal(cents(a)+cents(b)):null;
            const growth=a!==null&&b!==null&&cents(a)>0n?Number(cents(b)*10000n/cents(a))/10000:null;
            values.push(numeric(a),numeric(b),numeric(sum),growth);
          }
          values.push(i.notes);
          if(legacy)values.push(i.model===1?'Histórico mensal / campanha':'Estimativa atual',numeric(i.monthly),numeric(i.target),
            i.target!==null&&i.monthly!==null?numeric(decimal(cents(i.target)-cents(i.monthly))):null,numeric(i.campaign));
          const line=row(values);
          if(finance){
            for(const pos of [1,2,3,...(legacy?[7,8,9,10]:[])])line.getCell(offset+pos).numFmt=money;
            line.getCell(offset+4).numFmt='0.00%';
          }
        }
        sheet.addRow([]);
      }
      total+=subtotal;
      if(!individual){
        band('TOTAL DA SEMANA '+w.week+': '+records(subtotal),green);
        sheet.addRow([]);sheet.addRow([]);
      }
    }
    band('TOTAL GERAL: '+records(total));
  });
  return Buffer.from(await book.xlsx.writeBuffer());
}
