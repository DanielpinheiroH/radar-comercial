import { randomUUID,createHash } from 'node:crypto';
import { readdir,readFile } from 'node:fs/promises';
import pg from 'pg';
import { Temporal } from '@js-temporal/polyfill';
import { hashPassword } from '../../src/security.js';
import { isoWeek } from '../../src/radar/time.js';
export const testPassword='Fictitious-Radar-Password-2026';
export async function scenario(connectionString:string,schema?:string){
  if(!/_test$/.test(new URL(connectionString).pathname))throw new Error('Testes exigem banco isolado terminado em _test.');
  const name=schema??`e2e_${randomUUID().replaceAll('-','')}`;
  if(!/^e2e_[a-f0-9]{32}$/.test(name))throw new Error('Schema de teste inválido.');
  const bootstrap=new pg.Pool({connectionString});if(!schema)await bootstrap.query(`CREATE SCHEMA "${name}"`);await bootstrap.end();
  const pool=new pg.Pool({connectionString,options:`-c search_path=${name}`,max:10,statement_timeout:5000,connectionTimeoutMillis:10000});
  if(!schema){
    await pool.query('CREATE TABLE schema_migrations(filename TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
    const directory=new URL('../../../database/migrations/',import.meta.url);
    for(const file of (await readdir(directory)).filter(file=>file.endsWith('.sql')).sort()){const sql=await readFile(new URL(file,directory),'utf8');await pool.query(sql);await pool.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',[file,createHash('sha256').update(sql).digest('hex')]);}
  }
  async function reset(){
    // Only an explicit random E2E schema in a _test database is eligible for fixture reset.
    await pool.query(`TRUNCATE "${name}".executivos,"${name}".usuarios,"${name}".semanas_comerciais,"${name}".configuracoes CASCADE`);
    await pool.query("UPDATE automacao_config SET habilitada=false,modo_formulario='GERAL',bloqueio_smtp=false,lembrete_habilitado=true");
    await pool.query("INSERT INTO configuracoes(id,email_base_cc,dia_envio,horario_envio,horario_lembrete,horario_encerramento,timezone) VALUES(1,'copy@example.com',5,'09:00','18:00','23:59','America/Sao_Paulo')");
    const executives=[] as string[];
    for(let n=1;n<=11;n++)executives.push((await pool.query('INSERT INTO executivos(nome,email) VALUES($1,$2) RETURNING id',[`Executivo Fictício ${String(n).padStart(2,'0')}`,`exec${n}@example.com`])).rows[0].id);
    const hash=await hashPassword(testPassword);
    for(const [email,role,executive] of [['admin@example.com','ADMIN',null],['gestor@example.com','GESTOR',null],['exec@example.com','EXECUTIVO',executives[0]]] as const)await pool.query('INSERT INTO usuarios(nome,email,senha_hash,perfil,executivo_id) VALUES($1,$2,$3,$4,$5)',[`${role} Fictício`,email,hash,role,executive]);
    const date=Temporal.Now.plainDateISO('America/Sao_Paulo');let current='';let previous='';
    for(let offset=5;offset>=0;offset--){
      const reference=isoWeek(date.subtract({weeks:offset}).toString());const start=offset?new Date(Date.now()-offset*7*86400000):new Date(Date.now()-3600000);const end=offset?new Date(start.getTime()+3600000):new Date(Date.now()+2*86400000);
      const week=(await pool.query("INSERT INTO semanas_comerciais(ano_iso,semana_iso,data_inicio,data_fim,abertura_em,encerramento_em,timezone,status,participantes_registrados_em,disparo_em,lembrete_em) VALUES($1,$2,$3,$4,$5,$6,'America/Sao_Paulo',$7,now(),$5,$8) RETURNING id",[reference.ano_iso,reference.semana_iso,reference.data_inicio,reference.data_fim,start,end,offset?'ENCERRADA':'ABERTA',new Date(end.getTime()-3600000)])).rows[0].id;
      if(!offset)current=week;if(offset===1)previous=week;
      for(let e=0;e<11;e++){
        const participant=(await pool.query('INSERT INTO participantes_semana(semana_id,executivo_id,nome_snapshot,email_snapshot) SELECT $1,id,nome,email FROM executivos WHERE id=$2 RETURNING id',[week,executives[e]])).rows[0].id;
        // Leave two pending executives in the current week for browser submissions.
        if(!offset&&e<2)continue;
        const response=(await pool.query('INSERT INTO respostas_semanais(semana_id,executivo_id,participante_id) VALUES($1,$2,$3) RETURNING id',[week,executives[e],participant])).rows[0].id;
        for(let i=0;i<4;i++)await pool.query('INSERT INTO contas_radar(resposta_id,categoria,nome_conta,observacao,valor_atual_mensal,valor_potencial_mensal,valor_campanha,ordem) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[response,['OPORTUNIDADES','CONTAS_TRAVADAS','POTENCIAL_INVESTIMENTO','NOVAS_CONTAS_RADAR'][i],`Conta Fictícia ${e+1} categoria ${i+1}`,i===0&&e===2?'Observação extensa fictícia para verificar paginação e legibilidade. '.repeat(50):'Observação fictícia. Revisar condições comerciais.',i===2?'1000.00':null,i===2?'1500.00':null,i===2?'200.00':null,i]);
      }
    }
    return {current,previous,executives};
  }
  return {pool,schema:name,reset,async dispose(){await pool.end().catch(()=>{});const cleanup=new pg.Pool({connectionString});await cleanup.query(`DROP SCHEMA "${name}" CASCADE`);await cleanup.end();}};
}
