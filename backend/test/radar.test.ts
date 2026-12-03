import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from 'dotenv';
import { Temporal } from '@js-temporal/polyfill';
import { isoWeek, localInstant, defaultSchedule } from '../src/radar/time.js';
import { cents, decimal, groupsSchema } from '../src/radar/validation.js';

if(process.env.RADAR_SKIP_ENV_FILE!=='1') config({ path: fileURLToPath(new URL('../../.env',import.meta.url)),quiet: true });
process.env.LOG_LEVEL='silent'; process.env.CORS_ORIGINS='http://localhost:5174';
const { buildApp } = await import('../src/app.js');
const { seedExecutivos,seedAdmin,seedConfig } = await import('../src/seeds.js');
const { transaction } = await import('../src/security.js');
const { syncWeeks,snapshot } = await import('../src/radar/service.js');
const empty = () => ({ OPORTUNIDADES: [], CONTAS_TRAVADAS: [], POTENCIAL_INVESTIMENTO: [], NOVAS_CONTAS_RADAR: [] });
const account = (nome_conta='Conta fictícia',extra={}) => ({ nome_conta, ...extra });
const password='Isolated-Radar-Test-Password';
const local = (offset: number) => Temporal.Instant.fromEpochMilliseconds(Date.now()+offset).toZonedDateTimeISO('America/Sao_Paulo').toPlainDateTime().toString({ smallestUnit: 'second' });

test('ISO: referência, segunda a sexta, transição de anos e semana 53', () => {
  assert.deepEqual(isoWeek('2026-11-24'),{ ano_iso:2026,semana_iso:48,data_inicio:'2026-11-23',data_fim:'2026-11-27' });
  assert.deepEqual(isoWeek('2021-01-01'),{ ano_iso:2020,semana_iso:53,data_inicio:'2020-12-28',data_fim:'2021-01-01' });
  assert.equal(isoWeek('2024-12-30').ano_iso,2025); assert.equal(isoWeek('2024-12-30').semana_iso,1);
  assert.throws(() => isoWeek('2026-02-30'));
});
test('horários seguem o fuso configurado e rejeitam ambiguidades de DST', () => {
  const schedule=defaultSchedule('2026-11-24',{ dia_envio:5,horario_envio:'09:00',horario_encerramento:'23:59',timezone:'America/Sao_Paulo' });
  assert.equal(schedule.abertura_em,'2026-11-27T12:00:00Z'); assert.equal(schedule.encerramento_em,'2026-11-28T17:00:00Z');
  assert.equal(localInstant('2026-11-27T09:00','America/Manaus'),'2026-11-27T13:00:00Z');
  assert.throws(() => localInstant('2026-03-08T02:30','America/New_York'));
  assert.throws(() => localInstant('2026-11-01T01:30','America/New_York'));
});
test('valores financeiros: precisão, opcionais, não negativos e categorias', () => {
  assert.equal(decimal(cents('0.30')-cents('0.10')),'0.20');
  assert.equal(decimal(cents('99999999999999.99')-cents('99999999999999.98')),'0.01');
  assert.ok(groupsSchema.safeParse({ ...empty(),POTENCIAL_INVESTIMENTO:[account()] }).success);
  for(const extra of [{ valor_atual_mensal:'-1.00' },{ valor_campanha:'0.001' },{ valor_atual_mensal:10 },{ valor_atual_mensal:'10.00',valor_potencial_mensal:'9.00' }]) assert.ok(!groupsSchema.safeParse({ ...empty(),POTENCIAL_INVESTIMENTO:[account('Fictícia',extra)] }).success);
  assert.ok(!groupsSchema.safeParse({ ...empty(),OPORTUNIDADES:[account('Fictícia',{ valor_campanha:'1.00' })] }).success);
});

test('Etapa 03: fluxo real em PostgreSQL isolado', { timeout:180000 },async t => {
  const url=process.env.TEST_DATABASE_URL; assert.ok(url); assert.match(new URL(url).pathname,/_test$/); assert.notEqual(new URL(url).pathname,new URL(process.env.DATABASE_URL!).pathname);
  const schema=`radar_${randomUUID().replaceAll('-','')}`; const bootstrap=new pg.Pool({ connectionString:url });
  await bootstrap.query(`CREATE SCHEMA "${schema}"`); await bootstrap.end();
  const pool=new pg.Pool({ connectionString:url,options:`-c search_path=${schema}`,max:10 });
  const directory=new URL('../../database/migrations/',import.meta.url);
  for(const file of (await readdir(directory)).filter(file=>file.endsWith('.sql')).sort()) await pool.query(await readFile(new URL(file,directory),'utf8'));
  await seedExecutivos(pool,[{ nome:'Alfa Fictícia',email:'alfa@example.com' },{ nome:'Beta Fictícia',email:'beta@example.com' },{ nome:'Gama Fictícia',email:'gama@example.com' }]);
  await seedAdmin(pool,{ nome:'Admin Fictício',email:'admin@example.com',senha:password }); await seedConfig(pool,'cc@example.com');
  const app=buildApp(pool); let ip=1;
  const req=(method:'GET'|'POST'|'PATCH',path:string,body?:unknown,cookie?:string)=>app.inject({ method,url:`/api${path}`,remoteAddress:`127.0.2.${ip++%240+1}`,headers:{ origin:'http://localhost:5174','x-radar-csrf':'1',...(cookie?{cookie}:{}) },...(body!==undefined?{payload:body as object}:{}) });
  const login=async(email:string)=>{const r=await req('POST','/auth/login',{email,senha:password});assert.equal(r.statusCode,200,r.body);return String(r.headers['set-cookie']).split(';')[0]!;};
  const admin=await login('admin@example.com');
  const executives=(await pool.query('SELECT id,email FROM executivos ORDER BY email')).rows;
  const alfa=executives[0].id as string; const beta=executives[1].id as string; const gama=executives[2].id as string;
  let weekId=''; let previousResponse=''; let originalDate=''; let originalAccount=''; let betaUser=''; let futureWeek='';
  const create=async(reference:string,start?:string,end?:string)=>{ const r=await req('POST','/semanas',{data_referencia:reference,...(start?{abertura_local:start}:{}),...(end?{encerramento_local:end}:{})},admin);assert.equal(r.statusCode,201,r.body);return r.json(); };
  const action=async(id:string,name:string,extra={})=>{const r=await req('POST',`/semanas/${id}/${name}`,{confirmar:true,...extra},admin);assert.equal(r.statusCode,200,r.body);return r.json();};
  const submit=async(id:string,executivo_id:string,contas:unknown=empty(),extra={})=>req('POST','/public/radar/respostas',{semana_id:id,executivo_id,contas,confirmar_sem_contas:true,...extra});
  try {
    await t.test('nenhuma coleta, criação programada, ISO, duplicidade e snapshot de configurações',async()=>{
      assert.equal((await req('GET','/public/radar/semana-atual')).json().semana,null);
      const initialList=await req('GET','/semanas',undefined,admin);assert.equal(initialList.statusCode,200,initialList.body);assert.deepEqual(initialList.json(),[]);
      const week=await create('2035-01-01'); weekId=week.id;
      const list=await req('GET','/semanas',undefined,admin);assert.equal(list.statusCode,200,list.body);assert.equal(list.json()[0].id,weekId);
      assert.equal(week.status,'PROGRAMADA');assert.equal(week.data_inicio,'2035-01-01');assert.equal(week.data_fim,'2035-01-05');
      assert.equal((await req('POST','/semanas',{data_referencia:'2035-01-02'},admin)).statusCode,409);
      const before=week.abertura_em;
      await req('PATCH','/configuracoes',{horario_envio:'08:00'},admin);
      assert.equal((await req('GET',`/semanas/${weekId}`,undefined,admin)).json().abertura_em,before);
      assert.equal((await submit(weekId,alfa)).statusCode,409);
      assert.deepEqual((await req('GET','/public/radar/participantes')).json(),[]);
    });
    await t.test('antecipação por feriado preserva referência e abre automaticamente',async()=>{
      const r=await req('PATCH',`/semanas/${weekId}`,{abertura_local:local(-60000),encerramento_local:local(3600000),confirmar:true},admin);
      assert.equal(r.statusCode,200,r.body);assert.equal(r.json().status,'ABERTA');assert.equal(r.json().data_inicio,'2035-01-01');
      assert.equal((await req('GET','/public/radar/semana-atual')).json().semana.id,weekId);
      const participants=(await req('GET','/public/radar/participantes')).json();assert.equal(participants.length,3);
      assert.ok(participants.every((p:object)=>Object.keys(p).sort().join(',')==='id,nome'));
      await transaction(pool,db=>snapshot(db,weekId));assert.equal((await pool.query('SELECT count(*)::int AS n FROM participantes_semana WHERE semana_id=$1',[weekId])).rows[0].n,3);
    });
    await t.test('horários sobrepostos e aberturas simultâneas são impedidos',async()=>{
      const overlap=await req('POST','/semanas',{data_referencia:'2035-01-08',abertura_local:local(-30000),encerramento_local:local(7200000)},admin);assert.equal(overlap.statusCode,409);
      const scheduled=await create('2035-01-08');futureWeek=scheduled.id;
      assert.equal((await req('POST',`/semanas/${futureWeek}/abrir`,{confirmar:true,encerramento_local:local(7200000)},admin)).statusCode,409);
    });
    await t.test('cadastros posteriores não alteram participantes históricos; inclusão e dispensa auditadas',async()=>{
      const created=await req('POST','/executivos',{nome:'Novo Fictício',email:'novo@example.com'},admin);assert.equal(created.statusCode,201);
      await req('PATCH',`/executivos/${gama}/status`,{ativo:false},admin);
      assert.equal((await req('GET',`/semanas/${weekId}`,undefined,admin)).json().participantes,3);
      const added=await req('POST',`/semanas/${weekId}/participantes`,{executivo_id:created.json().id,confirmar:true},admin);assert.equal(added.statusCode,200,added.body);
      const removed=await req('PATCH',`/semanas/${weekId}/participantes/${added.json().id}`,{dispensado:true,confirmar:true},admin);assert.equal(removed.statusCode,200);
      assert.equal((await req('GET',`/semanas/${weekId}`,undefined,admin)).json().participantes,3);
      assert.equal((await submit(weekId,created.json().id)).statusCode,403);
    });
    await t.test('validação de campos, tamanho técnico e executivo não elegível',async()=>{
      assert.equal((await submit(weekId,randomUUID())).statusCode,403);
      assert.equal((await submit(weekId,alfa,{...empty(),OPORTUNIDADES:[account('')]})).statusCode,400);
      assert.equal((await submit(weekId,alfa,{...empty(),OPORTUNIDADES:[account('Nome',{observacao:'x'.repeat(5001)})]})).statusCode,400);
      assert.equal((await submit(weekId,alfa,{...empty(),OPORTUNIDADES:[account('Nome',{observacao:'x'.repeat(1024*1024)})]})).statusCode,413);
      assert.equal((await submit(weekId,alfa,empty(),{confirmar_sem_contas:false})).statusCode,400);
    });
    await t.test('envio válido com quatro categorias, valores exatos e nenhuma consulta pública de conteúdo',async()=>{
      const data={ OPORTUNIDADES:[account('Alfa negócio',{observacao:'Linha um\nLinha dois'}),account('Alfa negócio')],CONTAS_TRAVADAS:[account('Impedimento')],POTENCIAL_INVESTIMENTO:[account('Investimento',{valor_atual_mensal:'0.10',valor_potencial_mensal:'0.30',valor_campanha:'100.01'})],NOVAS_CONTAS_RADAR:[account('Nova conta')] };
      const r=await submit(weekId,alfa,data);assert.equal(r.statusCode,201,r.body);assert.equal(r.json().quantidades.OPORTUNIDADES,2);
      const stored=(await pool.query('SELECT id,enviado_em FROM respostas_semanais WHERE semana_id=$1 AND executivo_id=$2',[weekId,alfa])).rows[0];previousResponse=stored.id;originalDate=stored.enviado_em.toISOString();
      const detail=(await req('GET',`/semanas/${weekId}/respostas/${previousResponse}`,undefined,admin)).json();assert.equal(detail.contas.length,5);
      const investment=detail.contas.find((item:{categoria:string})=>item.categoria==='POTENCIAL_INVESTIMENTO');assert.equal(investment.incremento_mensal,'0.20');assert.equal(investment.valor_campanha,'100.01');originalAccount=investment.id;
      const copied=(await req('GET',`/radar/reaproveitamento?semana_id=${futureWeek}&executivo_id=${alfa}`,undefined,admin)).json().contas;
      assert.equal(copied.OPORTUNIDADES.length,2);assert.equal(copied.OPORTUNIDADES[0].observacao,'Linha um\nLinha dois');
      assert.equal(copied.POTENCIAL_INVESTIMENTO[0].valor_atual_mensal,'0.10');assert.equal(copied.POTENCIAL_INVESTIMENTO[0].valor_potencial_mensal,'0.30');assert.equal(copied.POTENCIAL_INVESTIMENTO[0].valor_campanha,'100.01');
      const status=(await req('GET',`/public/radar/status/${alfa}?semana_id=${weekId}`)).json();assert.deepEqual(status,{apto:false,respondeu:true});
      assert.equal((await req('GET',`/semanas/${weekId}/respostas/${previousResponse}`)).statusCode,401);
      assert.equal((await req('GET',`/public/radar/respostas/${previousResponse}`)).statusCode,404);
      assert.equal((await req('GET',`/radar/reaproveitamento?semana_id=${futureWeek}&executivo_id=${alfa}`)).statusCode,401);
      assert.equal((await submit(weekId,alfa,data)).statusCode,409);
    });
    await t.test('envio vazio concorrente gera uma única resposta válida e indicadores corretos',async()=>{
      const results=await Promise.all([submit(weekId,beta),submit(weekId,beta)]);assert.deepEqual(results.map(r=>r.statusCode).sort(),[201,409]);
      const totals=(await req('GET',`/semanas/${weekId}`,undefined,admin)).json();assert.equal(totals.participantes,3);assert.equal(totals.respostas,2);assert.equal(totals.pendentes,1);assert.equal(totals.taxa,'66.7');
      const participant=(await req('GET',`/semanas/${weekId}/participantes?busca=Beta`,undefined,admin)).json()[0];
      await req('PATCH',`/semanas/${weekId}/participantes/${participant.id}`,{dispensado:true,confirmar:true},admin);
      const after=(await req('GET',`/semanas/${weekId}`,undefined,admin)).json();assert.equal(after.participantes,3);assert.equal(after.respostas,2);
    });
    await t.test('falha no meio da transação não deixa resposta nem contas parciais',async()=>{
      // This origin is denied only after the first account would have been inserted.
      const failed=await submit(weekId,gama,{...empty(),OPORTUNIDADES:[account('Primeira'),account('Origem proibida',{conta_origem_id:originalAccount})]});assert.equal(failed.statusCode,400);
      assert.equal((await pool.query('SELECT id FROM respostas_semanais WHERE semana_id=$1 AND executivo_id=$2',[weekId,gama])).rowCount,0);
      assert.equal((await pool.query("SELECT id FROM contas_radar WHERE nome_conta='Primeira'")).rowCount,0);
    });
    await t.test('preenchimento administrativo de pendente é auditado',async()=>{
      const r=await req('POST',`/semanas/${weekId}/respostas`,{semana_id:weekId,executivo_id:gama,contas:empty(),confirmar:true,confirmar_sem_contas:true},admin);assert.equal(r.statusCode,201,r.body);
      assert.equal((await pool.query("SELECT id FROM auditoria_radar WHERE semana_id=$1 AND acao='PREENCHIMENTO_ADMINISTRATIVO'",[weekId])).rowCount,1);
      assert.equal((await req('GET',`/semanas/${weekId}`,undefined,admin)).json().taxa,'100.0');
    });
    await t.test('encerramento manual impede envios e permite edição com histórico e auditoria',async()=>{
      await action(weekId,'encerrar');assert.equal((await submit(weekId,alfa)).statusCode,409);
      const before=(await req('GET',`/semanas/${weekId}/respostas/${previousResponse}`,undefined,admin)).json();
      const edited=await req('PATCH',`/semanas/${weekId}/respostas/${previousResponse}`,{contas:{...empty(),OPORTUNIDADES:[account('Correção administrativa')]},confirmar:true,atualizado_em:before.atualizado_em},admin);assert.equal(edited.statusCode,200,edited.body);assert.equal(edited.json().enviado_em,originalDate);
      assert.ok((await pool.query('SELECT removida_em FROM contas_radar WHERE id=$1',[originalAccount])).rows[0].removida_em);
      const audit=(await pool.query("SELECT dados_anteriores,dados_posteriores FROM auditoria_radar WHERE resposta_id=$1 AND acao='EDITAR_RESPOSTA'",[previousResponse])).rows[0];assert.equal(audit.dados_anteriores.contas.length,5);assert.equal(audit.dados_posteriores.contas.length,1);
      const stale=await req('PATCH',`/semanas/${weekId}/respostas/${previousResponse}`,{contas:empty(),confirmar:true,atualizado_em:before.atualizado_em},admin);assert.equal(stale.statusCode,409);
    });
    await t.test('reabertura preserva participantes; cancelamento bloqueia novos envios',async()=>{
      const before=(await pool.query('SELECT count(*)::int AS n FROM participantes_semana WHERE semana_id=$1',[weekId])).rows[0].n;
      const reopened=await action(weekId,'reabrir',{encerramento_local:local(3600000)});assert.equal(reopened.status,'ABERTA');
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM participantes_semana WHERE semana_id=$1',[weekId])).rows[0].n,before);
      await action(weekId,'cancelar');assert.equal((await submit(weekId,alfa)).statusCode,409);
      assert.equal((await req('POST',`/semanas/${weekId}/reabrir`,{confirmar:true,encerramento_local:local(3600000)},admin)).statusCode,409);
    });
    await t.test('edição de coleta cancelada exige autorização explícita e motivo auditado',async()=>{
      const before=(await req('GET',`/semanas/${weekId}/respostas/${previousResponse}`,undefined,admin)).json();
      const payload={contas:{...empty(),OPORTUNIDADES:[account('Correção autorizada')]},confirmar:true,atualizado_em:before.atualizado_em};
      assert.equal((await req('PATCH',`/semanas/${weekId}/respostas/${previousResponse}`,payload,admin)).statusCode,409);
      assert.equal((await req('PATCH',`/semanas/${weekId}/respostas/${previousResponse}`,{...payload,autorizar_cancelada:true,motivo:'Correção fictícia autorizada'},admin)).statusCode,200);
      assert.equal((await pool.query("SELECT id FROM auditoria_radar WHERE acao='EDITAR_RESPOSTA_CANCELADA' AND resposta_id=$1",[previousResponse])).rowCount,1);
    });
    await t.test('abertura manual e reaproveitamento buscam última resposta disponível, mesmo com lacuna',async()=>{
      await action(futureWeek,'cancelar');
      const next=await create('2035-01-15');futureWeek=next.id;
      await action(futureWeek,'abrir',{encerramento_local:local(3600000)});
      const previous=(await req('GET',`/radar/reaproveitamento?semana_id=${futureWeek}&executivo_id=${alfa}`,undefined,admin)).json();assert.equal(previous.origem.id,weekId);assert.equal(previous.contas.OPORTUNIDADES[0].nome_conta,'Correção autorizada');
      const source=previous.contas.OPORTUNIDADES[0].conta_origem_id;
      previous.contas.OPORTUNIDADES[0].nome_conta='Cópia alterada';
      const posted=await req('POST',`/semanas/${futureWeek}/respostas`,{semana_id:futureWeek,executivo_id:alfa,contas:previous.contas,confirmar:true},admin);assert.equal(posted.statusCode,201,posted.body);
      assert.equal((await pool.query('SELECT nome_conta FROM contas_radar WHERE id=$1',[source])).rows[0].nome_conta,'Correção autorizada');
      const copied=(await pool.query('SELECT id,conta_origem_id FROM contas_radar WHERE conta_origem_id=$1',[source])).rows[0];assert.notEqual(copied.id,source);
    });
    await t.test('permissões de executivo, gestor e ausência de exposição histórica pública',async()=>{
      const created=await req('POST','/usuarios',{nome:'Exec Fictício',email:'exec@example.com',perfil:'EXECUTIVO',executivo_id:beta,senha:password},admin);assert.equal(created.statusCode,201);betaUser=await login('exec@example.com');
      await req('POST','/usuarios',{nome:'Gestor Fictício',email:'gestor@example.com',perfil:'GESTOR',senha:password},admin);const manager=await login('gestor@example.com');
      for(const cookie of [betaUser,manager]) for(const path of ['/semanas',`/semanas/${weekId}`,`/semanas/${weekId}/respostas/${previousResponse}`,`/semanas/${weekId}/auditoria`]) assert.equal((await req('GET',path,undefined,cookie)).statusCode,403);
      assert.equal((await req('GET',`/radar/reaproveitamento?semana_id=${futureWeek}&executivo_id=${alfa}`,undefined,betaUser)).statusCode,403);
      assert.equal((await req('GET',`/radar/reaproveitamento?semana_id=${futureWeek}&executivo_id=${beta}`,undefined,manager)).statusCode,403);
      const own=await req('GET',`/radar/reaproveitamento?semana_id=${futureWeek}&executivo_id=${beta}`,undefined,betaUser);assert.equal(own.statusCode,200);assert.equal(own.json().origem.id,weekId);
      assert.equal((await req('POST','/radar/respostas',{semana_id:futureWeek,executivo_id:alfa,contas:empty(),confirmar_sem_contas:true},betaUser)).statusCode,403);
      assert.equal((await req('POST','/radar/respostas',{semana_id:futureWeek,executivo_id:beta,contas:own.json().contas,confirmar_sem_contas:true},betaUser)).statusCode,201);
      for(const path of ['/public/radar/semana-atual','/public/radar/participantes',`/public/radar/status/${alfa}?semana_id=${futureWeek}`]) {const body=(await req('GET',path)).body;for(const forbidden of ['@example.com','Correção autorizada','Cópia alterada','senha_hash','email_snapshot'])assert.ok(!body.includes(forbidden));}
    });
    await t.test('encerramento programado sem cron e snapshots ao primeiro acesso após abertura',async()=>{
      await pool.query("UPDATE semanas_comerciais SET abertura_em=clock_timestamp()-interval '2 hours',encerramento_em=clock_timestamp()-interval '1 hour' WHERE id=$1",[futureWeek]);
      assert.equal((await req('GET',`/semanas/${futureWeek}`,undefined,admin)).json().status,'ENCERRADA');
      assert.equal((await submit(futureWeek,beta)).statusCode,409);
      const programmed=await create('2035-01-22');
      await pool.query("UPDATE semanas_comerciais SET abertura_em=clock_timestamp()-interval '1 minute',encerramento_em=clock_timestamp()+interval '1 hour' WHERE id=$1",[programmed.id]);
      assert.equal((await req('GET','/public/radar/semana-atual')).json().semana.id,programmed.id);
      assert.equal((await pool.query('SELECT status FROM semanas_comerciais WHERE id=$1',[programmed.id])).rows[0].status,'ABERTA');
      const participants=(await req('GET',`/semanas/${programmed.id}/participantes`,undefined,admin)).json();assert.equal(participants.length,3);assert.ok(!participants.some((p:{executivo_id:string})=>p.executivo_id===gama));
      await action(programmed.id,'encerrar');
    });
    await t.test('transição automática ocorre antes de mudança de cadastro e preserva snapshot',async()=>{
      const programmed=await create('2035-01-29');
      await pool.query("UPDATE semanas_comerciais SET abertura_em=clock_timestamp()-interval '1 minute',encerramento_em=clock_timestamp()+interval '1 hour' WHERE id=$1",[programmed.id]);
      assert.equal((await req('PATCH',`/executivos/${beta}`,{nome:'Nome posterior'},admin)).statusCode,200);
      const participant=(await pool.query('SELECT nome_snapshot FROM participantes_semana WHERE semana_id=$1 AND executivo_id=$2',[programmed.id,beta])).rows[0];assert.equal(participant.nome_snapshot,'Beta Fictícia');
      await action(programmed.id,'encerrar');
    });
    await t.test('auditoria registra ações e não contém credenciais',async()=>{
      const rows=(await req('GET',`/semanas/${weekId}/auditoria`,undefined,admin)).json();
      for(const action of ['CRIAR_SEMANA','ALTERAR_HORARIOS','INCLUIR_PARTICIPANTE','DISPENSAR_PARTICIPANTE','ENCERRAR_COLETA','REABRIR_COLETA','CANCELAR_COLETA','EDITAR_RESPOSTA']) assert.ok(rows.some((row:{acao:string})=>row.acao===action),action);
      assert.ok(!JSON.stringify(rows).includes(password));assert.ok(!JSON.stringify(rows).includes('token_hash'));
      await transaction(pool,db=>syncWeeks(db));
      assert.equal((await pool.query("SELECT count(*)::int AS n FROM semanas_comerciais WHERE status='ABERTA'")).rows[0].n,0);
    });
    await t.test('constraint impede inconsistência entre participante, executivo e semana',async()=>{
      const participant=(await pool.query('SELECT id FROM participantes_semana WHERE semana_id=$1 AND executivo_id=$2',[weekId,alfa])).rows[0].id;
      await assert.rejects(pool.query('INSERT INTO respostas_semanais(semana_id,executivo_id,participante_id) VALUES($1,$2,$3)',[futureWeek,gama,participant]),{code:'23503'});
    });
    await t.test('duas aberturas manuais concorrentes não criam coletas simultâneas',async()=>{
      const one=await create('2035-02-05');const two=await create('2035-02-12');
      const responses=await Promise.all([req('POST',`/semanas/${one.id}/abrir`,{confirmar:true,encerramento_local:local(3600000)},admin),req('POST',`/semanas/${two.id}/abrir`,{confirmar:true,encerramento_local:local(3600000)},admin)]);
      assert.deepEqual(responses.map(r=>r.statusCode).sort(),[200,409]);
      const winner=responses.find(r=>r.statusCode===200)!.json();await action(winner.id,'encerrar');
    });
  } finally { await app.close(); }
});
