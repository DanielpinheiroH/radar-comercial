import {test} from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {mkdir,writeFile} from 'node:fs/promises';
import {commercialWorkbook} from '../src/radar/workbook.js';
import {selection,type Collection,type Person} from '../src/radar/commercial.js';

const item={category:'POTENCIAL_INVESTIMENTO' as const,name:'Loja Exemplo',notes:'Estimativa fictícia',advertisers:'',
  model:2,current:'1000.20',increase:'250.05',monthly:null,target:null,campaign:null};
const person:Person={name:'Ana Exemplo',sent:'09/12/2026 10:15',exempt:false,items:[
  {...item,category:'OPORTUNIDADES',name:'Mercado Exemplo',notes:'Agendar reunião de planejamento.'},
  {...item,category:'PROJETOS_ESPECIAIS',name:'Festival de verão',advertisers:'Loja Exemplo; Café Exemplo',notes:'Proposta em análise.'},
  item,{...item,category:'NOVAS_CONTAS_RADAR',name:'Café Exemplo',notes:'Primeiro contato.'}
]};
const week:Collection={year:2026,week:50,start:'2026-12-07',end:'2026-12-11',status:'ABERTA',people:[
  person,{...person,name:'Bruno Exemplo',items:[{...item,current:null},{...item,current:'0.00'}]},
  {name:'Clara Exemplo',sent:null,exempt:false,items:[]},{name:'Davi Exemplo',sent:null,exempt:true,items:[]}]};
const previous:Collection={...week,week:49,start:'2026-11-30',end:'2026-12-04',status:'ENCERRADA',people:[
  {...person,sent:'02/12/2026 15:30',items:[person.items[0]!,{...item,category:'CONTAS_TRAVADAS',notes:'Aguardar aprovação.'},
    {...item,model:1,current:null,increase:null,monthly:'200.00',target:'500.00',campaign:'900.00'}]}]};
async function read(rows:Collection[],individual:boolean,filename=''){
  const file=await commercialWorkbook({rows,individual,period:'Todas as semanas',filename});
  const book=new ExcelJS.Workbook();
  await book.xlsx.load(file);
  if(filename&&process.env.RADAR_EXAMPLES==='1'){
    await mkdir('.test-artifacts/203',{recursive:true});
    await writeFile('.test-artifacts/203/'+filename+'.xlsx',file);
  }
  return book.worksheets;
}
test('Semana: seis abas, dispensa, projeto único, números, zeros e ausências',async()=>{
  const sheets=await read([week],true,'Radar_Comercial_2026_Semana_50');
  assert.deepEqual(sheets.map(s=>s.name),['00 - Resumo','01 - Oportunidades','02 - Projetos especiais','03 - Contas travadas','04 - Potencial de investimento','05 - Contas novas']);
  const [summary,,projects,blocked,finance]=sheets;
  assert.deepEqual(summary.getRow(4).values.slice(1),[3,2,1,2/3]);
  assert.equal(summary.getCell('F6').value,6);
  assert.equal(projects.getCell('C5').value,'Loja Exemplo; Café Exemplo');
  assert.equal(projects.getCell('A7').value,'TOTAL GERAL: 1 REGISTRO');
  assert.equal(blocked.getCell('A4').value,'TOTAL GERAL: 0 REGISTROS');
  assert.deepEqual(finance.getRow(5).values.slice(3,7),[1000.2,250.05,1250.25,0.25]);
  assert.match(finance.getCell('C5').numFmt,/R\$/);
  assert.equal(finance.getCell('F5').numFmt,'0.00%');
  for(const address of ['C8','E8','F8','F9'])assert.equal(finance.getCell(address).value,null);
  assert.equal(finance.getCell('C9').value,0);
});
test('Consolidado: taxa ponderada, repetição entre semanas, subtotais e histórico',async()=>{
  const [summary,opps,,,finance]=await read([previous,week],false,'Radar_Comercial_Consolidado');
  assert.equal(summary.getCell('D4').value,0.75);
  assert.equal(summary.getCell('F6').value,9);
  assert.equal(opps.getCell('A4').value,'SEMANA 49 — 2026');
  assert.equal(opps.getCell('A9').value,'TOTAL DA SEMANA 49: 1 REGISTRO');
  assert.equal(opps.getCell('A12').value,'SEMANA 50 — 2026');
  assert.equal(opps.getCell('E7').value,opps.getCell('E15').value);
  assert.equal(opps.lastRow?.getCell(1).value,'TOTAL GERAL: 2 REGISTROS');
  assert.equal(finance.getCell('F7').value,null);
  assert.deepEqual(finance.getRow(7).values.slice(12,16),[200,500,300,900]);
});
test('Proteção de texto, filtros incompatíveis, datas e recorte vazio',async()=>{
  assert.equal(selection.safeParse({ano:'2026',inicio:'2026-01-01'}).success,false);
  assert.equal(selection.safeParse({inicio:'2026-02-30',fim:'2026-01-01'}).success,false);
  const sheets=await read([{...week,people:[{...person,items:[{...item,notes:'=SUM(A1)'}]}]}],true);
  assert.equal(sheets[4].getCell('G5').value,"'=SUM(A1)");
  assert.equal((await read([],false)).length,6);
});
