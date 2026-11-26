// Local disposable project only. No SSH, remote deployment, SMTP or corporate fixtures.
import {spawnSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
const directory=resolve('.test-artifacts/vps-smoke');mkdirSync(directory,{recursive:true});
const bootstrap=randomBytes(24).toString('hex'),appPassword=randomBytes(24).toString('hex');
const file=resolve(directory,'test.env');const project=`radar-release-check-${Date.now()}`;
writeFileSync(file,`APP_VERSION=1.0.0\nPOSTGRES_DB=radar_release_test\nPOSTGRES_USER=radar_bootstrap\nPOSTGRES_PASSWORD=${bootstrap}\nAPP_DB_USER=radar_app\nAPP_DB_PASSWORD=${appPassword}\nDATABASE_URL=postgresql://radar_app:${appPassword}@postgres:5432/radar_release_test\nPUBLIC_APP_URL=https://frontend.example.invalid\nBACKUP_DIRECTORY=${directory.replaceAll('\\','/')}\n`);
const run=(args,input)=>{const result=spawnSync('docker',['compose','-p',project,'--env-file',file,'-f','docker-compose.vps.yml',...args],{input,encoding:'utf8',timeout:180000});if(result.status!==0)throw new Error((result.stderr||result.error?.message||'Docker failed').replaceAll(bootstrap,'[redacted]').replaceAll(appPassword,'[redacted]'));return result.stdout.trim();};
try{
  run(['config','--quiet']);run(['up','-d','--wait','postgres']);run(['run','--rm','migrate']);
  const output=run(['run','--rm','-T','--entrypoint','node','-e','LOG_LEVEL=silent','backend','--input-type=module'],`
    import pg from 'pg';import {buildApp} from './backend/dist/app.js';import {readMailConfig} from './backend/dist/email/config.js';
    const p=new pg.Pool({connectionString:process.env.DATABASE_URL});
    const role=(await p.query('SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication FROM pg_roles WHERE rolname=current_user')).rows[0];
    const app=buildApp(p);const health=await app.inject('/api/health/ready');const mail=readMailConfig();
    console.log(JSON.stringify({role,readiness:health.statusCode,email_mode:mail.mode,smtp_enabled:mail.enabled,automation_enabled:mail.automationEnabled}));await app.close();`);
  const report=JSON.parse(output);assert.equal(report.readiness,200);assert.ok(Object.values(report.role).every(value=>value===false));assert.equal(report.email_mode,'disabled');assert.equal(report.smtp_enabled,false);assert.equal(report.automation_enabled,false);
  writeFileSync(resolve(directory,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{run(['down']);}
