import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes,randomUUID } from 'node:crypto';
import { readFile,readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config as dotenv } from 'dotenv';
import { readMailConfig,mailReady } from '../src/email/config.js';
import { renderMail } from '../src/email/templates.js';
import { encryptToken,decryptToken } from '../src/email/crypto.js';
import { classifyMailError,type MailTransport,type OutgoingMail } from '../src/email/transport.js';
import { processOne } from '../src/email/worker.js';
import { enqueue } from '../src/email/queue.js';
import { createAutomation } from '../src/automation/runtime.js';
import { automationCycle,recoverQueue } from '../src/automation/service.js';
import { issueAuthorization,authorizedParticipant } from '../src/radar/authorization.js';
import { groupsSchema } from '../src/radar/validation.js';
if(process.env.RADAR_SKIP_ENV_FILE!=='1') dotenv({path:fileURLToPath(new URL('../../.env',import.meta.url)),quiet:true});
process.env.LOG_LEVEL='silent';process.env.CORS_ORIGINS='http://localhost:5174';
const {buildApp}=await import('../src/app.js');
const {transaction,hashPassword}=await import('../src/security.js');
const {seedExecutivos,seedAdmin,seedConfig}=await import('../src/seeds.js');
const {submit,snapshot,writeAccounts}=await import('../src/radar/service.js');
const empty=()=>groupsSchema.parse({OPORTUNIDADES:[],CONTAS_TRAVADAS:[],POTENCIAL_INVESTIMENTO:[],NOVAS_CONTAS_RADAR:[]});
test('SMTP: padrões seguros, LIVE bloqueado em desenvolvimento e configuração incompleta',()=>{
  const config=readMailConfig({});assert.equal(config.mode,'disabled');assert.equal(config.enabled,false);assert.equal(config.automationEnabled,false);assert.equal(mailReady(config),false);
  const live=readMailConfig({EMAIL_MODE:'live',SMTP_ENABLED:'true',SMTP_HOST:'smtp.example.com',SMTP_FROM_EMAIL:'test@example.com',PUBLIC_APP_URL:'http://localhost:5174'});assert.equal(mailReady(live),false);
  assert.equal(readMailConfig({SMTP_ENABLED:'invalid'}).enabled,false);
  assert.equal(mailReady(readMailConfig({EMAIL_MODE:'test',SMTP_ENABLED:'true',SMTP_HOST:'local',SMTP_FROM_EMAIL:'test@example.com',SMTP_TEST_RECIPIENTS:'safe@example.com',DATABASE_URL:'postgres://localhost/main'})),false);
});
test('tokens: AES-GCM com contexto, chave externa e proteção contra adulteração',()=>{
  const key=randomBytes(32),token=randomBytes(32).toString('base64url');const cipher=encryptToken(token,key,'job');assert.ok(!cipher.includes(token));assert.equal(decryptToken(cipher,key,'job'),token);assert.throws(()=>decryptToken(cipher,key,'other'));assert.throws(()=>decryptToken(cipher,randomBytes(32),'job'));
});
test('SMTP: falha transitória, permanente, autenticação e resultado indeterminado',()=>{
  assert.equal(classifyMailError({responseCode:450,command:'DATA'}).status,'FALHA_TEMPORARIA');assert.equal(classifyMailError({responseCode:550}).status,'FALHA_DEFINITIVA');assert.ok(classifyMailError({code:'EAUTH'}).authentication);assert.equal(classifyMailError({code:'ECONNRESET',command:'DATA'}).status,'ENVIO_INDETERMINADO');assert.equal(classifyMailError({code:'ETIMEDOUT',command:'CONN'}).status,'FALHA_TEMPORARIA');
});
test('templates: HTML escapado, todas as contas, centavos, ausência e campanha separada',()=>{
  const mail=renderMail('CONFIRMACAO_RESPOSTA',{nome:'<script>alert(1)</script>',semana:48,ano:2026,inicio:'2026-11-23',fim:'2026-11-27',encerramento:'2026-11-28T02:59:00Z',timezone:'America/Sao_Paulo',enviado:'2026-11-27T13:00:00Z',contas:[{categoria:'POTENCIAL_INVESTIMENTO',nome_conta:'<img src=x>',observacao:'Linha 1\nLinha 2',valor_atual_mensal:'0.10',valor_potencial_mensal:'0.30',valor_campanha:'100.00'}]});
  assert.ok(!mail.html.includes('<script>'));assert.ok(mail.html.includes('&lt;img'));assert.ok(mail.text.includes('R$ 0,20'));assert.ok(mail.text.includes('Campanha pontual: R$ 100,00'));assert.ok(mail.text.includes('Nenhum registro informado.'));assert.ok(mail.html.includes('Linha 1<br>Linha 2'));assert.ok(!mail.text.includes('token='));
});

test('Etapa 06: PostgreSQL isolado, relógio controlado e transporte simulado',{timeout:180000},async t=>{
  const url=process.env.TEST_DATABASE_URL!;assert.ok(url);assert.match(new URL(url).pathname,/_test$/);assert.notEqual(new URL(url).pathname,new URL(process.env.DATABASE_URL!).pathname);
  const schema=`automation_${randomUUID().replaceAll('-','')}`;const bootstrap=new pg.Pool({connectionString:url});await bootstrap.query(`CREATE SCHEMA "${schema}"`);await bootstrap.end();
  const pool=new pg.Pool({connectionString:url,options:`-c search_path=${schema}`,max:10});
  const directory=new URL('../../database/migrations/',import.meta.url);for(const file of (await readdir(directory)).filter(file=>file.endsWith('.sql')).sort())await pool.query(await readFile(new URL(file,directory),'utf8'));
  await seedConfig(pool,'corporate-copy@example.com');await seedExecutivos(pool,[{nome:'Alfa Fictícia',email:'alfa@example.com'},{nome:'Beta Fictícia',email:'beta@example.com'},{nome:'Gama Fictícia',email:'gama@example.com'}]);
  const password='Isolated-Automation-Test-Password';await seedAdmin(pool,{nome:'Administrador Fictício',email:'admin@example.com',senha:password});
  const executives=(await pool.query('SELECT id FROM executivos ORDER BY email')).rows;const hash=await hashPassword(password);
  await pool.query("INSERT INTO usuarios(nome,email,senha_hash,perfil,executivo_id) VALUES('Gestor Fictício','gestor@example.com',$1,'GESTOR',NULL),('Executivo Fictício','exec@example.com',$1,'EXECUTIVO',$2)",[hash,executives[0].id]);
  const config=readMailConfig({NODE_ENV:'test',EMAIL_MODE:'test',SMTP_ENABLED:'true',AUTOMATION_ENABLED:'true',INDIVIDUAL_LINKS_ENABLED:'true',SMTP_HOST:'smtp.example.test',SMTP_FROM_EMAIL:'radar@example.com',SMTP_TEST_RECIPIENTS:'authorized@example.com',DATABASE_URL:url,EMAIL_ENCRYPTION_KEY:randomBytes(32).toString('base64')});
  let now=new Date('2026-11-27T12:01:00Z');let failure:unknown=null;let verifies=0;const sent:OutgoingMail[]=[];
  const transport:MailTransport={verify:async()=>{verifies++;},send:async mail=>{if(failure)throw failure;sent.push(mail);return {accepted:[...mail.to,...mail.cc],messageId:mail.messageId};}};
  const app=buildApp(pool,{config,transport,clock:()=>now});let ip=0;
  const req=(method:'GET'|'POST'|'PATCH',path:string,payload?:unknown,cookie?:string)=>app.inject({method,url:`/api${path}`,remoteAddress:`127.2.0.${++ip%240+1}`,headers:{origin:'http://localhost:5174','x-radar-csrf':'1',...(cookie?{cookie}:{})},...(payload?{payload:payload as object}:{})});
  const login=async(email:string)=>{const r=await req('POST','/auth/login',{email,senha:password});assert.equal(r.statusCode,200,r.body);return String(r.headers['set-cookie']).split(';')[0]!;};
  const admin=await login('admin@example.com'),manager=await login('gestor@example.com'),executive=await login('exec@example.com');
  const reset=async()=>{
    // Explicitly isolated schema only. No operation in this suite targets the primary database.
    assert.match(schema,/^automation_[a-f0-9]+$/);
    await pool.query(`TRUNCATE "${schema}".semanas_comerciais CASCADE`);await pool.query('DELETE FROM emails_fila');await pool.query('DELETE FROM automacao_execucoes');
    await pool.query("UPDATE automacao_config SET habilitada=true,lembrete_habilitado=true,modo_formulario='GERAL',bloqueio_smtp=false WHERE id=1");await pool.query('UPDATE executivos SET ativo=true');await pool.query("UPDATE configuracoes SET horario_envio='09:00',horario_lembrete='18:00',horario_encerramento='23:59',dia_envio=5 WHERE id=1");
    now=new Date('2026-11-27T12:01:00Z');failure=null;sent.length=0;
  };
  const cycle=()=>transaction(pool,db=>automationCycle(db,config,now));
  const open=async()=>{await cycle();const week=(await pool.query("SELECT * FROM semanas_comerciais WHERE status='ABERTA'")).rows[0];assert.ok(week);const participants=(await pool.query('SELECT * FROM participantes_semana WHERE semana_id=$1 ORDER BY email_snapshot',[week.id])).rows;return {week,participants};};
  const drain=async()=>{for(let i=0;i<10;i++)if(!await processOne(pool,config,transport,now))break;};
  const authorize=async(participant:Record<string,string>,week:Record<string,unknown>)=>transaction(pool,db=>issueAuthorization(db,participant.id!,participant.semana_id!,new Date(week.encerramento_em as string),now));
  try{
    await t.test('2.0.1: manual antecede disparo automático e adiamento não consome tentativas nem bloqueia a fila',async()=>{
      await reset();const {week,participants}=await open();const later=new Date(now.getTime()+3600000);
      await pool.query('UPDATE semanas_comerciais SET disparo_em=$2 WHERE id=$1',[week.id,later]);
      assert.equal(await processOne(pool,config,transport,now),'deferred');
      const postponed=(await pool.query("SELECT * FROM emails_fila WHERE proxima_tentativa_em>$1",[now])).rows[0];
      assert.equal(postponed.quantidade_tentativas,0);assert.equal(new Date(postponed.proxima_tentativa_em).getTime(),later.getTime());
      const manual=await req('POST',`/participantes/${participants[0].id}/email`,{confirmar:true,motivo:'Antecipação manual autorizada de teste',finalidade:'SOLICITACAO_PREENCHIMENTO',solicitacao_id:randomUUID()},admin);
      assert.equal(manual.statusCode,200,manual.body);await drain();assert.equal(sent.length,1);
      assert.equal((await pool.query('SELECT status FROM emails_fila WHERE id=$1',[manual.json().id])).rows[0].status,'ENVIADO');
      assert.equal(await processOne(pool,config,transport,now),false);
      assert.equal((await pool.query("SELECT sum(quantidade_tentativas)::int n FROM emails_fila WHERE origem='AUTOMATICA'")).rows[0].n,0);
      now=later;await cycle();await drain();assert.equal(sent.length,3);
      // A deliberate subsequent manual resend is still allowed and audited.
      const resend=await req('POST',`/participantes/${participants[0].id}/email`,{confirmar:true,motivo:'Reenvio intencional autorizado de teste',finalidade:'SOLICITACAO_PREENCHIMENTO',solicitacao_id:randomUUID()},admin);
      assert.equal(resend.statusCode,200,resend.body);await drain();assert.equal(sent.length,4);
    });
    await t.test('2.0.1: pendências manual e automática concorrentes geram uma única solicitação',async()=>{
      await reset();const {week,participants}=await open();const participant=participants[0];
      await pool.query('UPDATE participantes_semana SET envio_bloqueado=true WHERE id<>$1',[participant.id]);
      const user=(await pool.query("SELECT id FROM usuarios WHERE email='admin@example.com'")).rows[0].id;
      await transaction(pool,db=>enqueue(db,{semana:week.id,participante:participant.id,finalidade:'SOLICITACAO_PREENCHIMENTO',chave:`manual:${randomUUID()}`,quando:now,usuario:user,motivo:'Concorrência simulada'}));
      await Promise.all(Array.from({length:5},()=>processOne(pool,config,transport,now)));await drain();
      assert.equal(sent.length,1);assert.equal((await pool.query("SELECT count(*)::int n FROM emails_fila WHERE participante_id=$1 AND status='ENVIADO'",[participant.id])).rows[0].n,1);
      assert.equal((await pool.query("SELECT status FROM emails_fila WHERE participante_id=$1 AND origem='AUTOMATICA'",[participant.id])).rows[0].status,'CANCELADO');
      await cycle();await drain();assert.equal(sent.length,1);
    });
    await t.test('2.0.1: resultado indeterminado impede envio automático substituto',async()=>{
      await reset();const {week,participants}=await open();const p=participants[0];
      const user=(await pool.query("SELECT id FROM usuarios WHERE email='admin@example.com'")).rows[0].id;
      const id=await transaction(pool,db=>enqueue(db,{semana:week.id,participante:p.id,finalidade:'SOLICITACAO_PREENCHIMENTO',chave:`manual:${randomUUID()}`,quando:now,usuario:user,motivo:'Teste de reconciliação'}));
      await pool.query("UPDATE emails_fila SET status='ENVIO_INDETERMINADO' WHERE id=$1",[id]);await drain();assert.equal(sent.length,2);
      const auto=(await pool.query("SELECT status,quantidade_tentativas,proxima_tentativa_em FROM emails_fila WHERE participante_id=$1 AND origem='AUTOMATICA'",[p.id])).rows[0];assert.equal(auto.status,'PENDENTE');assert.equal(auto.quantidade_tentativas,0);assert.ok(new Date(auto.proxima_tentativa_em)>now);
    });
    await t.test('2.0.1: envio automático em andamento bloqueia novo manual e reprocessamento concorrentes',async()=>{
      await reset();const {week,participants}=await open();const p=participants[0];
      await pool.query("UPDATE emails_fila SET status='CANCELADO' WHERE participante_id<>$1",[p.id]);
      const user=(await pool.query("SELECT id FROM usuarios WHERE email='admin@example.com'")).rows[0].id;
      const old=await transaction(pool,db=>enqueue(db,{semana:week.id,participante:p.id,finalidade:'SOLICITACAO_PREENCHIMENTO',chave:`manual:${randomUUID()}`,quando:now,usuario:user,motivo:'Falha sintética anterior'}));
      await pool.query("UPDATE emails_fila SET status='FALHA_DEFINITIVA' WHERE id=$1",[old]);
      let release!:()=>void;let started!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});const ready=new Promise<void>(resolve=>{started=resolve;});
      const running=processOne(pool,config,{verify:async()=>{},send:async mail=>{started();await gate;return transport.send(mail);}},now);
      try{await ready;assert.equal(await processOne(pool,config,transport,now),false);
        assert.equal((await req('POST',`/participantes/${p.id}/email`,{confirmar:true,motivo:'Concorrência sintética',finalidade:'SOLICITACAO_PREENCHIMENTO',solicitacao_id:randomUUID()},admin)).statusCode,409);
        assert.equal((await req('POST',`/emails/${old}/reprocessar`,{confirmar:true,motivo:'Reprocessamento concorrente sintético'},admin)).statusCode,409);
      }finally{release();await running;}
      assert.equal(sent.length,1);
    });
    await t.test('2.0.1: métricas distinguem três adiamentos de zero envios',async()=>{
      await reset();const {week}=await open();await pool.query("UPDATE semanas_comerciais SET disparo_em=$2 WHERE id=$1",[week.id,new Date(now.getTime()+3600000)]);
      const events:{event:string;processed?:number;sent?:number;deferred?:number}[]=[];
      const runtime=createAutomation(pool,{config,transport,clock:()=>now,startScheduler:false,onEvent:event=>events.push(event)});
      await runtime.tick();await runtime.stop();assert.equal(sent.length,0);assert.equal(events[0]?.processed,0);assert.equal(events[0]?.sent,0);assert.equal(events[0]?.deferred,3);
    });
    await t.test('2.0.1: mesmo ciclo não revisita mensagens mesmo com avanço do relógio',async()=>{
      await reset();await pool.query("UPDATE automacao_config SET modo_formulario='INDIVIDUAL'");await open();const visited=new Set<string>();
      for(let index=0;index<3;index++){assert.equal(await processOne(pool,{...config,individualAllowed:false},transport,now,visited),'deferred');now=new Date(now.getTime()+120000);}
      assert.equal(await processOne(pool,{...config,individualAllowed:false},transport,now,visited),false);assert.equal(visited.size,3);assert.equal(sent.length,0);
      assert.equal((await pool.query('SELECT sum(quantidade_tentativas)::int n FROM emails_fila')).rows[0].n,0);
    });
    await t.test('2.0.1: rascunho individual isolado por participante/semana e troca de cookie rejeitada',async()=>{
      await reset();await pool.query("UPDATE automacao_config SET modo_formulario='INDIVIDUAL'");const {week,participants}=await open();
      const cookieFor=async(index:number)=>{const auth=await authorize(participants[index],week);return String((await req('POST','/public/radar/autorizar',{token:auth.token})).headers['set-cookie']).split(';')[0]!;};
      const first=await cookieFor(0),second=await cookieFor(1);
      const path=`/public/radar/rascunho?participante_id=${participants[0].id}&semana_id=${week.id}`;
      const draft=groupsSchema.parse({...empty(),OPORTUNIDADES:[{nome_conta:'Rascunho exclusivo sintético'}]});
      assert.equal((await req('POST',path,{contas:draft,revisao:0},first)).statusCode,200);
      assert.deepEqual((await req('GET',path,undefined,first)).json().contas,draft);
      assert.equal((await req('GET',path,undefined,second)).statusCode,403);
      assert.equal((await req('POST',path,{contas:draft,revisao:1},second)).statusCode,403);
      assert.equal((await req('GET',`/public/radar/rascunho?semana_id=${randomUUID()}`,undefined,first)).statusCode,403);
      assert.equal((await req('GET','/public/radar/rascunho',undefined,second)).json().contas,null);
      assert.equal((await req('POST','/public/radar/resposta-autorizada',{contas:draft,confirmar:true,participante_id:participants[0].id,semana_id:week.id},second)).statusCode,403);
      assert.deepEqual((await req('GET',path,undefined,first)).json().contas,draft);
    });
    await t.test('cria atual/próxima, abre snapshot e é idempotente em dois ciclos concorrentes',async()=>{
      await reset();await Promise.all([cycle(),cycle()]);assert.equal((await pool.query('SELECT count(*)::int n FROM semanas_comerciais')).rows[0].n,2);assert.equal((await pool.query('SELECT count(*)::int n FROM participantes_semana')).rows[0].n,3);assert.equal((await pool.query('SELECT count(*)::int n FROM emails_fila')).rows[0].n,3);
      const before=(await pool.query('SELECT abertura_em FROM semanas_comerciais ORDER BY abertura_em')).rows;await pool.query("UPDATE configuracoes SET horario_envio='08:00'");await cycle();assert.deepEqual((await pool.query('SELECT abertura_em FROM semanas_comerciais ORDER BY abertura_em')).rows,before);
    });
    await t.test('DISABLED e flags operacionais impedem criação e envio',async()=>{
      await reset();await transaction(pool,db=>automationCycle(db,{...config,mode:'disabled'},now));assert.equal((await pool.query('SELECT count(*)::int n FROM semanas_comerciais')).rows[0].n,0);await open();assert.equal(await processOne(pool,{...config,mode:'disabled'},transport,now),false);await pool.query('UPDATE automacao_config SET habilitada=false');assert.equal(await processOne(pool,config,transport,now),false);assert.equal(sent.length,0);
    });
    await t.test('dois workers enviam cada tarefa uma vez e TEST remove todos os destinatários corporativos',async()=>{
      await reset();await open();await Promise.all([processOne(pool,config,transport,now),processOne(pool,config,transport,now)]);await drain();assert.equal(sent.length,3);assert.equal(new Set(sent.map(mail=>mail.messageId)).size,3);for(const mail of sent){assert.deepEqual(mail.to,['authorized@example.com']);assert.deepEqual(mail.cc,[]);assert.match(mail.subject,/TESTE/);assert.ok(!mail.text.includes('alfa@example.com'));}await cycle();await drain();assert.equal(sent.length,3);
    });
    await t.test('token por e-mail: hash somente na autorização e segredo criptografado apagado após sucesso',async()=>{
      await reset();await pool.query("UPDATE automacao_config SET modo_formulario='INDIVIDUAL'");await open();await processOne(pool,config,transport,now);const token=sent[0]!.text.match(/#token=([A-Za-z0-9_-]{43})/)![1]!;const auth=(await pool.query('SELECT * FROM autorizacoes_formulario')).rows[0];assert.notEqual(auth.token_hash,token);assert.equal(auth.token_hash.length,64);assert.equal((await pool.query("SELECT segredo_temporario FROM emails_fila WHERE status='ENVIADO'")).rows[0].segredo_temporario,null);await transaction(pool,db=>authorizedParticipant(db,token,now));
    });
    await t.test('links: cookie restrito, GET não consome, escopo anterior próprio e envio concorrente único',async()=>{
      await reset();await pool.query("UPDATE automacao_config SET modo_formulario='INDIVIDUAL'");const {week,participants}=await open();const participant=participants[0];
      const past=(await pool.query("INSERT INTO semanas_comerciais(ano_iso,semana_iso,data_inicio,data_fim,abertura_em,encerramento_em,timezone,status) VALUES(2026,45,'2026-11-02','2026-11-06','2026-11-06T12:00:00Z','2026-11-07T02:59:00Z','America/Sao_Paulo','ENCERRADA') RETURNING id")).rows[0];
      await transaction(pool,async db=>{await snapshot(db,past.id);const p=(await db.query('SELECT id FROM participantes_semana WHERE semana_id=$1 AND executivo_id=$2',[past.id,participant.executivo_id])).rows[0];const r=(await db.query('INSERT INTO respostas_semanais(semana_id,executivo_id,participante_id) VALUES($1,$2,$3) RETURNING id',[past.id,participant.executivo_id,p.id])).rows[0];await writeAccounts(db,r.id,participant.executivo_id,past.id,groupsSchema.parse({...empty(),OPORTUNIDADES:[{nome_conta:'Histórico próprio',observacao:'Revisar'}]}),true);});
      const auth=await authorize(participant,week);const exchanged=await req('POST','/public/radar/autorizar',{token:auth.token});assert.equal(exchanged.statusCode,200,exchanged.body);const header=String(exchanged.headers['set-cookie']);assert.match(header,/HttpOnly/i);assert.match(header,/Path=\/api\/public\/radar/);assert.match(header,/SameSite=Lax/i);const cookie=header.split(';')[0]!;
      const loaded=await req('GET','/public/radar/autorizacao',undefined,cookie);assert.equal(loaded.statusCode,200,loaded.body);assert.equal(loaded.json().nome,participant.nome_snapshot);assert.deepEqual(loaded.json().contas,empty());assert.equal(loaded.json().origem,null);assert.equal((await pool.query('SELECT utilizado_em FROM autorizacoes_formulario WHERE id=$1',[auth.id])).rows[0].utilizado_em,null);
      assert.equal((await req('POST','/public/radar/resposta-autorizada',{contas:empty(),confirmar:true,executivo_id:participants[1].executivo_id},cookie)).statusCode,400);
      const payload={contas:loaded.json().contas,confirmar:true,confirmar_sem_contas:true};const results=await Promise.all([req('POST','/public/radar/resposta-autorizada',payload,cookie),req('POST','/public/radar/resposta-autorizada',payload,cookie)]);assert.deepEqual(results.map(r=>r.statusCode).sort(),[201,403]);assert.equal((await pool.query("SELECT count(*)::int n FROM emails_fila WHERE finalidade='CONFIRMACAO_RESPOSTA'")).rows[0].n,1);assert.equal((await req('GET','/public/radar/autorizacao',undefined,cookie)).statusCode,403);
      assert.equal((await req('POST','/public/radar/respostas',{semana_id:week.id,executivo_id:participants[1].executivo_id,contas:empty(),confirmar_sem_contas:true})).statusCode,403);
    });
    await t.test('tokens inválidos, revogados, expirados, inativos e coletas suspensas são recusados',async()=>{
      await reset();const {week,participants}=await open();const p=participants[0];const first=await authorize(p,week);const second=await authorize(p,week);await assert.rejects(transaction(pool,db=>authorizedParticipant(db,first.token,now)));await assert.rejects(transaction(pool,db=>authorizedParticipant(db,'x'.repeat(43),now)));await assert.rejects(transaction(pool,db=>authorizedParticipant(db,second.token,new Date(week.encerramento_em))));await pool.query('UPDATE executivos SET ativo=false WHERE id=$1',[p.executivo_id]);await assert.rejects(transaction(pool,db=>authorizedParticipant(db,second.token,now)));await pool.query('UPDATE executivos SET ativo=true WHERE id=$1',[p.executivo_id]);await pool.query('UPDATE semanas_comerciais SET suspensa=true WHERE id=$1',[week.id]);await assert.rejects(transaction(pool,db=>authorizedParticipant(db,second.token,now)));
    });
    await t.test('outbox atômica e confirmação preserva versão original após edição administrativa',async()=>{
      await reset();const {week,participants}=await open();const p=participants[0];const accounts=groupsSchema.parse({...empty(),OPORTUNIDADES:[{nome_conta:'Versão original',observacao:'Sem perda'}]});
      await assert.rejects(transaction(pool,async db=>{await submit(db,{semana_id:week.id,executivo_id:p.executivo_id,contas:accounts},null,false,{now});throw new Error('rollback test');}));assert.equal((await pool.query('SELECT count(*)::int n FROM respostas_semanais')).rows[0].n,0);assert.equal((await pool.query("SELECT count(*)::int n FROM emails_fila WHERE finalidade='CONFIRMACAO_RESPOSTA'")).rows[0].n,0);
      await transaction(pool,db=>submit(db,{semana_id:week.id,executivo_id:p.executivo_id,contas:accounts},null,false,{now}));const response=(await pool.query('SELECT id FROM respostas_semanais')).rows[0];await transaction(pool,async db=>{await db.query('UPDATE contas_radar SET removida_em=clock_timestamp() WHERE resposta_id=$1',[response.id]);await writeAccounts(db,response.id,p.executivo_id,week.id,groupsSchema.parse({...empty(),OPORTUNIDADES:[{nome_conta:'Versão corrigida'}]}),true);});
      await drain();const mail=sent.find(mail=>mail.subject.includes('Confirmação'))!;assert.ok(mail);assert.match(mail.text,/Versão original/);assert.ok(!mail.text.includes('Versão corrigida'));assert.ok(!mail.text.includes('token='));assert.equal((await pool.query("SELECT count(*)::int n FROM emails_fila WHERE finalidade='CONFIRMACAO_RESPOSTA'")).rows[0].n,1);
    });
    await t.test('lembretes somente pendentes e cancelamento se resposta chegar antes do processamento',async()=>{
      await reset();const {week,participants}=await open();await drain();await transaction(pool,db=>submit(db,{semana_id:week.id,executivo_id:participants[0].executivo_id,contas:empty(),confirmar_sem_contas:true},null,false,{now}));now=new Date('2026-11-27T21:01:00Z');await cycle();assert.equal((await pool.query("SELECT count(*)::int n FROM emails_fila WHERE finalidade='LEMBRETE_PREENCHIMENTO'")).rows[0].n,2);await transaction(pool,db=>submit(db,{semana_id:week.id,executivo_id:participants[1].executivo_id,contas:empty(),confirmar_sem_contas:true},null,false,{now}));await drain();assert.equal(sent.filter(mail=>mail.subject.includes('Lembrete')).length,1);
    });
    await t.test('recuperação após lembrete substitui solicitações; após prazo cancela e preserva confirmações',async()=>{
      await reset();const {week,participants}=await open();await transaction(pool,db=>submit(db,{semana_id:week.id,executivo_id:participants[0].executivo_id,contas:empty(),confirmar_sem_contas:true},null,false,{now}));now=new Date('2026-11-27T21:05:00Z');await cycle();assert.equal((await pool.query("SELECT count(*)::int n FROM emails_fila WHERE finalidade='SOLICITACAO_PREENCHIMENTO' AND status='PENDENTE'")).rows[0].n,0);now=new Date('2026-11-28T17:00:00Z');await cycle();await drain();assert.equal(sent.length,1);assert.match(sent[0]!.subject,/Confirmação/);assert.match(sent[0]!.text,/sem registros comerciais/);assert.equal((await pool.query('SELECT status FROM semanas_comerciais WHERE id=$1',[week.id])).rows[0].status,'ENCERRADA');
    });
    await t.test('tentativas progressivas 5/15/30/60 minutos, máximo cinco e sem corrida',async()=>{
      await reset();await open();await pool.query("UPDATE emails_fila SET status='CANCELADO' WHERE id<>(SELECT id FROM emails_fila ORDER BY id LIMIT 1)");failure={responseCode:450};
      for(const delay of [5,15,30,60]){await processOne(pool,config,transport,now);const q=(await pool.query("SELECT * FROM emails_fila WHERE status='FALHA_TEMPORARIA'")).rows[0];assert.ok(q);assert.equal(new Date(q.proxima_tentativa_em).getTime()-now.getTime(),delay*60000);assert.equal(await processOne(pool,config,transport,now),false);now=new Date(q.proxima_tentativa_em);}
      await processOne(pool,config,transport,now);const q=(await pool.query("SELECT * FROM emails_fila WHERE status='FALHA_DEFINITIVA'")).rows[0];assert.equal(q.quantidade_tentativas,5);assert.equal(await processOne(pool,config,transport,now),false);
    });
    await t.test('falha de autenticação suspende fila e erro desconhecido não é repetido',async()=>{
      await reset();await open();failure={code:'EAUTH',message:'secret must not leak'};await processOne(pool,config,transport,now);assert.equal((await pool.query('SELECT bloqueio_smtp FROM automacao_config')).rows[0].bloqueio_smtp,true);assert.equal(await processOne(pool,config,transport,now),false);assert.ok(!(await req('GET','/emails',undefined,admin)).body.includes('secret must not leak'));
      await pool.query('UPDATE automacao_config SET bloqueio_smtp=false');failure={code:'ECONNRESET',command:'DATA'};await processOne(pool,config,transport,now);assert.equal((await pool.query("SELECT count(*)::int n FROM emails_fila WHERE status='ENVIO_INDETERMINADO'")).rows[0].n,1);
    });
    await t.test('leases abandonadas: não iniciado volta à fila, iniciado exige reconciliação',async()=>{
      await reset();await open();const jobs=(await pool.query('SELECT id FROM emails_fila ORDER BY id')).rows;await pool.query("UPDATE emails_fila SET status='PROCESSANDO',bloqueado_em=$1,bloqueado_por=$2 WHERE id=ANY($3::uuid[])",[new Date(now.getTime()-6*60000),randomUUID(),[jobs[0].id,jobs[1].id]]);await pool.query('UPDATE emails_fila SET envio_iniciado_em=$2 WHERE id=$1',[jobs[0].id,now]);await transaction(pool,db=>recoverQueue(db,now));assert.equal((await pool.query('SELECT status FROM emails_fila WHERE id=$1',[jobs[0].id])).rows[0].status,'ENVIO_INDETERMINADO');assert.equal((await pool.query('SELECT status FROM emails_fila WHERE id=$1',[jobs[1].id])).rows[0].status,'PENDENTE');
    });
    await t.test('elegibilidade revalidada para inativo, dispensado, bloqueado e cancelamento da coleta',async()=>{
      await reset();const {week,participants}=await open();await pool.query('UPDATE executivos SET ativo=false WHERE id=$1',[participants[0].executivo_id]);await pool.query('UPDATE participantes_semana SET dispensado=true WHERE id=$1',[participants[1].id]);await pool.query('UPDATE participantes_semana SET envio_bloqueado=true WHERE id=$1',[participants[2].id]);await drain();assert.equal(sent.length,0);assert.equal((await pool.query("SELECT count(*)::int n FROM emails_fila WHERE status='CANCELADO'")).rows[0].n,3);await pool.query("UPDATE semanas_comerciais SET status='CANCELADA' WHERE id=$1",[week.id]);await cycle();assert.equal((await pool.query('SELECT status FROM semanas_comerciais WHERE id=$1',[week.id])).rows[0].status,'CANCELADA');
    });
    await t.test('ADMIN exclusivo, respostas não expõem segredos e verificação SMTP não envia',async()=>{
      await reset();for(const path of ['/automacao','/smtp/configuracao','/emails','/automacao/execucoes']){assert.equal((await req('GET',path)).statusCode,401);assert.equal((await req('GET',path,undefined,manager)).statusCode,403);assert.equal((await req('GET',path,undefined,executive)).statusCode,403);const result=await req('GET',path,undefined,admin);assert.equal(result.statusCode,200,result.body);assert.ok(!/password|segredo_temporario|token_hash|SMTP_PASS/.test(result.body));}
      const verify=await req('POST','/smtp/verificar',{confirmar:true,motivo:'Verificação simulada'},admin);assert.equal(verify.statusCode,200,verify.body);assert.equal(verifies,1);assert.equal(sent.length,0);
      const r=await req('POST','/smtp/testar',{confirmar:true,motivo:'Teste fictício autorizado'},admin);assert.equal(r.statusCode,200,r.body);await drain();assert.equal(sent.length,1);assert.deepEqual(sent[0]!.to,['authorized@example.com']);assert.deepEqual(sent[0]!.cc,[]);assert.match(sent[0]!.text,/fictício/);
    });
    await t.test('reenvio manual auditado, confirmação explícita, destinatários fixos e idempotência',async()=>{
      await reset();const {participants}=await open();await drain();const p=participants[0];const payload={confirmar:true,motivo:'Solicitado pelo executivo',finalidade:'SOLICITACAO_PREENCHIMENTO',solicitacao_id:randomUUID()};assert.equal((await req('POST',`/participantes/${p.id}/email`,{...payload,destinatario:'attacker@example.com'},admin)).statusCode,400);const r=await req('POST',`/participantes/${p.id}/email`,payload,admin);assert.equal(r.statusCode,200,r.body);assert.equal((await req('POST',`/participantes/${p.id}/email`,payload,admin)).statusCode,409);const row=(await pool.query('SELECT destinatario,usuario_id,origem FROM emails_fila WHERE id=$1',[r.json().id])).rows[0];assert.equal(row.destinatario,p.email_snapshot);assert.equal(row.origem,'MANUAL');assert.ok(row.usuario_id);
      const cancelled=await req('POST',`/emails/${r.json().id}/cancelar`,{confirmar:true,motivo:'Cancelamento de teste'},admin);assert.equal(cancelled.statusCode,200,cancelled.body);
    });
    await t.test('exceções reprogramam somente pendentes, preservam ISO e revogam links ao suspender',async()=>{
      await reset();const {week,participants}=await open();const auth=await authorize(participants[0],week);const payload={confirmar:true,motivo:'Exceção de feriado',abertura_local:'2026-11-27T09:00',disparo_local:'2026-11-27T09:10',lembrete_local:'2026-11-27T17:00',encerramento_local:'2026-11-27T22:00',suspensa:false,lembrete_habilitado:true};const changed=await req('PATCH',`/semanas/${week.id}/automacao`,payload,admin);assert.equal(changed.statusCode,200,changed.body);assert.equal(changed.json().semana_iso,week.semana_iso);assert.equal(changed.json().disparo_em,'2026-11-27T12:10:00.000Z');const suspended=await req('PATCH',`/semanas/${week.id}/automacao`,{...payload,suspensa:true},admin);assert.equal(suspended.statusCode,200,suspended.body);assert.ok((await pool.query('SELECT revogado_em FROM autorizacoes_formulario WHERE id=$1',[auth.id])).rows[0].revogado_em);await drain();assert.equal(sent.length,0);
    });
    await t.test('reprocessamento indeterminado exige reconciliação e cria somente uma nova tarefa',async()=>{
      await reset();await open();failure={code:'ECONNRESET',command:'DATA'};await processOne(pool,config,transport,now);const job=(await pool.query("SELECT * FROM emails_fila WHERE status='ENVIO_INDETERMINADO'")).rows[0];const body={confirmar:true,motivo:'Resultado consultado no provedor'};assert.equal((await req('POST',`/emails/${job.id}/reprocessar`,body,admin)).statusCode,409);const r=await req('POST',`/emails/${job.id}/reprocessar`,{...body,reconciliado:true},admin);assert.equal(r.statusCode,200,r.body);assert.equal((await req('POST',`/emails/${job.id}/reprocessar`,{...body,reconciliado:true},admin)).statusCode,409);
    });
    await t.test('histórico paginado e filtros combinados não expõem material temporário',async()=>{
      await reset();const {week,participants}=await open();
      await pool.query("INSERT INTO emails_fila(semana_id,participante_id,tipo,finalidade,origem,destinatario,assunto,agendado_em,proxima_tentativa_em,chave_idempotencia) SELECT $1,$2,'REENVIO_MANUAL','SOLICITACAO_PREENCHIMENTO','MANUAL','alfa@example.com','Teste fictício',now(),now(),'pagination:'||n FROM generate_series(1,28) n",[week.id,participants[0].id]);
      const filter=`semana_id=${week.id}&ano=2026&executivo_id=${participants[0].executivo_id}&origem=MANUAL&tipo=REENVIO_MANUAL&status=PENDENTE&inicio=2020-01-01&fim=2040-01-01`;
      const first=await req('GET',`/emails?${filter}`,undefined,admin);assert.equal(first.statusCode,200,first.body);assert.equal(first.json().total,28);assert.equal(first.json().itens.length,25);assert.equal(first.json().indicadores[0].total,28);
      const second=await req('GET',`/emails?${filter}&pagina=2`,undefined,admin);assert.equal(second.json().itens.length,3);assert.ok(!first.body.includes('segredo_temporario'));assert.ok(!first.body.includes('contas_ids'));assert.equal((await req('GET','/emails?inicio=invalid',undefined,admin)).statusCode,400);
    });
    await t.test('reabertura mantém idempotência e não reativa autorizações revogadas',async()=>{
      await reset();const {week,participants}=await open();const auth=await authorize(participants[0],week);await drain();await pool.query("UPDATE semanas_comerciais SET status='ENCERRADA' WHERE id=$1",[week.id]);await transaction(pool,db=>recoverQueue(db,now));assert.ok((await pool.query('SELECT revogado_em FROM autorizacoes_formulario WHERE id=$1',[auth.id])).rows[0].revogado_em);await pool.query("UPDATE semanas_comerciais SET status='ABERTA' WHERE id=$1",[week.id]);await cycle();await drain();assert.equal(sent.length,3);await assert.rejects(transaction(pool,db=>authorizedParticipant(db,auth.token,now)));const renewed=await authorize(participants[0],week);await transaction(pool,db=>authorizedParticipant(db,renewed.token,now));
    });
    await t.test('HTTP real: health, cookie de login, sessão, modo e administração',async()=>{
      await app.listen({host:'127.0.0.1',port:0});const address=app.server.address();assert.ok(address&&typeof address==='object');const root=`http://127.0.0.1:${address.port}/api`;
      assert.equal((await fetch(`${root}/health`)).status,200);assert.equal((await fetch(`${root}/health/database`)).status,200);
      const response=await fetch(`${root}/auth/login`,{method:'POST',headers:{origin:'http://localhost:5174','x-radar-csrf':'1','content-type':'application/json'},body:JSON.stringify({email:'admin@example.com',senha:password})});assert.equal(response.status,200);const cookie=response.headers.get('set-cookie')!.split(';')[0]!;assert.equal((await fetch(`${root}/auth/me`,{headers:{cookie}})).status,200);assert.equal((await fetch(`${root}/automacao`,{headers:{cookie}})).status,200);assert.equal((await fetch(`${root}/public/radar/modo`)).status,200);
    });
  }finally{await app.close();const cleanup=new pg.Pool({connectionString:url});await cleanup.query(`DROP SCHEMA "${schema}" CASCADE`);await cleanup.end();}
});
