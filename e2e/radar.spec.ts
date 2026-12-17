import { test,expect,type Page,type BrowserContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { config } from 'dotenv';
import { randomBytes,createHash } from 'node:crypto';
import { scenario,testPassword } from '../backend/test/support/scenario.js';
import { issueAuthorization } from '../backend/src/radar/authorization.js';
import { transaction } from '../backend/src/security.js';
import { renderMail } from '../backend/src/email/templates.js';
import { processOne } from '../backend/src/email/worker.js';
import { readMailConfig } from '../backend/src/email/config.js';
import type { OutgoingMail } from '../backend/src/email/transport.js';
if(process.env.RADAR_SKIP_ENV_FILE!=='1')config({quiet:true});
let fixture:Awaited<ReturnType<typeof scenario>>;
let ids:Awaited<ReturnType<typeof fixture.reset>>;
test.beforeAll(async()=>{const state=JSON.parse(await readFile('.test-artifacts/e2e.json','utf8'));fixture=await scenario(process.env.TEST_DATABASE_URL!,state.schema);});
test.beforeEach(async()=>{ids=await fixture.reset();await writeFile('.test-artifacts/clock.json','{"now":null}');await writeFile('.test-artifacts/mail.json','[]');});
test.afterAll(async()=>{await fixture.pool.end();});
async function login(page:Page,email='admin@example.com',password=testPassword){await page.goto('/login');await page.getByLabel('E-mail',{exact:true}).fill(email);await page.getByLabel('Senha',{exact:true}).fill(password);await page.getByRole('button',{name:'Entrar',exact:true}).click();await expect(page).toHaveURL(/\/dashboard/);await expect(page.locator('h1')).toBeVisible();}
// Non-authentication suites use fixture sessions to avoid exhausting the real brute-force limiter.
async function session(context:BrowserContext,email='admin@example.com'){
  const token=randomBytes(32).toString('base64url');await fixture.pool.query("INSERT INTO sessoes(usuario_id,token_hash,expires_at) SELECT id,$2,now()+interval '1 hour' FROM usuarios WHERE email=$1",[email,createHash('sha256').update(token).digest('hex')]);await context.addCookies([{name:'radar_session',value:token,domain:'localhost',path:'/api',httpOnly:true,sameSite:'Lax',secure:false}]);
}
async function settled(page:Page){await expect(page.locator('h1').first()).toBeVisible();await expect(page.getByText('Carregando…',{exact:true})).toHaveCount(0);await page.waitForLoadState('networkidle');}
test('projetos: anunciante digitado ao avançar, múltiplos projetos, revisão, banco e confirmação simulada',async({page})=>{
  await page.goto('/formulario');await page.getByLabel('Selecione seu nome').selectOption(ids.executives[0]!);
  const next=()=>page.getByRole('button',{name:'Próxima pergunta',exact:true}).click();
  await next();await page.getByRole('button',{name:'Adicionar projeto',exact:true}).click();
  await page.getByLabel('Anunciantes do projeto').fill('Marca Á');await next();
  await expect(page.getByLabel('Nome do projeto especial')).toBeFocused();
  expect(await page.getByLabel('Nome do projeto especial').evaluate((el:HTMLInputElement)=>el.validationMessage)).toBe('Informe o nome do projeto especial.');
  await page.getByLabel('Nome do projeto especial').fill('Projeto A');
  await page.getByLabel('Anunciantes do projeto').fill('Marca Á\nMarca B');await next(); // Exact reported scenario: no Enter/Add.
  await expect(page.locator('.radar-wizard>header h2')).toHaveText('Contas travadas');
  await page.getByRole('button',{name:'Voltar',exact:true}).click();
  await page.getByLabel('Anunciantes do projeto').fill('Marca Á\nMarca B\n MARCA A ');await next();
  await page.getByRole('button',{name:'Voltar',exact:true}).click();await expect(page.getByLabel('Anunciantes do projeto')).toHaveValue('Marca Á\nMarca B');
  await page.getByLabel('Anunciantes do projeto').fill('Marca Á\nMarca B\nMarca C');await page.getByRole('button',{name:'Adicionar anunciantes',exact:true}).click();
  await page.getByLabel('Anunciantes do projeto').fill('Marca Á\nMarca B\nMarca C\nMarca D');await page.getByLabel('Anunciantes do projeto').press('Enter');
  await page.getByRole('button',{name:'Adicionar projeto',exact:true}).click();
  await page.getByLabel('Nome do projeto especial').nth(1).fill('Projeto B');await next();
  await expect(page.getByRole('alert')).toContainText('Informe pelo menos um anunciante para o projeto “Projeto B”.');
  await page.getByLabel('Anunciantes do projeto').nth(1).fill('Marca E');await page.getByRole('button',{name:'Voltar',exact:true}).click();await next();
  await expect(page.getByLabel('Nome do projeto especial').nth(1)).toHaveValue('Projeto B');await expect(page.getByLabel('Anunciantes do projeto').first()).toHaveValue('Marca Á\nMarca B\nMarca C\nMarca D');
  for(let i=0;i<4;i++)await next();
  const review=page.locator('.review-category').nth(1);await expect(review.getByRole('heading',{name:'Projeto A',exact:true})).toBeVisible();await expect(review.getByRole('heading',{name:'Projeto B',exact:true})).toBeVisible();for(const brand of ['Marca Á','Marca B','Marca C','Marca D','Marca E'])await expect(review.getByText(brand,{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Confirmar e enviar',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar envio',exact:true}).click();await expect(page.getByRole('heading',{name:'Radar Comercial enviado com sucesso!'})).toBeVisible();
  const records=(await fixture.pool.query("SELECT c.nome_conta,array_agg(a.nome ORDER BY a.ordem) AS anunciantes FROM contas_radar c JOIN projetos_anunciantes a ON a.conta_id=c.id JOIN respostas_semanais r ON r.id=c.resposta_id WHERE r.semana_id=$1 AND r.executivo_id=$2 GROUP BY c.id ORDER BY c.nome_conta",[ids.current,ids.executives[0]])).rows;
  expect(records).toEqual([{nome_conta:'Projeto A',anunciantes:['Marca Á','Marca B','Marca C','Marca D']},{nome_conta:'Projeto B',anunciantes:['Marca E']}]);
  await fixture.pool.query('UPDATE automacao_config SET habilitada=true');
  const config=readMailConfig({NODE_ENV:'test',EMAIL_MODE:'test',SMTP_ENABLED:'true',AUTOMATION_ENABLED:'true',DATABASE_URL:process.env.TEST_DATABASE_URL,SMTP_HOST:'mock.invalid',SMTP_FROM_EMAIL:'radar@example.com',SMTP_TEST_RECIPIENTS:'test@example.com',PUBLIC_APP_URL:'http://localhost:5175'});
  const sent:OutgoingMail[]=[];expect(await processOne(fixture.pool,config,{verify:async()=>{},send:async mail=>{sent.push(mail);return {accepted:mail.to,messageId:mail.messageId};}})).toBe('sent');expect(sent).toHaveLength(1);expect(sent[0]!.to).toEqual(['test@example.com']);
  for(const text of ['Projeto A','Projeto B','Marca Á','Marca B','Marca C','Marca D','Marca E']){expect(sent[0]!.text).toContain(text);expect(sent[0]!.html).toContain(text);}
});
test('projetos: categoria opcional vazia avança sem exigir anunciante',async({page})=>{
  await page.goto('/formulario');await page.getByLabel('Selecione seu nome').selectOption(ids.executives[0]!);await page.getByRole('button',{name:'Próxima pergunta'}).click();await expect(page.getByLabel('Nome do projeto especial')).toHaveCount(0);await page.getByRole('button',{name:'Próxima pergunta'}).click();await expect(page.locator('.radar-wizard>header h2')).toHaveText('Contas travadas');
});
test('v2: rascunho privado persiste e revisão exige clique explícito',async({page,context})=>{
  await session(context,'exec@example.com');await page.goto('/formulario');
  const select=page.getByLabel('Selecione seu nome');if(await select.isEnabled())await select.selectOption(ids.executives[0]!);
  await page.getByRole('button',{name:'Adicionar conta',exact:true}).click();
  await page.getByLabel('Nome da conta ou anunciante').fill('Rascunho fictício persistente');
  await expect(page.getByRole('status').filter({hasText:'Rascunho salvo com segurança.'})).toBeVisible();
  await page.reload();await page.getByLabel('Selecione seu nome').selectOption(ids.executives[0]!);await expect(page.getByLabel('Nome da conta ou anunciante')).toHaveValue('Rascunho fictício persistente');
  for(let i=0;i<5;i++)await page.getByRole('button',{name:'Próxima pergunta'}).click();
  await expect(page.getByRole('heading',{name:'Revise suas respostas'})).toBeVisible();await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await fixture.pool.query('SELECT count(*)::int n FROM respostas_semanais WHERE semana_id=$1 AND executivo_id=$2',[ids.current,ids.executives[0]])).rows[0].n).toBe(0);
  await page.getByRole('button',{name:'Confirmar e enviar',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByRole('button',{name:'Revisar',exact:true}).click();
  await page.getByLabel('Selecione seu nome').selectOption(ids.executives[10]!);
  await page.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();
  await expect(page.getByLabel('Nome da conta ou anunciante')).toHaveCount(0);
  await page.getByLabel('Selecione seu nome').selectOption(ids.executives[0]!);
  await expect(page.getByLabel('Nome da conta ou anunciante')).toHaveValue('Rascunho fictício persistente');
});
async function captureForm(page:Page,name:string){
  await mkdir('.test-artifacts/screenshots',{recursive:true});
  await page.evaluate(()=>document.fonts.ready);
  for(const [width,height] of [[360,800],[390,844],[768,1024],[1024,768],[1280,720],[1366,768],[1920,1080],[2560,1440]]){
    await page.setViewportSize({width:width!,height:height!});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),name).toBe(false);
    await page.screenshot({path:`.test-artifacts/screenshots/${name}-${width}x${height}.png`,fullPage:true});
    if(await page.locator('.radar-wizard[data-review-ready=true]').count())await page.locator('.radar-wizard').screenshot({path:`.test-artifacts/screenshots/review-only-${name}-${width}x${height}.png`});
  }
  await page.setViewportSize({width:1366,height:768});
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  await writeFile(`.test-artifacts/accessibility-${name}.json`,JSON.stringify(result.violations,null,2));
  expect(result.violations.filter(v=>['critical','serious'].includes(v.impact??''))).toEqual([]);
}
test('autenticação dos três perfis, persistência, permissões, logout e credenciais inválidas',async({page,context})=>{
  for(const email of ['admin@example.com','gestor@example.com','exec@example.com']){
    await login(page,email);await page.reload();await settled(page);expect((await context.cookies()).find(c=>c.name==='radar_session')?.httpOnly).toBe(true);
    await page.goto('/automacao');if(email==='admin@example.com')await expect(page.getByRole('heading',{name:'Automação',exact:true})).toBeVisible();else await expect(page.getByRole('heading',{name:'Acesso não permitido.'})).toHaveCount(0); // The explicit guard below is authoritative.
    if(email!=='admin@example.com')await expect(page.getByText('Esta página é exclusiva para administradores.')).toBeVisible();
    await page.goto('/dashboard');await page.locator('.logout').click();await expect(page).toHaveURL(/\/login/);await page.goto('/dashboard');await expect(page).toHaveURL(/\/login/);
  }
  await page.getByLabel('E-mail',{exact:true}).fill('admin@example.com');await page.getByLabel('Senha',{exact:true}).fill('Incorrect-Fictitious-Password');await page.getByRole('button',{name:'Entrar',exact:true}).click();await expect(page.getByRole('alert')).toHaveText('E-mail ou senha incorretos.');
});
test('senha de usuário fictício, expiração e inativação encerram acesso',async({page,context})=>{
  await login(page,'gestor@example.com');await page.goto('/meu-perfil');await page.getByLabel('Senha atual',{exact:true}).fill(testPassword);await page.getByLabel('Nova senha',{exact:true}).fill('Changed-Fictitious-Password-2026');await page.getByLabel('Confirmação da senha').fill('Changed-Fictitious-Password-2026');await page.getByRole('button',{name:'Alterar senha',exact:true}).click();await expect(page.getByText('Senha alterada. Todas as sessões foram encerradas.')).toBeVisible();await page.getByRole('button',{name:'Entrar novamente'}).click();await login(page,'gestor@example.com','Changed-Fictitious-Password-2026');
  await fixture.pool.query("UPDATE sessoes SET created_at=now()-interval '2 hours',expires_at=now()-interval '1 minute'");await page.reload();await expect(page).toHaveURL(/\/login/);await session(context,'gestor@example.com');await fixture.pool.query("UPDATE usuarios SET ativo=false WHERE email='gestor@example.com'");await page.goto('/dashboard');await expect(page).toHaveURL(/\/login/);
});
test('cadastros administrativos: executivo, usuário vinculado, status, senha e último administrador',async({page,context})=>{
  await session(context);await page.goto('/executivos');await page.getByRole('button',{name:'Novo executivo'}).click();let dialog=page.getByRole('dialog');await dialog.getByLabel('Nome completo').fill('Executivo Criado Fictício');await dialog.getByLabel('E-mail',{exact:true}).fill('created@example.com');await dialog.getByRole('button',{name:'Salvar executivo'}).click();const row=page.getByRole('row').filter({hasText:'created@example.com'});await expect(row).toBeVisible();await row.getByRole('button',{name:'Editar'}).click();dialog=page.getByRole('dialog');await dialog.getByLabel('Nome completo').fill('Executivo Editado Fictício');await dialog.getByRole('button',{name:'Salvar executivo'}).click();await row.getByRole('button',{name:'Inativar',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();await expect(row.getByText('Inativo',{exact:true})).toBeVisible();await row.getByRole('button',{name:'Ativar',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();
  await page.goto('/usuarios');await page.getByRole('button',{name:'Novo usuário'}).click();dialog=page.getByRole('dialog');await dialog.getByLabel('Nome',{exact:true}).fill('Usuário Novo Fictício');await dialog.getByLabel('E-mail',{exact:true}).fill('new-user@example.com');await dialog.getByRole('combobox',{name:/Perfil/}).selectOption('EXECUTIVO');await dialog.getByLabel('Executivo vinculado (obrigatório)').selectOption({label:'Executivo Editado Fictício'});await dialog.getByLabel('Senha inicial').fill(testPassword);await dialog.getByLabel('Confirmação da senha').fill(testPassword);await dialog.getByRole('button',{name:'Salvar usuário'}).click();const user=page.getByRole('row').filter({hasText:'new-user@example.com'});await expect(user).toBeVisible();await user.getByRole('button',{name:'Redefinir senha'}).click();dialog=page.getByRole('dialog');await dialog.getByLabel('Nova senha',{exact:true}).fill('Reset-Fictitious-Password-2026');await dialog.getByLabel('Confirmação da senha').fill('Reset-Fictitious-Password-2026');await dialog.getByRole('checkbox').check();await dialog.getByRole('button',{name:'Redefinir senha',exact:true}).click();await expect(page.getByText('Senha redefinida. Sessões encerradas.')).toBeVisible();await user.getByRole('button',{name:'Inativar',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();await expect(user.getByText('Inativo',{exact:true})).toBeVisible();
  await page.getByRole('row').filter({hasText:'admin@example.com'}).getByRole('button',{name:'Inativar',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();await expect(page.getByRole('alert')).toContainText('pelo menos um administrador');
});
test('formulário geral: cinco categorias, finanças, falha de rede preserva rascunho e duplicidade',async({page})=>{
  await page.goto('/formulario');await page.getByLabel('Selecione seu nome').selectOption(ids.executives[0]!);await expect(page.locator('.account-editor')).toBeVisible();const cards=page.locator('.category-card');
  for(let i=0;i<5;i++){const card=cards.first();await card.getByRole('button',{name:i===1?'Adicionar projeto':'Adicionar conta'}).click();await card.getByLabel(i===1?'Nome do projeto especial':'Nome da conta ou anunciante').fill(`Conta E2E ${i}`);await card.getByLabel('Observação (opcional)').fill('Ficticio');if(i===1){await page.getByLabel('Anunciantes do projeto').fill('Marca Ficticia');await page.getByRole('button',{name:'Adicionar anunciante',exact:true}).click();}if(i===3){await page.getByLabel('Valor atual (R$)',{exact:true}).fill('100,00');await page.getByLabel('Possível aumento (R$)').fill('50,00');}await page.getByRole('button',{name:'Próxima pergunta'}).click();}
  await captureForm(page,'formulario-preenchido');
  for(let category=0;category<5;category++){
    await page.locator('.review-category').nth(category).getByRole('button',{name:/Editar/}).click();
    await expect(page.getByLabel(category===1?'Nome do projeto especial':'Nome da conta ou anunciante')).toHaveValue(`Conta E2E ${category}`);
    for(let step=category;step<5;step++)await page.getByRole('button',{name:'Próxima pergunta'}).click();
    for(let record=0;record<5;record++)await expect(page.getByRole('heading',{name:`Conta E2E ${record}`,exact:true})).toBeVisible();
  }
  await expect(page.locator('.review-totals')).toContainText('R$ 150,00');
  await page.getByRole('button',{name:'Ativar tema escuro'}).click();await captureForm(page,'revisao-201-escuro');
  await page.getByRole('button',{name:'Ativar tema claro'}).click();
  await page.route('**/api/public/radar/respostas',route=>route.abort());await page.getByRole('button',{name:'Confirmar e enviar',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar envio'}).click();await expect(page.getByRole('alert')).toContainText('Não foi possível conectar');await expect(page.getByRole('heading',{name:'Conta E2E 0'})).toBeVisible();await page.unroute('**/api/public/radar/respostas');await page.getByRole('button',{name:'Confirmar e enviar',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar envio'}).click();await expect(page.getByRole('heading',{name:'Radar Comercial enviado com sucesso!'})).toBeVisible();await page.reload();await page.getByLabel('Selecione seu nome').selectOption(ids.executives[0]!);await expect(page.getByText(/Seu Radar Comercial desta semana já foi enviado/)).toBeVisible();
  expect((await fixture.pool.query('SELECT count(*)::int n FROM respostas_semanais WHERE semana_id=$1 AND executivo_id=$2',[ids.current,ids.executives[0]])).rows[0].n).toBe(1);
});
test('formulário individual: fragmento removido, cookie, semana vazia e uso único',async({page,context})=>{
  await fixture.pool.query("UPDATE automacao_config SET modo_formulario='INDIVIDUAL'");const p=(await fixture.pool.query('SELECT id FROM participantes_semana WHERE semana_id=$1 AND executivo_id=$2',[ids.current,ids.executives[0]])).rows[0];const auth=await transaction(fixture.pool,db=>issueAuthorization(db,p.id,ids.current,new Date(Date.now()+86400000),new Date()));
  await page.goto(`/formulario#token=${auth.token}`);await expect(page.getByRole('heading',{name:'Executivo Fictício 01'})).toBeVisible();expect(page.url()).not.toContain('token');expect((await context.cookies()).find(c=>c.name==='radar_form_authorization')?.httpOnly).toBe(true);await expect(page.getByLabel('Nome da conta ou anunciante')).toHaveCount(0);await expect(page.getByLabel('Selecione seu nome')).toHaveCount(0);expect((await fixture.pool.query('SELECT utilizado_em FROM autorizacoes_formulario WHERE id=$1',[auth.id])).rows[0].utilizado_em).toBeNull();
  await captureForm(page,'formulario-individual');
  await page.getByRole('button',{name:'Adicionar conta',exact:true}).click();await page.locator('.category-card').first().getByLabel('Nome da conta ou anunciante').fill('Conta revisada autorizada');await expect(page.getByRole('status').filter({hasText:'Rascunho salvo com segurança.'})).toBeVisible();await page.reload();await expect(page.getByLabel('Nome da conta ou anunciante')).toHaveValue('Conta revisada autorizada');for(let i=0;i<5;i++)await page.getByRole('button',{name:'Próxima pergunta'}).click();await page.getByRole('button',{name:'Confirmar e enviar'}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar envio'}).click();await expect(page.getByRole('heading',{name:'Radar Comercial enviado com sucesso!'})).toBeVisible();await page.reload();await expect(page.getByRole('heading',{name:'Acesso individual'})).toBeVisible();expect((await fixture.pool.query('SELECT nome_conta FROM contas_radar c JOIN respostas_semanais r ON r.id=c.resposta_id WHERE r.semana_id=$1 AND r.executivo_id=$2 AND categoria=$3',[ids.previous,ids.executives[0],'OPORTUNIDADES'])).rows[0].nome_conta).not.toBe('Conta revisada autorizada');
});
test('dashboard, histórico e restrição do executivo em consultas diretas',async({page,context})=>{
  await session(context);await page.goto('/dashboard');await settled(page);await page.getByText('Consultar valores financeiros históricos (modelo mensal/campanha)',{exact:true}).click();await expect(page.getByText('R$ 9.000,00',{exact:false}).first()).toBeVisible();await page.goto('/historico');await settled(page);await expect(page.locator('table')).toBeVisible();await page.getByRole('button',{name:'Ver detalhes',exact:true}).first().click();await page.getByRole('link',{name:'Consultar histórico desta conta'}).click();await settled(page);await expect(page.locator('h1')).toBeVisible();await page.goto(`/historico/semanas/${ids.previous}`);await settled(page);
  await context.clearCookies();await session(context,'exec@example.com');await page.goto('/dashboard');await settled(page);const forbidden=await page.request.get(`/api/dashboard/comercial?executivo_id=${ids.executives[1]}`);expect(forbidden.status()).toBe(403);expect((await page.request.get('/api/emails')).status()).toBe(403);await page.goto('/usuarios');await expect(page.getByText('Esta página é exclusiva para administradores.')).toBeVisible();
});
test('semanas: encerrar, reabrir, dispensar, reincluir, cancelar e auditoria',async({page,context})=>{
  await session(context);await page.goto(`/semanas/${ids.current}`);await settled(page);const row=page.getByRole('row').filter({hasText:'Executivo Fictício 01'});await row.getByRole('button',{name:'Dispensar',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();await expect(row.getByText('Dispensado',{exact:true})).toBeVisible();await row.getByRole('button',{name:'Reincluir',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();
  for(const action of ['Encerrar coleta','Reabrir coleta','Cancelar coleta']){await page.getByRole('button',{name:action,exact:true}).click();const dialog=page.getByRole('dialog');if(action==='Reabrir coleta'){const date=new Date(Date.now()+86400000);const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date).replace(' ','T');await dialog.getByLabel('Data e horário de encerramento').fill(parts);}await dialog.getByRole('checkbox').check();await dialog.getByRole('button',{name:'Confirmar',exact:true}).click();await expect(dialog).not.toBeVisible();}
  await expect(page.locator('.page-title .week-status')).toHaveText('CANCELADA');expect((await fixture.pool.query('SELECT count(*)::int n FROM auditoria_radar WHERE semana_id=$1',[ids.current])).rows[0].n).toBeGreaterThanOrEqual(5);
});
test('apresentação: todos os slides, teclado, reprodução, pausa, atualização e tela cheia/fallback',async({page,context},info)=>{
  await session(context);await page.goto('/apresentacao');await page.getByRole('button',{name:'Iniciar apresentação',exact:true}).click();await expect(page).toHaveURL(/apresentacao\/exibir/);await expect(page.locator('.slide-counter')).toContainText('Slide 1 de');await expect(page.locator('.sidebar')).toHaveCount(0);const total=Number((await page.locator('.slide-counter').innerText()).split(' de ')[1]);expect(total).toBeGreaterThan(12);
  await mkdir('.test-artifacts/slides',{recursive:true});for(let i=1;i<=total;i++){await expect(page.locator('.slide-counter')).toContainText(`Slide ${i} de`);await page.screenshot({path:`.test-artifacts/slides/slide-${String(i).padStart(3,'0')}.png`});if(i<total)await page.keyboard.press('ArrowRight');}
  await page.keyboard.press('Home');await expect(page.locator('.slide-counter')).toContainText('Slide 1 de');await page.getByLabel('Intervalo da reprodução').selectOption('5');await page.getByRole('button',{name:'Iniciar reprodução automática'}).click();await expect(page.locator('.slide-counter')).toContainText('Slide 2 de',{timeout:8000});await page.getByRole('button',{name:'Pausar reprodução'}).click();await page.keyboard.press('End');await expect(page.getByRole('button',{name:'Próximo slide',exact:true})).toBeDisabled();await page.keyboard.press('Home');await page.getByRole('button',{name:'Ativar tela cheia'}).click();await info.attach('fullscreen-observation',{body:JSON.stringify({fullscreenElement:await page.evaluate(()=>!!document.fullscreenElement),environment:'headless Chromium; physical display validation pending'}),contentType:'application/json'});await page.keyboard.press('Escape');await page.getByRole('button',{name:'Atualizar dados',exact:true}).click();if(await page.getByRole('dialog').isVisible())await page.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();await expect(page.locator('.slide-counter')).toContainText('Slide 1 de');
});
test('automação simulada e controles administrativos não enviam mensagens reais',async({page,context})=>{
  await session(context);await page.goto('/automacao');await page.getByRole('button',{name:'Configurar automação',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('Habilitar automação',{exact:true}).check();await dialog.getByLabel('Motivo da operação').fill('Ativação exclusiva no banco E2E com transporte simulado');await dialog.getByRole('checkbox').last().check();await dialog.getByRole('button',{name:'Confirmar',exact:true}).click();await expect(page.getByRole('heading',{name:'Automação habilitada'})).toBeVisible();await page.getByRole('button',{name:'Verificar tarefas agora'}).click();await page.getByRole('dialog').getByLabel('Motivo da operação').fill('Ciclo simulado de homologação');await page.getByRole('dialog').getByRole('checkbox').check();await page.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();await expect(page.getByRole('dialog')).not.toBeVisible();const messages=JSON.parse(await readFile('.test-artifacts/mail.json','utf8'));expect(messages.length).toBe(2);for(const message of messages){expect(message.to).toEqual(['test@example.com']);expect(message.cc).toEqual([]);}await page.goto('/emails');await settled(page);await expect(page.getByText('ENVIADO',{exact:true}).first()).toBeVisible();
});
test('responsividade e acessibilidade: telas principais nas oito resoluções',async({page,context},info)=>{
  test.setTimeout(240000);await session(context);const sizes=[[360,800],[390,844],[768,1024],[1024,768],[1280,720],[1366,768],[1920,1080],[2560,1440]];const paths=['/dashboard','/historico','/semanas','/executivos','/usuarios','/configuracoes','/meu-perfil','/automacao','/emails','/apresentacao','/formulario'];const findings=[];
  await mkdir('.test-artifacts/screenshots',{recursive:true});for(const [width,height] of sizes){await page.setViewportSize({width:width!,height:height!});for(const path of paths){await page.goto(path);await settled(page);const overflowing=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+2);expect(overflowing,`${path} ${width}x${height}`).toBe(false);await page.screenshot({path:`.test-artifacts/screenshots/${path.slice(1)}-${width}x${height}.png`,fullPage:true});if(width===1366){const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();findings.push({path,violations:result.violations.map(v=>({id:v.id,impact:v.impact,description:v.description,nodes:v.nodes.map(n=>n.target)}))});}}}
  await writeFile('.test-artifacts/accessibility.json',JSON.stringify(findings,null,2));await info.attach('accessibility',{body:JSON.stringify(findings),contentType:'application/json'});expect(findings.flatMap(f=>f.violations.filter(v=>['critical','serious'].includes(v.impact??'')))).toEqual([]);
});
test('acesso expirado, envio vazio explícito e navegação por teclado',async({page})=>{
  await page.goto('/login');await expect(page.getByLabel('E-mail',{exact:true})).toBeVisible();await captureForm(page,'login');await page.getByLabel('E-mail',{exact:true}).focus();await expect(page.getByLabel('E-mail',{exact:true})).toBeFocused();await page.keyboard.press('Tab');await expect(page.getByLabel('Senha',{exact:true})).toBeFocused();
  await fixture.pool.query("UPDATE automacao_config SET modo_formulario='INDIVIDUAL'");
  const p=(await fixture.pool.query('SELECT id FROM participantes_semana WHERE semana_id=$1 AND executivo_id=$2',[ids.current,ids.executives[0]])).rows[0];
  const auth=await transaction(fixture.pool,db=>issueAuthorization(db,p.id,ids.current,new Date(Date.now()-1000),new Date(Date.now()-2000)));
  await page.goto(`/formulario#token=${auth.token}`);await expect(page.getByRole('heading',{name:'Acesso individual'})).toBeVisible();await expect(page.locator('.account-editor')).toHaveCount(0);
  await fixture.pool.query("UPDATE automacao_config SET modo_formulario='GERAL'");await page.goto('/formulario');await page.getByLabel('Selecione seu nome').selectOption(ids.executives[0]!);await expect(page.locator('.account-editor')).toBeVisible();for(let i=0;i<5;i++)await page.getByRole('button',{name:'Próxima pergunta'}).click();await page.getByRole('button',{name:'Confirmar e enviar',exact:true}).click();
  const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();await dialog.getByRole('checkbox').check();await dialog.getByRole('button',{name:'Confirmar envio'}).click();await expect(page.getByRole('heading',{name:'Radar Comercial enviado com sucesso!'})).toBeVisible();
});
test('templates de e-mail: HTML, texto, escaping e capturas sem SMTP',async({page})=>{
  await mkdir('.test-artifacts/templates',{recursive:true});
  for(const type of ['SOLICITACAO_PREENCHIMENTO','LEMBRETE_PREENCHIMENTO','CONFIRMACAO_RESPOSTA']){
    const mail=renderMail(type,{nome:'Executivo Fictício <script>invalid</script>',semana:48,ano:2026,inicio:'2026-11-23',fim:'2026-11-27',encerramento:'2026-11-28T02:59:00Z',timezone:'America/Sao_Paulo',enviado:'2026-11-27T17:00:00Z',link:type==='CONFIRMACAO_RESPOSTA'?undefined:'https://example.invalid/formulario',contas:[{categoria:'POTENCIAL_INVESTIMENTO',nome_conta:'Conta fictícia',observacao:'Informação apenas de teste.',valor_atual_mensal:'100.00',valor_potencial_mensal:'150.00',valor_campanha:'200.00'}]});
    expect(mail.text).toContain('Radar Comercial');expect(mail.html).toContain('&lt;script&gt;');await page.setContent(mail.html);await expect(page.locator('script')).toHaveCount(0);
    for(const width of [390,1366]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);await page.screenshot({path:`.test-artifacts/templates/${type}-${width}.png`,fullPage:true});}
    const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa']).analyze();expect(axe.violations.filter(v=>['serious','critical'].includes(v.impact??''))).toEqual([]);
  }
});
