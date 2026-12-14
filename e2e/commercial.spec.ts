import {test,expect} from '@playwright/test';
import {createRequire} from 'node:module';
const ExcelJS:typeof import('exceljs')=createRequire(import.meta.url)('exceljs');
import {testPassword} from '../backend/test/support/scenario.js';

test('Exportação restrita à administração',async({request,baseURL})=>{
  const path='/api/semanas/exportar';
  for(const url of [path,path+'.pdf'])expect((await request.get(url)).status()).toBe(401);
  const login=await request.post('/api/auth/login',{headers:{origin:baseURL!,'x-radar-csrf':'1'},data:{email:'gestor@example.com',senha:testPassword}});
  expect(login.ok()).toBeTruthy();
  for(const url of [path,path+'.pdf'])expect((await request.get(url)).status()).toBe(403);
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
    const pdf=await api.get(path+'.pdf'+query);
    expect(pdf.status()).toBe(200);
    expect((await pdf.body()).subarray(0,5).toString()).toBe('%PDF-');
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
    await page.getByRole('button',{name:'PDF consolidado'}).click();
    await dialog.locator('select').selectOption('year');
    expect(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.getBoundingClientRect().right<=innerWidth)).toBe(true);
    const consolidated=page.waitForEvent('download');
    await dialog.getByText('Exportar PDF').click();
    expect((await consolidated).suggestedFilename()).toBe('Radar_Comercial_Consolidado_'+current.ano_iso+'.pdf');
    await page.goto('/semanas/'+current.id);
    const single=page.waitForEvent('download');
    await page.getByRole('button',{name:'Exportar PDF'}).click();
    expect((await single).suggestedFilename()).toMatch(/_Semana_\d+\.pdf$/);
    const button=page.getByRole('button',{name:'Exportar Excel'});
    await expect(button).toBeInViewport();
    const file=page.waitForEvent('download');
    await button.click();
    expect((await file).suggestedFilename()).toContain('Radar_Comercial_'+current.ano_iso+'_Semana_');
  }
});

test('Consulta: três áreas, exportações e nenhuma ação de escrita',async({page,request,baseURL})=>{
  const headers={origin:baseURL!,'x-radar-csrf':'1'};
  const email='leitura-'+Date.now()+'@example.com';
  const login='/api/auth/login';
  expect((await request.post(login,{headers,data:{email:'admin@example.com',senha:testPassword}})).ok()).toBeTruthy();
  expect((await request.post('/api/usuarios',{headers,data:{nome:'Leitura Teste',email,perfil:'CONSULTA',ativo:true,senha:testPassword}})).status()).toBe(201);
  const api=page.request;
  expect((await api.post(login,{headers,data:{email,senha:testPassword}})).ok()).toBeTruthy();
  await page.goto('/dashboard');
  await expect(page.locator('aside nav a')).toHaveCount(3);
  for(const path of ['dashboard','apresentacao','semanas'])await expect(page.locator('aside nav a[href="/'+path+'"]')).toHaveCount(1);
  await page.goto('/historico');
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/apresentacao');
  await expect(page.getByRole('heading').first()).toBeVisible();
  await page.goto('/semanas');
  await expect(page.getByText('Criar semana')).toHaveCount(0);
  for(const name of ['PDF consolidado','Exportar todas as semanas'])await expect(page.getByRole('button',{name})).toBeVisible();
  const weeks=await (await api.get('/api/semanas')).json();
  const week=weeks.find((w:{status:string})=>w.status==='ABERTA');
  await page.goto('/semanas/'+week.id);
  await expect(page.getByText('Exceções da automação')).toHaveCount(0);
  for(const format of ['Excel','PDF']){
    const file=page.waitForEvent('download');
    await page.getByRole('button',{name:'Exportar '+format}).click();
    expect((await file).suggestedFilename()).toContain(format==='PDF'?'.pdf':'.xlsx');
  }
  await page.getByText('Consultar resposta').first().click();
  await expect(page.getByText('Editar resposta')).toHaveCount(0);
  await expect(page.getByText(/registros · Resposta enviada/)).toBeVisible();
  expect((await api.get('/api/historico')).status()).toBe(403);
  expect((await api.post('/api/semanas',{headers,data:{}})).status()).toBe(403);
});
