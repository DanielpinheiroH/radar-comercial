import {test,expect} from '@playwright/test';
import {createRequire} from 'node:module';
const ExcelJS:typeof import('exceljs')=createRequire(import.meta.url)('exceljs');
import {testPassword} from '../backend/test/support/scenario.js';

test('Exportação restrita à administração',async({request,baseURL})=>{
  const path='/api/semanas/exportar';
  expect((await request.get(path)).status()).toBe(401);
  const login=await request.post('/api/auth/login',{headers:{origin:baseURL!,'x-radar-csrf':'1'},data:{email:'gestor@example.com',senha:testPassword}});
  expect(login.ok()).toBeTruthy();
  expect((await request.get(path)).status()).toBe(403);
});

test('Exportação por ano, sobreposição, semana e download em telas largas e estreitas',async({page,baseURL})=>{
  const api=page.request;
  const login=await api.post('/api/auth/login',{headers:{origin:baseURL!,'x-radar-csrf':'1'},data:{email:'admin@example.com',senha:testPassword}});
  expect(login.status()).toBe(200);
  const weeks=await (await api.get('/api/semanas')).json();
  const current=weeks.find((w:{status:string})=>w.status==='ABERTA');
  const path='/api/semanas/exportar';
  for(const [query,n] of [['',weeks.filter((w:{status:string})=>['ABERTA','ENCERRADA'].includes(w.status)).length],
    ['?ano='+current.ano_iso,weeks.filter((w:{ano_iso:number;status:string})=>w.ano_iso===current.ano_iso&&['ABERTA','ENCERRADA'].includes(w.status)).length],
    ['?inicio='+current.data_fim+'&fim='+current.data_fim,1],['?ano=1900',0]] as const){
    const response=await api.get(path+query);
    expect(response.status()).toBe(200);
    const book=new ExcelJS.Workbook();
    await book.xlsx.load(await response.body());
    expect(book.worksheets).toHaveLength(6);
    expect(book.worksheets[0].getCell('A2').text).toContain('  '+n+' semana');
    if(n===1){
      expect(book.worksheets[0].getCell('B4').value).toBe(current.respostas);
      expect(book.worksheets[0].getCell('F6').value).toBeGreaterThan(0);
      const names:string[]=[];
      book.worksheets[1].eachRow(row=>{if(typeof row.getCell(1).value==='number')names.push(row.getCell(4).text);});
      expect(names.length).toBeGreaterThan(0);
      expect(names).toEqual([...names].sort((a,b)=>String(a).localeCompare(String(b),'pt-BR')));
    }
  }
  for(const width of [1366,375]){
    await page.setViewportSize({width,height:812});
    await page.goto('/semanas');
    await page.getByRole('button',{name:'Exportar todas as semanas'}).click();
    const dialog=page.getByRole('dialog');
    await expect(dialog.locator('select')).toHaveValue('all');
    await dialog.locator('select').selectOption('year');
    await expect(dialog.locator('[name=ano]')).toHaveValue(String(current.ano_iso));
    await dialog.locator('select').first().selectOption('range');
    await dialog.locator('[name=inicio]').fill(current.data_inicio);
    await dialog.locator('[name=fim]').fill(current.data_fim);
    expect(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.getBoundingClientRect().right<=innerWidth)).toBe(true);
    const download=page.waitForEvent('download');
    await dialog.getByText('Exportar Excel').click();
    expect((await download).suggestedFilename()).toBe('Radar_Comercial_Consolidado_'+current.data_inicio+'_a_'+current.data_fim+'.xlsx');
    await page.goto('/semanas/'+current.id);
    const button=page.getByRole('button',{name:'Exportar Excel'});
    await expect(button).toBeInViewport();
    const file=page.waitForEvent('download');
    await button.click();
    expect((await file).suggestedFilename()).toContain('Radar_Comercial_'+current.ano_iso+'_Semana_');
  }
});
