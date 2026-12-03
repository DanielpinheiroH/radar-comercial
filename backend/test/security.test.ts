import { test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from 'dotenv';
import { scenario,testPassword } from './support/scenario.js';
import { ready } from '../src/readiness.js';
if(process.env.RADAR_SKIP_ENV_FILE!=='1') config({quiet:true});process.env.LOG_LEVEL='silent';process.env.CORS_ORIGINS='http://localhost:5174';
const {buildApp}=await import('../src/app.js');
test('segurança: headers, prontidão, CSRF, injeção, IDOR, sessões e rate limiting',{timeout:90000},async t=>{
  const fixture=await scenario(process.env.TEST_DATABASE_URL!);const ids=await fixture.reset();const app=buildApp(fixture.pool);let ip=1;
  const request=(method:'GET'|'POST'|'PATCH',path:string,body?:unknown,cookie?:string,extra:Record<string,string>={})=>app.inject({method,url:`/api${path}`,remoteAddress:`127.4.0.${ip++%240+1}`,headers:{origin:'http://localhost:5174','x-radar-csrf':'1',...(cookie?{cookie}:{}),...extra},...(body?{payload:body as object}:{})});
  const login=async(email:string)=>{const r=await request('POST','/auth/login',{email,senha:testPassword});assert.equal(r.statusCode,200,r.body);return String(r.headers['set-cookie']).split(';')[0]!;};
  try{
    await t.test('readiness verifica checksums e não depende de SMTP',async()=>{assert.ok(await ready(fixture.pool));assert.equal((await request('GET','/health/ready')).statusCode,200);await fixture.pool.query("UPDATE schema_migrations SET checksum='tampered' WHERE filename='0004_automacao_emails.sql'");assert.equal((await request('GET','/health/ready')).statusCode,503);const r=await request('GET','/health');assert.equal(r.statusCode,200);assert.equal(r.headers['referrer-policy'],'no-referrer');assert.equal(r.headers['x-content-type-options'],'nosniff');assert.ok(r.headers['content-security-policy']);assert.ok(r.headers['permissions-policy']);assert.equal(r.headers['strict-transport-security'],undefined);});
    await t.test('CSRF e Origin não podem ser contornados por cabeçalhos encaminhados',async()=>{
      const body={email:'admin@example.com',senha:testPassword};for(const extra of [{origin:'https://attacker.invalid'},{'x-radar-csrf':'0'},{origin:'null'},{origin:'https://attacker.invalid','x-forwarded-for':'127.0.0.1','x-forwarded-host':'localhost:5174'}])assert.equal((await request('POST','/auth/login',body,undefined,extra)).statusCode,403);
    });
    await t.test('sessão nova no login, cookie seguro local e logout impede reutilização',async()=>{
      const first=await login('admin@example.com');const second=await request('POST','/auth/login',{email:'admin@example.com',senha:testPassword},first);assert.equal(second.statusCode,200);assert.notEqual(String(second.headers['set-cookie']).split(';')[0],first);assert.match(String(second.headers['set-cookie']),/HttpOnly/);assert.match(String(second.headers['set-cookie']),/SameSite=Lax/);assert.equal((await request('GET','/auth/me',undefined,first)).statusCode,401);const next=String(second.headers['set-cookie']).split(';')[0]!;assert.equal((await request('POST','/auth/logout',undefined,next)).statusCode,200);assert.equal((await request('GET','/auth/me',undefined,next)).statusCode,401);
    });
    await t.test('ADMIN/gestor/executivo: acesso direto, SQL injection e mass assignment',async()=>{
      const admin=await login('admin@example.com'),manager=await login('gestor@example.com'),executive=await login('exec@example.com');
      for(const path of ['/usuarios','/executivos','/configuracoes','/automacao','/emails','/semanas']){assert.equal((await request('GET',path,undefined,manager)).statusCode,403);assert.equal((await request('GET',path,undefined,executive)).statusCode,403);}
      assert.equal((await request('GET',`/dashboard/comercial?executivo_id=${ids.executives[1]}`,undefined,executive)).statusCode,403);assert.equal((await request('GET',"/historico?executivo_id=' OR 1=1--",undefined,executive)).statusCode,400);assert.equal((await request('POST','/executivos',{nome:'Fictício',email:'safe@example.com',senha_hash:'unsafe'},admin)).statusCode,400);assert.equal((await request('GET',"/executivos?busca=%27%3B%20DROP%20TABLE%20usuarios%3B--",undefined,admin)).statusCode,200);assert.equal((await fixture.pool.query('SELECT count(*)::int n FROM usuarios')).rows[0].n,3);
    });
    await t.test('leituras analíticas sincronizam uma semana vencida antes do snapshot',async()=>{
      const admin=await login('admin@example.com');
      await fixture.pool.query("UPDATE semanas_comerciais SET encerramento_em=clock_timestamp()-interval '1 second' WHERE id=$1",[ids.current]);
      const response=await request('GET',`/dashboard/comercial?semana_id=${ids.current}`,undefined,admin);
      assert.equal(response.statusCode,200);assert.equal(response.json().semana.status,'ENCERRADA');
      assert.equal((await fixture.pool.query('SELECT status FROM semanas_comerciais WHERE id=$1',[ids.current])).rows[0].status,'ENCERRADA');
    });
    await t.test('limite de payload e rate limit de login não aceitam IP forjado',async()=>{
      const oversized=await request('POST','/public/radar/respostas',{data:'x'.repeat(1100000)});assert.equal(oversized.statusCode,413);
      let last=0;for(let i=0;i<11;i++){const r=await app.inject({method:'POST',url:'/api/auth/login',remoteAddress:'127.9.9.9',headers:{origin:'http://localhost:5174','x-radar-csrf':'1','x-forwarded-for':`10.0.0.${i}`},payload:{email:'missing@example.com',senha:'fictitious-invalid-password'}});last=r.statusCode;}assert.equal(last,429);
    });
  }finally{await app.close();await fixture.dispose();}
});
