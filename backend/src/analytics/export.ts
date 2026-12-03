import ExcelJS from 'exceljs';
import type {PoolClient} from 'pg';
import type {Filters} from './filters.js';
import {history} from './service.js';
import {HttpError} from '../validation.js';

export const spreadsheetText=(value:unknown)=>{const text=String(value??'');const normalized=Array.from(text).filter(char=>char.charCodeAt(0)>31).join('').trimStart();return /^[=+@-]/.test(normalized)?`'${text}`:text;};
export async function exportHistory(db:PoolClient,filters:Filters){
  const book=new ExcelJS.Workbook();const sheet=book.addWorksheet('Radar comercial');
  sheet.addRow(['Conta ou projeto','Categoria','Executivo','Semana ISO','Período','Anunciantes','Observações','Modelo financeiro','Atual (v2)','Aumento (v2)','Total potencial (v2)','Mensal atual (histórico)','Mensal potencial (histórico)','Campanha (histórico)']);
  let page=1,total=0;do{
    const result=await history(db,{...filters,pagina:page,tamanho:100});total=result.total;
    if(total>10000)throw new HttpError(413,'Refine os filtros para exportar até 10.000 registros.');
    for(const row of result.itens)sheet.addRow([row.nome_conta,row.categoria,row.executivo_nome,`${row.ano_iso}-S${row.semana_iso}`,`${row.data_inicio} a ${row.data_fim}`,row.anunciantes.join('; '),row.observacao,row.modelo_financeiro===2?'Estimativas v2':'Histórico mensal/campanha',row.valor_atual,row.possivel_aumento,row.potencial_total,row.valor_atual_mensal,row.valor_potencial_mensal,row.valor_campanha].map(spreadsheetText));
    page++;
  }while((page-1)*100<total);
  sheet.views=[{state:'frozen',ySplit:1}];sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFB71925'}};
  sheet.columns.forEach(column=>{column.width=26;});sheet.autoFilter={from:'A1',to:'N1'};
  return Buffer.from(await book.xlsx.writeBuffer());
}
