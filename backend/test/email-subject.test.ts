import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import type { PoolClient } from 'pg';
import { enqueue, type Purpose } from '../src/email/queue.js';
import { renderMail, subject } from '../src/email/templates.js';

const data={nome:'Pessoa Completa de Teste',semana:48,ano:2026,inicio:'2026-11-23',fim:'2026-11-27',encerramento:'2026-11-28T02:59:00Z',timezone:'America/Sao_Paulo',enviado:'2026-11-27T13:00:00Z',contas:[],individual:true,link:'https://example.invalid/formulario'};
// Hashes captured before personalization: both body formats must remain byte-for-byte identical.
const cases:[Purpose,string,string][]=[
  ['SOLICITACAO_PREENCHIMENTO','','67ba5aa785d911f62ff5fb46c09f92700a1551a166c45b53a9d05e3bd6ba24d1'],
  ['LEMBRETE_PREENCHIMENTO','Lembrete | ','c2698d758a071b88916d9abc07baa2f0102ca4dee0e7b77ef73cd6b62bfdcd68'],
  ['CONFIRMACAO_RESPOSTA','Confirmação de envio | ','ad6a936ed7869e283a11e5f37ac3673ef563b102d3b9c4e3260bc911a45ee7db'],
];

for(const [type,prefix,bodyHash] of cases){
  test(`${type}: assunto personalizado e conteúdo preservado`,()=>{
    const mail=renderMail(type,data);
    assert.equal(mail.subject,`${prefix}Radar Comercial | Semana 48 – 23/11 a 27/11/2026 | Pessoa Completa de Teste`);
    assert.equal(createHash('sha256').update(JSON.stringify([mail.text,mail.html])).digest('hex'),bodyHash);
    assert.equal(subject(type,{...data,nome:'Maria Cecília de Souza e Albuquerque'}),`${prefix}Radar Comercial | Semana 48 – 23/11 a 27/11/2026 | Maria Cecília de Souza e Albuquerque`);
  });

  test(`${type}: fila usa nome completo e preserva metadados`,async()=>{
    const calls:{sql:string;values:unknown[]}[]=[];
    const db={query:async(sql:string,values:unknown[])=>{
      calls.push({sql,values});
      if(sql.startsWith('SELECT p.'))return {rows:[{nome_snapshot:data.nome,email_snapshot:'pessoa@example.invalid',email_base_cc:'copia@example.invalid',semana_iso:data.semana,inicio:data.inicio,fim:data.fim}]};
      return {rows:[{id:'email-ficticio'}]};
    }} as unknown as PoolClient;
    const when=new Date('2026-11-23T12:00:00Z');
    assert.equal(await enqueue(db,{semana:'semana-ficticia',participante:'participante-ficticio',finalidade:type,chave:'chave-ficticia',quando:when}),'email-ficticio');
    assert.match(calls[0]!.sql,/SELECT p\.nome_snapshot,/);
    assert.deepEqual(calls[0]!.values,['participante-ficticio','semana-ficticia']);
    assert.match(calls[1]!.sql,/ON CONFLICT\(chave_idempotencia\) DO NOTHING/);
    assert.deepEqual(calls[1]!.values,['semana-ficticia','participante-ficticio',null,type,type,'AUTOMATICA','pessoa@example.invalid','copia@example.invalid',renderMail(type,data).subject,[],when,'chave-ficticia',null,null]);
    assert.equal(calls.length,2);
  });
}

test('nome no assunto não permite quebras de cabeçalho',()=>{
  const result=subject('LEMBRETE_PREENCHIMENTO',{...data,nome:' Maria\r\nCecília\tde Souza '});
  assert.ok(result.endsWith(' | Maria Cecília de Souza'));
  assert.doesNotMatch(result,/[\r\n\t]/);
});
