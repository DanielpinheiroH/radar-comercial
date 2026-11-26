// Local containers only. Never connects to the application's development database.
import {spawnSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import https from 'node:https';
import assert from 'node:assert/strict';
const directory=resolve('.test-artifacts/production-smoke');
for(const sub of ['tls','keys','backups'])mkdirSync(resolve(directory,sub),{recursive:true});
const envFile=resolve(directory,'smoke.env');
const password=randomBytes(24).toString('hex');
const project=`radar-smoke-${Date.now()}`;
const report={project,checks:[],local_only:true,real_email:false};
const docker=(args,input)=>{
  const result=spawnSync('docker',args,{input,encoding:'utf8',timeout:300000,maxBuffer:8*1024*1024});
  if(result.status!==0)throw new Error(`Docker ${args.slice(0,2).join(' ')} failed: ${(result.stderr||result.error?.message||'').replaceAll(password,'[redacted]')}`);
  return result.stdout.trim();
};
const base=['compose','--project-name',project,'--env-file',envFile,'-f','docker-compose.prod.yml'];
const compose=(args,input)=>docker([...base,...args],input);
const node=source=>compose(['exec','-T','-e','LOG_LEVEL=silent','backend','node','--input-type=module'],source);
const mark=name=>{report.checks.push(name);console.log(name);};
docker(['run','--rm','--user','0','--entrypoint','sh','-v',`${resolve(directory,'tls')}:/out`,'radar-backup:1.0.0','-c',
  'apk add --no-cache openssl >/dev/null && openssl req -x509 -newkey rsa:2048 -nodes -keyout /out/privkey.pem -out /out/fullchain.pem -days 2 -subj /CN=localhost -addext subjectAltName=DNS:localhost,IP:127.0.0.1 && chmod 644 /out/privkey.pem']);
docker(['run','--rm','--entrypoint','sh','-v',`${resolve(directory,'keys')}:/keys`,'radar-backup:1.0.0','-c','test -f /keys/test.key || age-keygen -o /keys/test.key']);
const recipient=docker(['run','--rm','--entrypoint','age-keygen','-v',`${resolve(directory,'keys')}:/keys:ro`,'radar-backup:1.0.0','-y','/keys/test.key']);
writeFileSync(envFile,`APP_VERSION=1.0.0\nPOSTGRES_DB=radar_smoke_test\nPOSTGRES_USER=radar\nPOSTGRES_PASSWORD=${password}\nDATABASE_URL=postgresql://radar:${password}@postgres:5432/radar_smoke_test\nPUBLIC_HOST=localhost\nPUBLIC_APP_URL=https://localhost:8447\nTLS_DIRECTORY=${resolve(directory,'tls').replaceAll('\\','/')}\nBACKUP_DIRECTORY=${resolve(directory,'backups').replaceAll('\\','/')}\nBACKUP_RECIPIENT=${recipient}\nPROXY_IP=10.203.90.2\nBACKEND_IP=10.203.90.3\nPROXY_SUBNET=10.203.90.0/24\nBIND_ADDRESS=127.0.0.1\nHTTP_PORT=8087\nHTTPS_PORT=8447\nSMTP_ENABLED=false\nEMAIL_MODE=disabled\nAUTOMATION_ENABLED=false\nINDIVIDUAL_LINKS_ENABLED=false\n`);
const ca=readFileSync(resolve(directory,'tls/fullchain.pem'));
const http=(path,{method='GET',body,headers={}}={})=>new Promise((done,reject)=>{
  const req=https.request({hostname:'localhost',port:8447,path,method,ca,headers:{...headers,...(body?{'content-type':'application/json'}:{})}},res=>{let text='';res.on('data',chunk=>text+=chunk);res.on('end',()=>done({status:res.statusCode,headers:res.headers,text}));});
  req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
});
try{
  compose(['config','--quiet']);mark('Compose syntax valid');
  compose(['up','-d','--wait','postgres']);compose(['run','--rm','migrate']);
  compose(['up','-d','--wait','backend','frontend']);mark('Isolated production startup and migrations passed');
  compose(['exec','-T','frontend','nginx','-t','-c','/tmp/nginx.conf']);
  assert.equal(compose(['exec','-T','backend','id','-u']),'1000');
  assert.notEqual(compose(['exec','-T','frontend','id','-u']),'0');
  for(const path of ['/api/health','/api/health/database','/api/health/ready','/dashboard'])assert.equal((await http(path)).status,200);
  const security=await http('/');assert.ok(security.headers['content-security-policy']);assert.equal(security.headers['x-content-type-options'],'nosniff');mark('Nginx TLS, SPA, health, headers and non-root runtimes passed');
  node(`import pg from 'pg';import {seedAdmin,seedExecutivos,seedConfig} from './backend/dist/seeds.js';const p=new pg.Pool({connectionString:process.env.DATABASE_URL});
    await seedExecutivos(p,Array.from({length:11},(_,i)=>({nome:'Fictitious Executive '+(i+1),email:'fictitious'+i+'@example.com'})));
    await seedAdmin(p,{nome:'Fictitious Administrator',email:'admin@example.com',senha:'Fictitious-Radar-Password-2026'});await seedConfig(p,'copy@example.com');
    const w=(await p.query("INSERT INTO semanas_comerciais(ano_iso,semana_iso,data_inicio,data_fim,abertura_em,encerramento_em,timezone,status,participantes_registrados_em) VALUES(2026,1,'2025-12-29','2026-01-02',now()-interval '2 days',now()-interval '1 day','America/Sao_Paulo','ENCERRADA',now()) RETURNING id")).rows[0].id;
    await p.query('INSERT INTO participantes_semana(semana_id,executivo_id,nome_snapshot,email_snapshot) SELECT $1,id,nome,email FROM executivos',[w]);
    await p.query('INSERT INTO respostas_semanais(semana_id,executivo_id,participante_id) SELECT semana_id,executivo_id,id FROM participantes_semana');
    await p.query("INSERT INTO contas_radar(resposta_id,categoria,nome_conta,valor_atual_mensal,valor_potencial_mensal,ordem) SELECT id,'POTENCIAL_INVESTIMENTO','Fictitious Account',100,150,0 FROM respostas_semanais");
    await p.query("INSERT INTO auditoria_radar(acao,semana_id) VALUES('TESTE_RESTAURACAO',$1)",[w]);
    await p.query("INSERT INTO emails_fila(tipo,finalidade,destinatario,assunto,agendado_em,proxima_tentativa_em,chave_idempotencia,status,envio_iniciado_em) VALUES('TESTE_SMTP','TESTE_SMTP','test@example.com','Fictitious',now(),now(),'fictitious-restore','PROCESSANDO',now())");
    await p.end();`);
  const origin={origin:'https://localhost:8447','x-radar-csrf':'1'};
  const login=await http('/api/auth/login',{method:'POST',headers:origin,body:{email:'admin@example.com',senha:'Fictitious-Radar-Password-2026'}});
  assert.equal(login.status,200);const cookie=login.headers['set-cookie'][0];assert.match(cookie,/Secure/i);assert.match(cookie,/HttpOnly/i);assert.match(cookie,/SameSite=Lax/i);
  const auth={...origin,cookie:cookie.split(';')[0]};assert.equal((await http('/api/auth/me',{headers:auth})).status,200);
  assert.equal((await http('/api/dashboard/comercial',{headers:auth})).status,200);
  assert.equal((await http('/api/auth/login',{method:'POST',headers:{origin:'https://evil.invalid','x-radar-csrf':'1'},body:{}})).status,403);
  mark('Production cookie, persistent session, dashboard and hostile-origin rejection passed');
  const countsSource=`const tables=['executivos','usuarios','configuracoes','semanas_comerciais','participantes_semana','respostas_semanais','contas_radar','auditoria_radar','emails_fila'];const counts={};for(const table of tables)counts[table]=Number((await p.query('SELECT count(*) FROM '+table)).rows[0].count);counts.total=(await p.query('SELECT sum(valor_potencial_mensal)::text total FROM contas_radar')).rows[0].total;`;
  const before=JSON.parse(node(`import pg from 'pg';const p=new pg.Pool({connectionString:process.env.DATABASE_URL});${countsSource}console.log(JSON.stringify(counts));await p.end();`));
  const backupStart=Date.now();compose(['run','--rm','backup','once']);report.backup_ms=Date.now()-backupStart;
  const filename=readdirSync(resolve(directory,'backups')).filter(f=>/^radar-.*\.dump\.age$/.test(f)).sort().at(-1);assert.ok(filename);mark('Encrypted backup and checksum passed');
  const restoreStart=Date.now();compose(['run','--rm','--entrypoint','/opt/radar/restore.sh','-v',`${resolve(directory,'keys')}:/keys:ro`,'-e','RESTORE_TARGET_DB=radar_smoke_restore_test','-e','RESTORE_ACK=radar_smoke_restore_test','-e','AGE_IDENTITY_FILE=/keys/test.key','backup',`/backups/${filename}`]);report.restore_ms=Date.now()-restoreStart;
  const restored=JSON.parse(node(`import pg from 'pg';import {buildApp} from './backend/dist/app.js';const url=new URL(process.env.DATABASE_URL);url.pathname='/radar_smoke_restore_test';const p=new pg.Pool({connectionString:url.href});${countsSource}
    const flags=(await p.query('SELECT habilitada,bloqueio_smtp FROM automacao_config')).rows[0];const pending=(await p.query('SELECT status FROM emails_fila')).rows[0].status;
    const app=buildApp(p);const readiness=await app.inject('/api/health/ready');const login=await app.inject({method:'POST',url:'/api/auth/login',headers:{origin:'https://localhost:8447','x-radar-csrf':'1'},payload:{email:'admin@example.com',senha:'Fictitious-Radar-Password-2026'}});const cookie=login.cookies[0];const headers={cookie:cookie.name+'='+cookie.value};const dashboard=await app.inject({url:'/api/dashboard/comercial',headers});const history=await app.inject({url:'/api/historico',headers});const slides=await app.inject({url:'/api/apresentacao',headers});console.log(JSON.stringify({counts,flags,pending,ready:readiness.statusCode,login:login.statusCode,dashboard:dashboard.statusCode,history:history.statusCode,slides:slides.statusCode}));await app.close();`));
  assert.deepEqual(restored.counts,before);assert.equal(restored.flags.habilitada,false);assert.equal(restored.flags.bloqueio_smtp,true);assert.equal(restored.pending,'ENVIO_INDETERMINADO');for(const key of ['ready','login','dashboard','history','slides'])assert.equal(restored[key],200);
  report.restored=restored;mark('Restore in new database: counts, money, migrations, auth, dashboard, history, presentation and blocked automation passed');
}finally{
  compose(['down']);writeFileSync(resolve(directory,'report.json'),JSON.stringify(report,null,2));
}
