import assert from 'node:assert/strict';
import test from 'node:test';
import type { PoolClient } from 'pg';
import { enqueue, type Purpose } from '../src/email/queue.js';
import { renderMail, subject } from '../src/email/templates.js';
import type { MailAccount } from '../src/email/templates.js';

const data={nome:'Pessoa Completa de Teste',semana:48,ano:2026,inicio:'2026-11-23',fim:'2026-11-27',encerramento:'2026-11-28T02:59:00Z',timezone:'America/Sao_Paulo',enviado:'2026-11-27T13:00:00Z',contas:[],individual:true,link:'https://example.invalid/formulario'};
// Subjects and queue metadata remain unchanged by the 2.0.2 visual update.
const cases:[Purpose,string][]=[
  ['SOLICITACAO_PREENCHIMENTO',''],
  ['LEMBRETE_PREENCHIMENTO','Lembrete | '],
  ['CONFIRMACAO_RESPOSTA','Confirmação de envio | '],
];

for(const [type,prefix] of cases){
  test(`${type}: assunto personalizado preservado`,()=>{
    const mail=renderMail(type,data);
    assert.equal(mail.subject,`${prefix}Radar Comercial | Semana 48 – 23/11 a 27/11/2026 | Pessoa Completa de Teste`);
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

const account=(patch:Partial<MailAccount>):MailAccount=>({categoria:'OPORTUNIDADES',nome_conta:'Conta fictícia',observacao:null,valor_atual_mensal:null,valor_potencial_mensal:null,valor_campanha:null,...patch});
test('2.0.2 templates: identidade, assinatura exata, HTML de e-mail e ausência de recursos externos',()=>{
  for(const type of ['SOLICITACAO_PREENCHIMENTO','LEMBRETE_PREENCHIMENTO','REENVIO_MANUAL','CONFIRMACAO_RESPOSTA']){
    const mail=renderMail(type,{...data,versao:2});
    assert.match(mail.html,/METRÓPOLES \| COMERCIAL/);assert.match(mail.html,/#C8102E/);assert.match(mail.html,/max-width:600px/);assert.match(mail.html,/\[if mso\]/);
    assert.doesNotMatch(mail.html,/<script|<img|<link|@import|display:\s*(grid|flex)/i);
    for(const body of [mail.text,mail.html]){assert.equal(body.split('Daniel Henrique | Equipe Comercial | Metrópoles').length-1,1);assert.match(body,/Atenciosamente,/);assert.match(body,/Mensagem automática · Radar Comercial \| Metrópoles/);}
  }
});
test('2.0.2 templates: solicitação, lembrete e reenvio mantêm finalidade e link autorizado sem transformação',()=>{
  const input={...data,versao:2,nome:'MARIA CECÍLIA DE SOUZA',link:'https://example.invalid/formulario?modo=teste&origem=previa#referencia-ficticia'};
  const request=renderMail('SOLICITACAO_PREENCHIMENTO',input),reminder=renderMail('LEMBRETE_PREENCHIMENTO',input);
  assert.match(request.text,/Olá, Maria Cecília de Souza!/);assert.match(request.text,/Está na hora de atualizar seu Radar Comercial/);
  assert.match(reminder.text,/ainda está pendente/);assert.match(reminder.text,/Prazo de preenchimento:/);
  assert.ok(request.html.includes('href="https://example.invalid/formulario?modo=teste&amp;origem=previa#referencia-ficticia"'));
  assert.ok(request.text.includes(input.link));assert.match(request.html,/Seu link é pessoal e temporário\. Não compartilhe\./);
  assert.deepEqual(renderMail('REENVIO_MANUAL',input),request);
  const general=renderMail('SOLICITACAO_PREENCHIMENTO',{...input,individual:false});assert.match(general.text,/formulário geral não comprova/);assert.doesNotMatch(general.text,/Seu link é pessoal/);
});
test('2.0.2 templates: cinco categorias na ordem do formulário, todos os projetos/anunciantes e observações escapadas',()=>{
  const mail=renderMail('CONFIRMACAO_RESPOSTA',{...data,versao:2,nome:'<script>nome</script>',contas:[account({categoria:'PROJETOS_ESPECIAIS',nome_conta:'Projeto <A>',anunciantes:['Marca & A','"Marca B"'],observacao:'Primeira linha\n<script>alert(1)</script>'}),account({categoria:'PROJETOS_ESPECIAIS',nome_conta:'Projeto B',anunciantes:['Marca C']})]});
  const labels=['OPORTUNIDADES','PROJETOS ESPECIAIS ENVIADOS NESSA SEMANA','CONTAS TRAVADAS','POTENCIAL PARA AUMENTAR O INVESTIMENTO','CONTAS NOVAS QUE ENTRARAM NO RADAR'];
  const positions=labels.map(label=>mail.text.indexOf(label));assert.ok(positions.every((position,index)=>position>=0&&(!index||position>positions[index-1]!)));
  assert.match(mail.html,/Projeto &lt;A&gt;/);assert.match(mail.html,/Marca &amp; A/);assert.match(mail.html,/&quot;Marca B&quot;/);assert.match(mail.html,/Marca C/);assert.match(mail.html,/Primeira linha<br>&lt;script&gt;/);assert.doesNotMatch(mail.html,/<script>/);assert.match(mail.text,/Total de registros enviados: 2/);
});
test('2.0.2 templates: resumo financeiro exato, ausências distintas de zero e modelos históricos separados',()=>{
  const rows=[account({categoria:'POTENCIAL_INVESTIMENTO',modelo_financeiro:2,valor_atual:'0.10',possivel_aumento:'0.20'}),account({categoria:'POTENCIAL_INVESTIMENTO',modelo_financeiro:2,valor_atual:'0.00',possivel_aumento:'0.00'}),account({categoria:'POTENCIAL_INVESTIMENTO',modelo_financeiro:2,valor_atual:null,possivel_aumento:null}),account({categoria:'POTENCIAL_INVESTIMENTO',modelo_financeiro:1,valor_atual_mensal:'100.00',valor_potencial_mensal:'200.00',valor_campanha:'999.00'})];
  const mail=renderMail('CONFIRMACAO_RESPOSTA',{...data,versao:2,contas:rows});
  for(const expected of ['Possível aumento de investimento: R$ 0,20','Investimento total potencial: R$ 0,30','Crescimento potencial: 200,00%','Investimento total potencial: R$ 0,00','Crescimento potencial: Não calculável','Investimento total potencial: Não informado','Incremento mensal estimado: R$ 100,00','Campanha pontual: R$ 999,00','não receita realizada'])assert.ok(mail.text.includes(expected),expected);
  assert.match(mail.html,/#15803D/);
  const absent=renderMail('CONFIRMACAO_RESPOSTA',{...data,contas:[rows[2]!,rows[3]!]});assert.match(absent.text,/Possível aumento de investimento: Não informado/);
  const large=renderMail('CONFIRMACAO_RESPOSTA',{...data,contas:[account({categoria:'POTENCIAL_INVESTIMENTO',modelo_financeiro:2,valor_atual:'99999999999999.99',possivel_aumento:'0.01'})]});assert.match(large.text,/Investimento total potencial: R\$ 100\.000\.000\.000\.000,00/);
});
test('2.0.2 templates: resposta vazia e registros históricos continuam legíveis sem conversão',()=>{
  const empty=renderMail('CONFIRMACAO_RESPOSTA',{...data,versao:2});assert.match(empty.text,/Total de registros enviados: 0/);assert.match(empty.text,/resposta sem registros comerciais/);assert.equal(empty.text.split('Nenhum registro informado.').length-1,5);
  const historical=renderMail('CONFIRMACAO_RESPOSTA',{...data,versao:1,contas:[account({categoria:'POTENCIAL_INVESTIMENTO',valor_atual_mensal:'0.10',valor_potencial_mensal:'0.30',valor_campanha:'100.00'})]});assert.match(historical.text,/Incremento mensal estimado: R\$ 0,20/);assert.match(historical.text,/Modelo histórico/);assert.match(historical.text,/Possível aumento de investimento: Não informado/);
});
