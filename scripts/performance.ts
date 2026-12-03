import { config } from 'dotenv';
import { mkdir,writeFile } from 'node:fs/promises';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { randomBytes,createHash } from 'node:crypto';
if(process.env.RADAR_SKIP_ENV_FILE!=='1')config({quiet:true});process.env.LOG_LEVEL='silent';process.env.CORS_ORIGINS='http://localhost:5174';
const {scenario}=await import('../backend/test/support/scenario.js');const {buildApp}=await import('../backend/src/app.js');
const fixture=await scenario(process.env.TEST_DATABASE_URL!);const ids=await fixture.reset();const app=buildApp(fixture.pool);const token=randomBytes(32).toString('base64url');
await fixture.pool.query("INSERT INTO sessoes(usuario_id,token_hash,expires_at) SELECT id,$1,now()+interval '1 hour' FROM usuarios WHERE perfil='ADMIN'",[createHash('sha256').update(token).digest('hex')]);
await app.listen({host:'127.0.0.1',port:0});const address=app.server.address();if(!address||typeof address==='string')throw new Error('HTTP indisponível');const root=`http://127.0.0.1:${address.port}/api`;
const rows=[];const cpuStart=process.cpuUsage();const start=performance.now();let maxRSS=process.memoryUsage().rss;
const sampler=setInterval(()=>{maxRSS=Math.max(maxRSS,process.memoryUsage().rss);},100);
try{
  for(const dataset of ['usual','stress']) {
    if(dataset==='stress')await fixture.pool.query("INSERT INTO contas_radar(resposta_id,categoria,nome_conta,observacao,ordem) SELECT r.id,'OPORTUNIDADES','Carga fictícia '||n,'Observação de desempenho fictícia',n+10 FROM generate_series(1,500) n CROSS JOIN (SELECT id FROM respostas_semanais WHERE semana_id=$1 LIMIT 1) r",[ids.current]);
  for(const concurrent of dataset==='usual'?[25]:[25,50])for(const path of ['/health','/health/database','/dashboard/comercial','/historico','/apresentacao']){
    const values=await Promise.all(Array.from({length:concurrent},async()=>{const before=performance.now();const response=await fetch(root+path,{headers:{cookie:`radar_session=${token}`}});await response.arrayBuffer();return {duration:performance.now()-before,status:response.status};}));
    const times=values.map(v=>v.duration).sort((a,b)=>a-b);const p95=Math.round(times[Math.ceil(times.length*.95)-1]!);const errors=values.filter(v=>v.status!==200).length;const target=path.startsWith('/health')?500:1500;rows.push({dataset,path,concurrent,requests:values.length,p95_ms:p95,target_ms:target,unexpected_errors:errors,error_percent:100*errors/values.length,target_met:p95<target&&errors/values.length<.01});
  }
  }
  // Controlled duplicate submissions: all 11 participants once, 39 expected conflicts.
  await fixture.pool.query('DELETE FROM contas_radar WHERE resposta_id IN(SELECT id FROM respostas_semanais WHERE semana_id=$1)',[ids.current]);await fixture.pool.query('DELETE FROM respostas_semanais WHERE semana_id=$1',[ids.current]);
  const submissions=await Promise.all(Array.from({length:50},(_,i)=>app.inject({method:'POST',url:'/api/public/radar/respostas',remoteAddress:`127.8.0.${i+1}`,headers:{origin:'http://localhost:5174','x-radar-csrf':'1'},payload:{semana_id:ids.current,executivo_id:ids.executives[i%11],contas:{OPORTUNIDADES:[],CONTAS_TRAVADAS:[],POTENCIAL_INVESTIMENTO:[],NOVAS_CONTAS_RADAR:[]},confirmar_sem_contas:true}})));
  const recorded=Number((await fixture.pool.query('SELECT count(*) FROM respostas_semanais WHERE semana_id=$1',[ids.current])).rows[0].count);
  const plans=(await fixture.pool.query("EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT * FROM respostas_semanais WHERE semana_id=$1",[ids.current])).rows;
  const cpu=process.cpuUsage(cpuStart);const report={environment:{platform:os.platform(),node:process.version,cpu:os.cpus()[0]?.model,logical_cpus:os.cpus().length,host_memory_gib:Math.round(os.totalmem()/1024**3),database:'isolated PostgreSQL 16; 11 executives; 6 weeks; 536 current accounts before submissions',pool_max:10,conditions:'local machine; one measured wave per dataset, concurrency and endpoint; other local containers may consume resources'},elapsed_ms:Math.round(performance.now()-start),cpu_user_ms:cpu.user/1000,cpu_system_ms:cpu.system/1000,peak_rss_mib:Math.round(maxRSS/1024**2),pool_connections:fixture.pool.totalCount,rows,submissions:{requested:50,created:submissions.filter(r=>r.statusCode===201).length,expected_conflicts:submissions.filter(r=>r.statusCode===409).length,recorded,loss_or_duplicates:recorded!==11},plans};
  await mkdir('.test-artifacts',{recursive:true});await writeFile('.test-artifacts/performance.json',JSON.stringify(report,null,2));console.log(JSON.stringify({...report,plans:undefined},null,2));if(recorded!==11||submissions.some(r=>![201,409].includes(r.statusCode))||rows.some(row=>row.unexpected_errors))process.exitCode=1;
}finally{clearInterval(sampler);await app.close();await fixture.dispose();}
