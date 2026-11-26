import { spawnSync } from 'node:child_process';
import { readFileSync,existsSync,readdirSync,statSync } from 'node:fs';
import { parse } from 'dotenv';
const command=(args)=>spawnSync('git',args,{encoding:'utf8',maxBuffer:16*1024*1024});
const list=command(['ls-files','--cached','--others','--exclude-standard','-z']);
if(list.status!==0)throw new Error('Não foi possível enumerar arquivos candidatos ao versionamento.');
const env=existsSync('.env')?parse(readFileSync('.env')):{};
const secrets=Object.entries(env).filter(([key,value])=>/PASSWORD|SMTP_PASS|ENCRYPTION_KEY|DATABASE_URL/.test(key)&&value.length>=8).map(([,value])=>value);
for(const key of ['DATABASE_URL','TEST_DATABASE_URL'])if(env[key]){try{const password=decodeURIComponent(new URL(env[key]).password);if(password.length>=8)secrets.push(password);}catch{/* malformed local config is handled by runtime validation */}}
const identities=[env.ADMIN_EMAIL,env.EMAIL_BASE_CC].filter(value=>value&&!value.endsWith('@example.com'));
const seedPath='database/seeds/executivos.local.json';
if(existsSync(seedPath)){const records=JSON.parse(readFileSync(seedPath,'utf8'));if(Array.isArray(records))for(const row of records)for(const value of [row.nome,row.email])if(typeof value==='string'&&value.length>=8&&!value.endsWith('@example.com'))identities.push(value);}
const failures=[];let inspected=0;
function scan(path,text){
  inspected++;
  for(const [index,line] of text.split('\n').entries()){
    if(secrets.some(value=>line.includes(value)))failures.push({path,line:index+1,reason:'Valor de segredo local presente'});
    if(identities.some(value=>line.toLowerCase().includes(value.toLowerCase())))failures.push({path,line:index+1,reason:'Identidade pessoal ou e-mail corporativo local'});
    if(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|AGE-SECRET-KEY-1[0-9A-Z]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/.test(line))failures.push({path,line:index+1,reason:'Material de chave privada ou token de provedor'});
  }
}
for(const path of new Set(list.stdout.split('\0').filter(Boolean))){
  if(!existsSync(path)||!statSync(path).isFile())continue;
  if(/(^|\/)\.env($|\.)/.test(path)&&!path.endsWith('.example'))failures.push({path,reason:'Arquivo de ambiente real candidato ao Git'});
  if(/\.(dump|backup|pem|key|p12|pfx|age)(\.|$)|\.local\./.test(path))failures.push({path,reason:'Artefato sensível/local candidato ao Git'});
  scan(path,readFileSync(path,'utf8'));
}
for(const path of command(['diff','--cached','--name-only','--diff-filter=ACMR','-z']).stdout.split('\0').filter(Boolean)){
  const staged=command(['show',`:${path}`]);if(staged.status===0)scan(`staged:${path}`,staged.stdout);
}
function bundle(dir){if(!existsSync(dir))return;for(const name of readdirSync(dir)){const path=`${dir}/${name}`;if(statSync(path).isDirectory())bundle(path);else if(/\.(js|html|css)$/.test(name))scan(path,readFileSync(path,'utf8'));}}
bundle('frontend/dist');
const head=command(['rev-parse','--verify','HEAD']);let history='Sem commits locais; não há histórico acessível para examinar.';
if(head.status===0){const commits=command(['rev-list','--all']).stdout.trim().split('\n');for(const commit of commits){const paths=command(['ls-tree','-r','--name-only',commit]).stdout.split('\n').filter(Boolean);for(const path of paths){const content=command(['show',`${commit}:${path}`]);if(content.status===0)scan(`history:${commit.slice(0,8)}:${path}`,content.stdout);}}history=`Histórico local examinado: ${commits.length} commits.`;}
console.log(JSON.stringify({inspected,history,findings:failures},null,2));if(failures.length)process.exitCode=1;
