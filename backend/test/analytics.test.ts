import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from 'dotenv';
import { isoWeek } from '../src/radar/time.js';
import { variation } from '../../frontend/src/analytics/model.js';
import { compareAccounts } from '../src/analytics/comparison.js';
import type { AccountRow } from '../src/analytics/sql.js';
if(process.env.RADAR_SKIP_ENV_FILE!=='1') config({path:fileURLToPath(new URL('../../.env',import.meta.url)),quiet:true});
process.env.LOG_LEVEL='silent';process.env.CORS_ORIGINS='http://localhost:5174';
const {buildApp}=await import('../src/app.js');
const {hashPassword,hashToken,newToken}=await import('../src/security.js');

test('variação: base zero, ausência, crescimento e redução neutros',()=>{
  assert.match(variation(3,0),/\+3.*sem base percentual/);
  assert.equal(variation(3,null),'Comparativo indisponível');
  assert.match(variation(3,2),/\+1.*\+50%/);
  assert.match(variation(1,2),/-1.*-50%/);
});

test('comparação prioriza origem e categoria antes de associações mais fracas',()=>{
  const row=(id:string,category='OPORTUNIDADES',origin:string|null=null)=>({id,executivo_id:'one',nome_conta:'Conta',nome_normalizado:'conta',categoria:category,conta_origem_id:origin} as AccountRow);
  const previous=[row('old')];
  const same=compareAccounts([row('other','CONTAS_TRAVADAS'),row('same')],previous,new Set(['one']));
  assert.equal(same.find(r=>r.atual?.id==='same')?.tipo,'RECORRENTE');assert.equal(same.find(r=>r.atual?.id==='other')?.tipo,'NOVA_OBSERVACAO');
  const origin=compareAccounts([row('same'),row('origin','CONTAS_TRAVADAS','old')],previous,new Set(['one']));
  assert.equal(origin.find(r=>r.atual?.id==='origin')?.tipo,'RECORRENTE');assert.equal(origin.find(r=>r.atual?.id==='same')?.tipo,'NOVA_OBSERVACAO');
  const ambiguous=compareAccounts([row('a'),row('b')],previous,new Set(['one']));assert.ok(ambiguous.every(r=>r.tipo==='AMBIGUA'));
});

test('Etapa 04: indicadores e histórico em PostgreSQL isolado', {timeout:180000},async t=>{
  const url=process.env.TEST_DATABASE_URL;assert.ok(url);assert.match(new URL(url).pathname,/_test$/);assert.notEqual(new URL(url).pathname,new URL(process.env.DATABASE_URL!).pathname);
  const schema=`analytics_${randomUUID().replaceAll('-','')}`;const bootstrap=new pg.Pool({connectionString:url});await bootstrap.query(`CREATE SCHEMA "${schema}"`);await bootstrap.end();
  const pool=new pg.Pool({connectionString:url,options:`-c search_path=${schema}`,max:10});
  const dir=new URL('../../database/migrations/',import.meta.url);for(const file of(await readdir(dir)).filter(f=>f.endsWith('.sql')).sort())await pool.query(await readFile(new URL(file,dir),'utf8'));
  const executives=[];for(let n=0;n<4;n++)executives.push((await pool.query('INSERT INTO executivos(nome,email) VALUES($1,$2) RETURNING id',[`Executivo fictício ${n}`,`exec${n}@example.com`])).rows[0].id as string);
  const hash=await hashPassword('Isolated-Analytics-Password');
  const users:Record<string,string>={};
  for(const role of ['ADMIN','GESTOR','EXECUTIVO']) {const id=(await pool.query('INSERT INTO usuarios(nome,email,senha_hash,perfil,executivo_id) VALUES($1,$2,$3,$4,$5) RETURNING id',[`Usuário fictício ${role}`,`${role.toLowerCase()}@example.com`,hash,role,role==='EXECUTIVO'?executives[0]:null])).rows[0].id;const token=newToken();await pool.query("INSERT INTO sessoes(usuario_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 day')",[id,hashToken(token)]);users[role]=`radar_session=${token}`;}
  const app=buildApp(pool);let ip=1;
  const req=(path:string,role='ADMIN')=>app.inject({method:'GET',url:`/api${path}`,headers:role?{cookie:users[role]}:{},remoteAddress:`127.0.3.${ip++%240+1}`});
  const get=async(path:string,role='ADMIN')=>{const r=await req(path,role);assert.equal(r.statusCode,200,r.body);return r.json();};
  const week=async(date:string,status='ENCERRADA')=>{const d=isoWeek(date);return (await pool.query(`INSERT INTO semanas_comerciais(ano_iso,semana_iso,data_inicio,data_fim,abertura_em,encerramento_em,timezone,status,participantes_registrados_em) VALUES($1,$2,$3,$4,$3::date+interval '9 hours',$4::date+interval '23 hours','America/Sao_Paulo',$5,now()) RETURNING id`,[d.ano_iso,d.semana_iso,d.data_inicio,d.data_fim,status])).rows[0].id as string;};
  const participant=async(w:string,e:number,dispensed=false)=>(await pool.query('INSERT INTO participantes_semana(semana_id,executivo_id,nome_snapshot,email_snapshot,dispensado) SELECT $1,id,nome,email,$3 FROM executivos WHERE id=$2 RETURNING id',[w,executives[e],dispensed])).rows[0].id as string;
  const response=async(w:string,e:number,dispensed=false)=>{const p=await participant(w,e,dispensed);return (await pool.query('INSERT INTO respostas_semanais(semana_id,executivo_id,participante_id) VALUES($1,$2,$3) RETURNING id',[w,executives[e],p])).rows[0].id as string;};
  const account=async(r:string,name:string,category='OPORTUNIDADES',values:(string|null)[]=[null,null,null],origin:string|null=null,note:string|null=null)=>(await pool.query('INSERT INTO contas_radar(resposta_id,nome_conta,categoria,valor_atual_mensal,valor_potencial_mensal,valor_campanha,conta_origem_id,observacao,ordem) VALUES($1,$2,$3,$4,$5,$6,$7,$8,0) RETURNING id',[r,name,category,...values,origin,note])).rows[0].id as string;
  try {
    await t.test('vazio e autenticação em todos os endpoints',async()=>{
      assert.equal((await get('/dashboard/comercial')).semana,null);
      for(const path of ['/dashboard/comercial','/dashboard/executivos','/dashboard/comparativo','/historico','/historico/filtros',`/historico/contas/${randomUUID()}`,`/historico/semanas/${randomUUID()}`]) assert.equal((await req(path,'')).statusCode,401);
    });
    const prior=await week('2020-12-28');const current=await week('2021-01-04');const noResponses=await week('2021-01-11');const zero=await week('2021-01-18');const cancelled=await week('2021-01-25','CANCELADA');const gap=await week('2021-02-08');const future=await week('2099-01-05','PROGRAMADA');
    const p0=await response(prior,0);const p1=await response(prior,1);const c0=await response(current,0);const c2=await response(current,2,true);await participant(current,1);await participant(current,3,true);
    await response(zero,0);await response(gap,0);await participant(noResponses,0);const cancelledResponse=await response(cancelled,0);await account(cancelledResponse,'Cancelada fictícia');
    const origin=await account(p0,'Nome anterior','OPORTUNIDADES',undefined,null,'Antes');
    await account(p0,'  ÁCME   Brasil  ','OPORTUNIDADES');await account(p0,'Ausente fictícia');await account(p0,'Ambígua');await account(p0,'Ambígua');await account(p1,'Sem resposta atual');
    const renamed=await account(c0,'Nome novo','CONTAS_TRAVADAS',undefined,origin,'Depois');
    const normalized=await account(c0,'acme brasil','POTENCIAL_INVESTIMENTO',['0.10','0.30','100.01']);
    await account(c0,'Ambígua');await account(c0,'Nova fictícia','NOVAS_CONTAS_RADAR');await account(c0,'Somente atual','POTENCIAL_INVESTIMENTO',['10.00',null,null]);await account(c0,'Somente potencial','POTENCIAL_INVESTIMENTO',[null,'20.00',null]);await account(c0,'Zero informado','POTENCIAL_INVESTIMENTO',['0.00','0.00','0.00']);await account(c0,'Sem valores','POTENCIAL_INVESTIMENTO');
    const third=await account(c2,'ACME BRASIL','POTENCIAL_INVESTIMENTO',['99999999999999.98','99999999999999.99','0.01']);
    const q=`?semana_id=${current}`;
    await t.test('quatro contagens, nomes distintos e exatidão monetária por pares',async()=>{
      const d=await get(`/dashboard/comercial${q}`);
      assert.equal(d.totais.total,9);assert.deepEqual([d.totais.oportunidades,d.totais.travadas,d.totais.potenciais,d.totais.novas],[1,1,6,1]);
      assert.equal(d.totais.nomes_distintos,8);assert.equal(d.nomes_sobrepostos,1);
      assert.equal(d.totais.atual,'100000000000010.08');assert.equal(d.totais.potencial,'100000000000020.29');assert.equal(d.totais.incremento,'0.21');assert.equal(d.totais.campanha,'100.02');
      assert.deepEqual([d.totais.n_atual,d.totais.n_potencial,d.totais.n_incremento,d.totais.n_campanha,d.totais.registros_financeiros],[4,4,3,3,5]);assert.equal(d.anterior.semana.id,prior);assert.equal(d.top.potencial[0].id,third);
    });
    await t.test('preenchimento histórico e categoria independente',async()=>{
      await pool.query('UPDATE executivos SET ativo=false WHERE id=$1',[executives[1]]);
      const d=await get(`/dashboard/comercial${q}`);assert.deepEqual([d.preenchimento.previstos,d.preenchimento.respondidos,d.preenchimento.pendentes,d.preenchimento.dispensados],[3,2,1,2]);assert.equal(d.preenchimento.taxa,66.67);
      const filtered=await get(`/dashboard/comercial${q}&categoria=CONTAS_TRAVADAS`);assert.deepEqual(filtered.preenchimento,d.preenchimento);assert.equal(filtered.totais.total,1);assert.equal(filtered.totais.atual,null);
      const monitor=await get(`/dashboard/executivos${q}&situacao=Pendente`);assert.equal(monitor.total,1);assert.equal(monitor.itens[0].total,null);
      assert.equal((await get(`/dashboard/comercial?semana_id=${future}`)).preenchimento.taxa,null);
    });
    await t.test('default ignora futuro e canceladas; seleção explícita funciona',async()=>{
      assert.equal((await get('/dashboard/comercial')).semana.id,gap);
      assert.equal((await get(`/dashboard/comercial?semana_id=${future}`)).semana.id,future);
      assert.equal((await req(`/dashboard/comercial?semana_id=${cancelled}`)).statusCode,404);
      assert.equal((await get(`/dashboard/comercial?semana_id=${cancelled}&canceladas=1`)).totais.total,1);
      assert.equal((await get('/historico?busca=Cancelada')).total,0);assert.equal((await get('/historico?busca=Cancelada&canceladas=1')).total,1);
    });
    await t.test('evolução ISO, lacunas, ausência de resposta e zero real',async()=>{
      const d=await get(`/dashboard/comercial?semana_id=${gap}&janela=8`);assert.equal(d.evolucao.length,8);assert.deepEqual(d.evolucao.map((r:{data_inicio:string})=>r.data_inicio),[...d.evolucao.map((r:{data_inicio:string})=>r.data_inicio)].sort());
      const at=(date:string)=>d.evolucao.find((r:{data_inicio:string})=>r.data_inicio===date);
      assert.equal(at('2020-12-28').rotulo,'2020-S53');assert.equal(at('2021-01-04').rotulo,'2021-S01');assert.equal(at('2021-01-11').total,null);assert.equal(at('2021-01-18').total,0);assert.equal(at('2021-01-18').atual,null);assert.equal(at('2021-01-25').semana_id,null);assert.equal(at('2021-02-01').total,null);assert.equal(d.anterior,null);
      const z=await get(`/dashboard/comercial?semana_id=${zero}`);assert.equal(z.preenchimento.respondidos,1);assert.equal(z.totais.total,0);
    });
    await t.test('comparação por origem, nome normalizado, categoria, observação e financeiro',async()=>{
      const c=await get(`/dashboard/comparativo${q}`);assert.equal(c.cobertura,1);assert.equal(c.respostas,2);
      const rename=c.itens.find((r:{atual?:{id:string}})=>r.atual?.id===renamed);assert.equal(rename.tipo,'RECORRENTE');assert.deepEqual(rename.alteracoes,['Categoria','Observação','Nome']);
      const norm=c.itens.find((r:{atual?:{id:string}})=>r.atual?.id===normalized);assert.equal(norm.tipo,'RECORRENTE');assert.ok(norm.alteracoes.includes('Valores'));
      assert.equal(c.contagens.AMBIGUA,1);assert.equal(c.contagens.AUSENTE_NESTA_RESPOSTA,1);assert.equal(c.contagens.PRIMEIRA_OBSERVACAO,1);assert.ok(!JSON.stringify(c).includes('Sem resposta atual'));
      assert.equal((await get(`/dashboard/comparativo${q}&categoria=CONTAS_TRAVADAS`)).itens[0].tipo,'RECORRENTE');
    });
    await t.test('escopo EXECUTIVO em agregados, opções, histórico, monitor e conta de terceiro',async()=>{
      const d=await get(`/dashboard/comercial${q}`,'EXECUTIVO');assert.equal(d.totais.total,8);assert.equal(d.nomes_sobrepostos,0);assert.equal(d.preenchimento.previstos,1);assert.equal(d.totais.incremento,'0.20');
      assert.equal((await get('/historico/filtros','EXECUTIVO')).executivos.length,1);
      for(const path of ['/dashboard/comercial','/dashboard/executivos','/dashboard/comparativo','/historico','/historico/filtros'])assert.equal((await req(`${path}?executivo_id=${executives[2]}`,'EXECUTIVO')).statusCode,403);
      assert.equal((await req(`/historico/contas/${third}`,'EXECUTIVO')).statusCode,404);
      assert.ok((await get('/historico','EXECUTIVO')).itens.every((row:{executivo_id:string})=>row.executivo_id===executives[0]));
      assert.equal((await get(`/dashboard/executivos${q}`,'EXECUTIVO')).total,1);
      assert.equal((await req(`/semanas/${current}/respostas/${c2}`,'EXECUTIVO')).statusCode,403);
    });
    await t.test('GESTOR consolidado somente leitura e proteção administrativa preservada',async()=>{
      assert.deepEqual((await get(`/dashboard/comercial${q}`,'GESTOR')).totais,(await get(`/dashboard/comercial${q}`)).totais);
      for(const role of ['GESTOR','EXECUTIVO']) {const r=await app.inject({method:'PATCH',url:'/api/configuracoes',headers:{cookie:users[role],origin:'http://localhost:5174','x-radar-csrf':'1'},payload:{horario_envio:'10:00'}});assert.equal(r.statusCode,403);}
    });
    await t.test('histórico, filtros normalizados e correspondência com indicador',async()=>{
      const h=await get(`/historico${q}&categoria=POTENCIAL_INVESTIMENTO`);assert.equal(h.total,6);
      assert.equal((await get(`/historico${q}&busca=${encodeURIComponent('Ácme BRASIL')}`)).total,2);
      const timeline=await get(`/historico/contas/${renamed}`);assert.equal(timeline.total,2);assert.ok(timeline.itens.every((row:{associacao:string})=>row.associacao==='Vínculo de origem'));
      assert.equal((await get(`/historico/contas/${normalized}`)).total,2);
      assert.equal((await get(`/historico/semanas/${current}`)).totais.total,9);
      assert.equal((await get(`/historico?inicio=2021-01-04&fim=2021-01-10`)).total,9);
    });
    await t.test('paginação, desempate determinístico e ordenação numérica',async()=>{
      for(let i=0;i<31;i++)await account(c0,'Paginação fictícia');
      const h=await get(`/historico${q}&busca=Pagina&ordem=conta&direcao=asc`);const next=await get(`/historico${q}&busca=Pagina&ordem=conta&direcao=asc&pagina=2`);assert.equal(h.total,31);assert.equal(h.itens.length,25);assert.equal(next.itens.length,6);assert.equal(new Set([...h.itens,...next.itens].map(r=>r.id)).size,31);
      assert.equal((await get(`/historico${q}&valor=potencial&ordem=potencial`)).itens[0].id,third);
      assert.equal((await get(`/historico${q}&tamanho=100`)).itens.length,40);
    });
    await t.test('entrada inválida e tentativas de injeção rejeitadas',async()=>{
      for(const query of ['pagina=0','tamanho=100000','pagina=1.5','ordem=nome;DROP TABLE contas_radar','direcao=DESC NULLS FIRST','ano=2021 OR 1=1','inicio=2021-01-01','inicio=2021-02-30&fim=2021-03-10','inicio=2020-01-01&fim=2025-01-01','categoria=OUTRA','campo=inesperado'])assert.equal((await req(`/historico?${query}`)).statusCode,400,query);
      assert.equal((await get(`/historico?busca=${encodeURIComponent("' OR 1=1 --")}`)).total,0);
    });
    await t.test('correção administrativa refletida sem contabilizar versão removida',async()=>{
      await pool.query('UPDATE contas_radar SET removida_em=now() WHERE id=$1',[normalized]);await account(c0,'acme brasil','POTENCIAL_INVESTIMENTO',['0.10','0.50','100.01']);
      const d=await get(`/dashboard/comercial${q}`);assert.equal(d.totais.incremento,'0.41');assert.equal(d.totais.total,40);assert.equal((await get(`/historico${q}&busca=acme`)).total,2);
    });
    await t.test('coleta aberta sinaliza parcial e leitura não altera respostas',async()=>{
      await pool.query("UPDATE semanas_comerciais SET status='ABERTA',abertura_em=now()-interval '1 hour',encerramento_em=now()+interval '1 hour' WHERE id=$1",[current]);
      const before=(await pool.query('SELECT * FROM respostas_semanais ORDER BY id')).rows;const accounts=(await pool.query('SELECT * FROM contas_radar ORDER BY id')).rows;
      const d=await get('/dashboard/comercial');assert.equal(d.semana.id,current);assert.ok(d.resumo.some((s:string)=>s.includes('parciais')));
      assert.deepEqual((await pool.query('SELECT * FROM respostas_semanais ORDER BY id')).rows,before);assert.deepEqual((await pool.query('SELECT * FROM contas_radar ORDER BY id')).rows,accounts);
    });
    await t.test('índices e EXPLAIN das consultas analíticas',async()=>{
      const plan=await pool.query(`EXPLAIN (ANALYZE,FORMAT JSON) SELECT c.categoria,count(*),sum(c.valor_potencial_mensal-c.valor_atual_mensal) FROM contas_radar c JOIN respostas_semanais r ON r.id=c.resposta_id WHERE r.semana_id=$1 AND c.removida_em IS NULL GROUP BY c.categoria`,[current]);assert.ok(plan.rows[0]['QUERY PLAN'][0].Plan);
      const indexes=(await pool.query('SELECT indexname FROM pg_indexes WHERE schemaname=$1',[schema])).rows;assert.ok(indexes.some(row=>row.indexname==='contas_nome_normalizado'));
    });
    await t.test('HTTP real com cookie e endpoints analíticos',async()=>{
      const address=await app.listen({host:'127.0.0.1',port:0});const response=await fetch(`${address}/api/dashboard/comercial${q}`,{headers:{cookie:users.ADMIN!}});assert.equal(response.status,200);assert.equal((await response.json() as {totais:{total:number}}).totais.total,40);
    });
    await t.test('Etapa 05: consolidado ADMIN/GESTOR consistente com dashboard e todas as contas',async()=>{
      const d=await get(`/dashboard/comercial${q}`);const a=await get(`/apresentacao${q}`);const g=await get(`/apresentacao${q}`,'GESTOR');
      assert.deepEqual(a.totais,d.totais);assert.deepEqual(a.preenchimento,d.preenchimento);assert.deepEqual(a.evolucao,d.evolucao);assert.deepEqual(a.resumo,d.resumo);
      assert.deepEqual(g.totais,a.totais);assert.equal(a.contas.length,40);assert.equal(a.comparativo.itens.length,a.comparativo.total);assert.ok(a.comparativo.total>25);assert.equal(a.totais.incremento,'0.41');
      assert.ok(a.contas.some((row:{valor_potencial_mensal:string|null})=>row.valor_potencial_mensal===null));assert.ok(a.contas.some((row:{valor_potencial_mensal:string|null})=>row.valor_potencial_mensal==='0.00'));
      assert.equal(a.semana.status,'ABERTA');assert.ok(!JSON.stringify(a).includes('senha_hash'));
    });
    await t.test('Etapa 05: individual, sem autenticação, terceiros e ausência de exposição pública',async()=>{
      assert.equal((await req(`/apresentacao${q}`,'')).statusCode,401);
      assert.equal((await req(`/public/apresentacao${q}`,'')).statusCode,404);
      const own=await get(`/apresentacao${q}`,'EXECUTIVO');assert.equal(own.contas.length,39);assert.equal(own.escopo.executivo_id,executives[0]);assert.equal(own.participantes.length,1);assert.equal(own.preenchimento.previstos,1);assert.equal(own.nomes_sobrepostos,0);
      assert.ok(own.contas.every((row:{executivo_id:string})=>row.executivo_id===executives[0]));assert.equal((await req(`/apresentacao${q}&executivo_id=${executives[2]}`,'EXECUTIVO')).statusCode,403);
      const individual=await get(`/apresentacao${q}&executivo_id=${executives[2]}`,'GESTOR');assert.equal(individual.contas.length,1);assert.equal(individual.escopo.executivo_id,executives[2]);
    });
    await t.test('Etapa 05: somente seções solicitadas e validação estrita',async()=>{
      const cover=await get(`/apresentacao${q}&secoes=capa`);assert.deepEqual(cover.secoes,['capa']);for(const key of ['contas','totais','comparativo','evolucao','resumo','participantes'])assert.ok(!(key in cover));
      const category=await get(`/apresentacao${q}&secoes=travadas`);assert.equal(category.contas.length,1);assert.equal(category.contas[0].categoria,'CONTAS_TRAVADAS');assert.ok(!('participantes' in category));
      for(const suffix of ['secoes=','secoes=inexistente','secoes=capa,capa','janela=100','semana_id=invalida','tamanho=10000','executivo_id=1 OR 1=1'])assert.equal((await req(`/apresentacao?${suffix}`)).statusCode,400);
      assert.equal((await req(`/apresentacao?semana_id=${randomUUID()}`)).statusCode,404);
    });
    await t.test('Etapa 05: sem respostas, vazio válido, cancelada e seleção padrão',async()=>{
      const no=await get(`/apresentacao?semana_id=${noResponses}`);assert.equal(no.preenchimento.respondidos,0);assert.deepEqual(no.contas,[]);assert.equal(no.totais.atual,null);
      const empty=await get(`/apresentacao?semana_id=${zero}`);assert.equal(empty.preenchimento.respondidos,1);assert.deepEqual(empty.contas,[]);
      assert.equal((await req(`/apresentacao?semana_id=${cancelled}`)).statusCode,404);assert.equal((await get(`/apresentacao?semana_id=${cancelled}&canceladas=1`)).semana.status,'CANCELADA');assert.equal((await get('/apresentacao')).semana.id,current);
    });
    await t.test('Etapa 05: consulta não modifica dados e HTTP real do novo endpoint',async()=>{
      const before=(await pool.query('SELECT * FROM respostas_semanais ORDER BY id')).rows;
      const r=await fetch(`${app.listeningOrigin}/api/apresentacao${q}&secoes=financeiro`,{headers:{cookie:users.GESTOR!}});assert.equal(r.status,200);assert.equal((await r.json() as {totais:{incremento:string}}).totais.incremento,'0.41');
      assert.deepEqual((await pool.query('SELECT * FROM respostas_semanais ORDER BY id')).rows,before);
    });
    await t.test('Etapa 05: limites técnicos recusam o conteúdo completo sem truncar',async()=>{
      const large=await week('2022-01-03');const r=await response(large,0);
      await pool.query(`INSERT INTO contas_radar(resposta_id,nome_conta,categoria,observacao,ordem) SELECT $1,'Volume fictício '||n,'OPORTUNIDADES',repeat('x',5000),n FROM generate_series(1,1800) n`,[r]);
      const bytes=await req(`/apresentacao?semana_id=${large}&secoes=oportunidades`);assert.equal(bytes.statusCode,413);assert.match(bytes.json().error,/8 MiB/);
      await pool.query(`INSERT INTO contas_radar(resposta_id,nome_conta,categoria,ordem) SELECT $1,'Volume fictício adicional '||n,'OPORTUNIDADES',n FROM generate_series(1,8201) n`,[r]);
      const count=await req(`/apresentacao?semana_id=${large}&secoes=oportunidades`);assert.equal(count.statusCode,413);assert.match(count.json().error,/10.000/);
      const comparison=await get(`/apresentacao?semana_id=${large}&secoes=comparativo`);assert.equal(comparison.comparativo.disponivel,false);assert.match(comparison.comparativo.motivo,/10.000/);assert.deepEqual(comparison.comparativo.itens,[]);
    });
  } finally {await app.close();}
});
