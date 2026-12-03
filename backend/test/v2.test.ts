import assert from 'node:assert/strict';
import {test} from 'node:test';
import {scenario,testPassword} from './support/scenario.js';
import {buildApp} from '../src/app.js';
import {defaultSchedule} from '../src/radar/time.js';
import {groupsSchema} from '../src/radar/validation.js';
import {spreadsheetText} from '../src/analytics/export.js';
import {renderMail} from '../src/email/templates.js';
import {sumReviewValues,potentialTotal,growth,currency} from '../../frontend/src/radar/model.js';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
const empty=()=>({OPORTUNIDADES:[],PROJETOS_ESPECIAIS:[],CONTAS_TRAVADAS:[],POTENCIAL_INVESTIMENTO:[],NOVAS_CONTAS_RADAR:[]});
test('2.0.1: resumo financeiro diferencia ausência, zero, valores parciais e centavos exatos',()=>{
  assert.equal(sumReviewValues([]),null);assert.equal(sumReviewValues([null,undefined]),null);
  assert.equal(sumReviewValues(['0.00',null]),'0.00');assert.equal(sumReviewValues(['0.10','0.20']),'0.30');
  assert.equal(sumReviewValues(['99999999999999.99','0.01']),'100000000000000.00');
  const base={nome_conta:'Teste',observacao:null,valor_atual_mensal:null,valor_potencial_mensal:null,valor_campanha:null,conta_origem_id:null};
  assert.equal(potentialTotal({...base,valor_atual:'0.00',possivel_aumento:null}),null);
  assert.equal(potentialTotal({...base,valor_atual:'0.00',possivel_aumento:'0.00'}),'0.00');
  assert.equal(growth({...base,valor_atual:'0.00',possivel_aumento:'10.00'}),null);
  assert.equal(growth({...base,valor_atual:'100.00',possivel_aumento:'50.00'}),50);
  assert.equal(currency(null),'Não informado');assert.equal(currency('0.00'),'R$ 0,00');
});
test('v2: reiniciar aplicação compatível preserva schema, financeiro e projetos',async()=>{
  const fixture=await scenario(process.env.TEST_DATABASE_URL!);await fixture.reset();
  const response=(await fixture.pool.query('SELECT id FROM respostas_semanais LIMIT 1')).rows[0].id;
  const project=(await fixture.pool.query("INSERT INTO contas_radar(resposta_id,categoria,nome_conta,ordem) VALUES($1,'PROJETOS_ESPECIAIS','Projeto de teste de compatibilidade',100) RETURNING id",[response])).rows[0].id;
  await fixture.pool.query("INSERT INTO projetos_anunciantes(conta_id,nome,ordem) VALUES($1,'Anunciante sintético',0)",[project]);
  await fixture.pool.query("INSERT INTO contas_radar(resposta_id,categoria,nome_conta,ordem,modelo_financeiro,valor_atual,possivel_aumento) VALUES($1,'POTENCIAL_INVESTIMENTO','Estimativa sintética',101,2,50,20)",[response]);
  const snapshot=async()=>{
    const tables=['executivos','semanas_comerciais','participantes_semana','respostas_semanais','contas_radar','projetos_anunciantes','rascunhos_radar','emails_fila','auditoria_radar'];
    const result=[];for(const table of tables)result.push((await fixture.pool.query(`SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text) AS data FROM ${table} t`)).rows[0].data);
    result.push((await fixture.pool.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows);return result;
  };
  try{
    const before=await snapshot();
    for(let restart=0;restart<2;restart++){
      const pool=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL,options:`-c search_path=${fixture.schema}`});
      const app=buildApp(pool,{startScheduler:false});
      try{assert.equal((await app.inject({url:'/api/health/ready'})).statusCode,200);}finally{await app.close();}
      assert.deepEqual(await snapshot(),before);
    }
  }finally{await fixture.dispose();}
});
test('v2: migration transacional preserva semana, valores e identidade históricos',async()=>{
  const connection=process.env.TEST_DATABASE_URL!;assert.match(new URL(connection).pathname,/_test$/);
  const db=new pg.Client({connectionString:connection});await db.connect();
  const schema=`migration_${randomUUID().replaceAll('-','')}`;
  try{
    await db.query('BEGIN');await db.query(`CREATE SCHEMA "${schema}"`);await db.query(`SET LOCAL search_path TO "${schema}"`);
    const directory=new URL('../../database/migrations/',import.meta.url);
    const files=(await readdir(directory)).filter(name=>name.endsWith('.sql')).sort();
    for(const name of files.filter(name=>name<'0005'))await db.query(await readFile(new URL(name,directory),'utf8'));
    const week=(await db.query("INSERT INTO semanas_comerciais(ano_iso,semana_iso,data_inicio,data_fim,abertura_em,encerramento_em,timezone,status) VALUES(2026,48,'2026-11-23','2026-11-27','2026-11-27T12:00:00Z','2026-11-28T02:59:00Z','America/Sao_Paulo','ENCERRADA') RETURNING *")).rows[0];
    const executive=(await db.query("INSERT INTO executivos(nome,email) VALUES('Pessoa fictícia','migration@example.com') RETURNING id")).rows[0].id;
    const participant=(await db.query("INSERT INTO participantes_semana(semana_id,executivo_id,nome_snapshot,email_snapshot) VALUES($1,$2,'Pessoa fictícia','migration@example.com') RETURNING id",[week.id,executive])).rows[0].id;
    const response=(await db.query('INSERT INTO respostas_semanais(semana_id,executivo_id,participante_id) VALUES($1,$2,$3) RETURNING id',[week.id,executive,participant])).rows[0].id;
    const old=(await db.query("INSERT INTO contas_radar(resposta_id,categoria,nome_conta,ordem,valor_atual_mensal,valor_potencial_mensal,valor_campanha) VALUES($1,'POTENCIAL_INVESTIMENTO','Conta histórica fictícia',0,10.15,20.25,100) RETURNING *",[response])).rows[0];
    await db.query(await readFile(new URL('0005_radar_v2.sql',directory),'utf8'));
    const migrated=(await db.query('SELECT * FROM contas_radar WHERE id=$1',[old.id])).rows[0];
    for(const [key,value] of Object.entries(old))assert.deepEqual(migrated[key],value,key);
    assert.equal(migrated.modelo_financeiro,1);assert.equal(migrated.valor_atual,null);assert.equal(migrated.possivel_aumento,null);
    const after=(await db.query('SELECT * FROM semanas_comerciais WHERE id=$1',[week.id])).rows[0];
    for(const [key,value] of Object.entries(week))assert.deepEqual(after[key],value,key);assert.equal(after.versao_formulario,1);
    await db.query('ROLLBACK');
    assert.equal((await db.query('SELECT count(*)::int n FROM pg_namespace WHERE nspname=$1',[schema])).rows[0].n,0);
  }finally{await db.query('ROLLBACK');await db.end();}
});
test('v2: sábado, precisão financeira e validação dos anunciantes',()=>{
  const schedule=defaultSchedule('2026-12-01',{dia_envio:5,horario_envio:'09:00',horario_encerramento:'23:59',timezone:'America/Sao_Paulo'});
  assert.equal(schedule.data_inicio,'2026-11-30');assert.equal(schedule.data_fim,'2026-12-04');assert.equal(schedule.abertura_em,'2026-12-04T12:00:00Z');assert.equal(schedule.encerramento_em,'2026-12-05T17:00:00Z');
  assert.throws(()=>groupsSchema.parse({...empty(),PROJETOS_ESPECIAIS:[{nome_conta:'Projeto',anunciantes:['Itaú',' ITAU ']}]}));
  assert.throws(()=>groupsSchema.parse({...empty(),PROJETOS_ESPECIAIS:[{nome_conta:'Projeto',anunciantes:[' ']}]}));
  assert.throws(()=>groupsSchema.parse({...empty(),POTENCIAL_INVESTIMENTO:[{nome_conta:'Conta',modelo_financeiro:2,valor_atual_mensal:'1.00'}]}));
  const groups=groupsSchema.parse({...empty(),POTENCIAL_INVESTIMENTO:[{nome_conta:'Conta',modelo_financeiro:2,valor_atual:'0',possivel_aumento:null}]});assert.equal(groups.POTENCIAL_INVESTIMENTO[0]!.valor_atual,'0.00');assert.equal(groups.POTENCIAL_INVESTIMENTO[0]!.possivel_aumento,null);
  assert.equal(spreadsheetText(' =HYPERLINK("ficticio")'),'\' =HYPERLINK("ficticio")');
});
test('v2: PostgreSQL isolado, rascunhos privados, envio, BI e exportação',async()=>{
  const fixture=await scenario(process.env.TEST_DATABASE_URL!);const ids=await fixture.reset();const app=buildApp(fixture.pool);
  const headers={origin:'http://localhost:5174','x-radar-csrf':'1'};
  const login=async(email:string)=>{const result=await app.inject({method:'POST',url:'/api/auth/login',headers,payload:{email,senha:testPassword}});assert.equal(result.statusCode,200);return result.cookies.map(c=>`${c.name}=${c.value}`).join('; ');};
  try{
    const cookie=await login('exec@example.com');const auth={...headers,cookie};
    const path=`/api/radar/rascunho/${ids.current}`;
    assert.equal((await app.inject({url:path})).statusCode,401);
    assert.equal((await app.inject({url:`${path}?executivo_id=${ids.executives[1]}`,headers:auth})).statusCode,403);
    assert.equal((await app.inject({url:`/api/radar/rascunho/${ids.previous}?executivo_id=${ids.executives[0]}`,headers:auth})).statusCode,403);
    const initial=await app.inject({url:path,headers:auth});assert.equal(initial.statusCode,200);assert.equal(initial.json().revisao,0);
    const groups=groupsSchema.parse({...empty(),PROJETOS_ESPECIAIS:[{nome_conta:'Projeto fictício',anunciantes:['Anunciante A','Anunciante B']}],POTENCIAL_INVESTIMENTO:[{nome_conta:'Conta fictícia',modelo_financeiro:2,valor_atual:'50000',possivel_aumento:'20000'}]});
    const saved=await app.inject({method:'POST',url:path,headers:auth,payload:{revisao:0,contas:groups}});assert.equal(saved.statusCode,200);assert.equal(saved.json().revisao,1);
    assert.equal((await app.inject({method:'POST',url:path,headers:auth,payload:{revisao:0,contas:groups}})).statusCode,409);
    assert.deepEqual((await app.inject({url:path,headers:auth})).json().contas,groups);
    assert.equal((await fixture.pool.query('SELECT count(*)::int AS n FROM respostas_semanais WHERE semana_id=$1 AND executivo_id=$2',[ids.current,ids.executives[0]])).rows[0].n,0);
    const submitted=await app.inject({method:'POST',url:'/api/radar/respostas',headers:auth,payload:{semana_id:ids.current,executivo_id:ids.executives[0],contas:groups}});assert.equal(submitted.statusCode,201,submitted.body);
    assert.equal((await app.inject({url:path,headers:auth})).statusCode,403);
    assert.equal((await app.inject({method:'POST',url:'/api/radar/respostas',headers:auth,payload:{semana_id:ids.current,executivo_id:ids.executives[0],contas:groups}})).statusCode,409);
    const dashboard=await app.inject({url:`/api/dashboard/comercial?semana_id=${ids.current}`,headers:auth});assert.equal(dashboard.statusCode,200,dashboard.body);const totals=dashboard.json().totais;assert.equal(totals.projetos,1);assert.equal(totals.vinculos_anunciantes,2);assert.equal(totals.anunciantes_distintos,2);assert.equal(totals.total_v2,'70000.00');assert.equal(Number(totals.crescimento_v2),40);
    const history=await app.inject({url:'/api/historico?busca=Anunciante%20B&tamanho=10',headers:auth});assert.equal(history.statusCode,200,history.body);assert.equal(history.json().total,1);
    const file=await app.inject({url:'/api/historico/exportar?busca=Anunciante%20B',headers:auth});assert.equal(file.statusCode,200);assert.equal(file.rawPayload.subarray(0,2).toString(),'PK');
    assert.equal((await app.inject({url:`/api/historico?executivo_id=${ids.executives[1]}`,headers:auth})).statusCode,403);
    const sent=(await fixture.pool.query("SELECT assunto,status FROM emails_fila WHERE finalidade='CONFIRMACAO_RESPOSTA'")).rows;assert.equal(sent.length,1);assert.equal(sent[0].status,'PENDENTE');assert.ok(sent[0].assunto.includes('Executivo Fictício 01'));
    const mail=renderMail('CONFIRMACAO_RESPOSTA',{versao:2,nome:'Pessoa Fictícia Completa',semana:49,ano:2026,inicio:'2026-11-30',fim:'2026-12-04',encerramento:'2026-12-05T17:00:00Z',timezone:'America/Sao_Paulo',enviado:new Date().toISOString(),contas:[{categoria:'PROJETOS_ESPECIAIS',...groups.PROJETOS_ESPECIAIS[0]!},{categoria:'POTENCIAL_INVESTIMENTO',...groups.POTENCIAL_INVESTIMENTO[0]!}]});assert.ok(mail.text.includes('Anunciante A'));assert.ok(mail.text.includes('70.000,00'));assert.ok(mail.subject.endsWith('Pessoa Fictícia Completa'));
  }finally{await app.close();await fixture.dispose();}
});
