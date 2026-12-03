import { randomUUID } from 'node:crypto';
import type { FastifyInstance,FastifyRequest } from 'fastify';
import type { Pool,PoolClient } from 'pg';
import { z } from 'zod';
import { transaction } from '../security.js';
import { HttpError } from '../validation.js';
import { publicMailConfig,mailReady,environmentAllowed } from '../email/config.js';
import { enqueue,reconcileEmailState } from '../email/queue.js';
import { audit,must,weekById,checkInterval,syncWeeks } from '../radar/service.js';
import { localDateTime } from '../radar/validation.js';
import { localInstant } from '../radar/time.js';
import { initializeWeekAutomation } from './service.js';
import type { AutomationRuntime } from './runtime.js';

const id=(request:FastifyRequest)=>z.object({id:z.string().uuid()}).parse(request.params).id;
const confirmation=z.object({confirmar:z.literal(true),motivo:z.string().trim().min(5).max(500)}).strict();
const safeColumns='q.id,q.semana_id,q.participante_id,q.resposta_id,q.tipo,q.finalidade,q.origem,q.destinatario,q.copia,q.assunto,q.status,q.agendado_em,q.proxima_tentativa_em,q.quantidade_tentativas,q.maximo_tentativas,q.enviado_em,q.message_id,q.ultimo_erro,q.motivo,q.usuario_id,q.criado_em,q.atualizado_em';
export async function registerAutomation(app:FastifyInstance,pool:Pool,admin:(request:FastifyRequest)=>Promise<void>,runtime:AutomationRuntime){
  const options={preHandler:admin};const config=runtime.config;
  const run=<T>(request:FastifyRequest,fn:(db:PoolClient)=>Promise<T>)=>transaction(pool,fn,request);
  app.get('/automacao',options,request=>run(request,async db=>({configuracao:(await db.query('SELECT * FROM automacao_config WHERE id=1')).rows[0],estado:(await db.query('SELECT e.*,(SELECT max(atualizado_em) FROM emails_fila WHERE quantidade_tentativas>0) AS ultimo_processamento_em,(SELECT min(proxima_tentativa_em) FROM emails_fila WHERE status IN (\'PENDENTE\',\'FALHA_TEMPORARIA\')) AS proxima_mensagem_em FROM automacao_estado e WHERE id=1')).rows[0],smtp:publicMailConfig(config),fila:(await db.query('SELECT status,count(*)::int AS total FROM emails_fila GROUP BY status')).rows,enviados:(await db.query("SELECT finalidade,count(*)::int AS total FROM emails_fila WHERE status='ENVIADO' GROUP BY finalidade")).rows,participantes:Number((await db.query("SELECT count(*) FROM participantes_semana p JOIN semanas_comerciais s ON s.id=p.semana_id WHERE s.status='ABERTA' AND NOT p.dispensado")).rows[0].count),proximas:(await db.query("SELECT id,ano_iso,semana_iso,status,abertura_em,disparo_em,lembrete_em,encerramento_em,suspensa FROM semanas_comerciais WHERE status IN ('PROGRAMADA','ABERTA') ORDER BY abertura_em LIMIT 10")).rows})));
  app.patch('/automacao/configuracao',options,request=>run(request,async db=>{
    const input=z.object({habilitada:z.boolean(),lembrete_habilitado:z.boolean(),modo_formulario:z.enum(['GERAL','INDIVIDUAL']),confirmar:z.literal(true),motivo:z.string().trim().min(5).max(500)}).strict().parse(request.body);
    if(input.habilitada&&(!config.automationEnabled||!environmentAllowed(config)))throw new HttpError(409,'A automação não está autorizada pelas variáveis do ambiente.');
    if(input.modo_formulario==='INDIVIDUAL'&&(!config.individualAllowed||!config.key))throw new HttpError(409,'Links individuais ainda não estão autorizados e configurados no ambiente.');
    const before=(await db.query('SELECT * FROM automacao_config WHERE id=1')).rows[0];
    const after=(await db.query('UPDATE automacao_config SET habilitada=$1,lembrete_habilitado=$2,modo_formulario=$3,updated_at=$4 WHERE id=1 RETURNING *',[input.habilitada,input.lembrete_habilitado,input.modo_formulario,runtime.clock()])).rows[0];
    if(before.modo_formulario!==after.modo_formulario){await db.query("UPDATE autorizacoes_formulario SET revogado_em=$1,motivo_revogacao='MODO_ALTERADO' WHERE utilizado_em IS NULL AND revogado_em IS NULL",[runtime.clock()]);await db.query('UPDATE emails_fila SET segredo_temporario=NULL WHERE segredo_temporario IS NOT NULL');}
    await audit(db,request.usuario!.id,null,'CONFIGURAR_AUTOMACAO',before,{...after,motivo:input.motivo});return after;
  }));
  app.post('/automacao/executar',options,async request=>{const input=confirmation.parse(request.body);await run(request,db=>audit(db,request.usuario!.id,null,'SOLICITAR_CICLO',null,input));return runtime.tick();});
  app.get('/automacao/execucoes',options,request=>run(request,async db=>{
    const {pagina}=z.object({pagina:z.coerce.number().int().min(1).max(100000).default(1)}).parse(request.query);
    return {pagina,total:Number((await db.query('SELECT count(*) FROM automacao_execucoes')).rows[0].count),itens:(await db.query('SELECT id,semana_id,tipo_tarefa,agendado_em,iniciado_em,concluido_em,status,quantidade_processada,quantidade_ignorada,quantidade_falhas,erro_resumido FROM automacao_execucoes ORDER BY criado_em DESC,id LIMIT 25 OFFSET $1',[(pagina-1)*25])).rows};
  }));
  app.get('/smtp/configuracao',options,()=>publicMailConfig(config));
  app.post('/smtp/verificar',options,async request=>{
    const input=confirmation.parse(request.body);if(!mailReady(config))throw new HttpError(409,'SMTP indisponível neste ambiente.');
    await run(request,db=>audit(db,request.usuario!.id,null,'VERIFICAR_SMTP',null,input));
    try{await runtime.transport.verify();}catch{throw new HttpError(503,'Não foi possível verificar a conexão SMTP. Confira as configurações no servidor.');}
    await run(request,async db=>{await db.query('UPDATE automacao_config SET bloqueio_smtp=false WHERE id=1');await audit(db,request.usuario!.id,null,'SMTP_VERIFICADO',null,{sucesso:true});});return {mensagem:'Conexão SMTP verificada. Nenhuma mensagem enviada.'};
  });
  app.post('/smtp/testar',options,request=>run(request,async db=>{
    const input=confirmation.parse(request.body);if(!mailReady(config)||!config.testRecipients.length)throw new HttpError(409,'Configure destinatários de teste autorizados e SMTP válido.');
    const result=(await db.query("INSERT INTO emails_fila(tipo,finalidade,origem,destinatario,assunto,agendado_em,proxima_tentativa_em,chave_idempotencia,usuario_id,motivo) VALUES('TESTE_SMTP','TESTE_SMTP','MANUAL',$1,'TESTE | Radar Comercial',$2,$2,$3,$4,$5) RETURNING id",[config.testRecipients.join(','),runtime.clock(),`teste:${randomUUID()}`,request.usuario!.id,input.motivo])).rows[0];
    await audit(db,request.usuario!.id,null,'TESTAR_SMTP',null,{id:result.id,...input});return result;
  }));
  app.get('/emails',options,request=>run(request,async db=>{
    const filter=z.object({pagina:z.coerce.number().int().min(1).max(100000).default(1),status:z.enum(['PENDENTE','PROCESSANDO','ENVIADO','FALHA_TEMPORARIA','FALHA_DEFINITIVA','ENVIO_INDETERMINADO','CANCELADO']).optional(),tipo:z.enum(['SOLICITACAO_PREENCHIMENTO','LEMBRETE_PREENCHIMENTO','CONFIRMACAO_RESPOSTA','REENVIO_MANUAL','TESTE_SMTP']).optional(),semana_id:z.string().uuid().optional(),ano:z.coerce.number().int().min(2000).max(9999).optional(),executivo_id:z.string().uuid().optional(),origem:z.enum(['AUTOMATICA','MANUAL']).optional(),inicio:z.string().date().optional(),fim:z.string().date().optional(),busca:z.string().max(160).default('')}).parse(request.query);
    const where='WHERE ($1::text IS NULL OR q.status=$1) AND ($2::text IS NULL OR q.tipo=$2) AND ($3::uuid IS NULL OR q.semana_id=$3) AND (q.destinatario ILIKE $4 OR p.nome_snapshot ILIKE $4) AND ($5::int IS NULL OR s.ano_iso=$5) AND ($6::uuid IS NULL OR p.executivo_id=$6) AND ($7::text IS NULL OR q.origem=$7) AND ($8::date IS NULL OR q.criado_em>=($8::date::timestamp AT TIME ZONE \'America/Sao_Paulo\')) AND ($9::date IS NULL OR q.criado_em<(($9::date+1)::timestamp AT TIME ZONE \'America/Sao_Paulo\'))';const values=[filter.status??null,filter.tipo??null,filter.semana_id??null,`%${filter.busca}%`,filter.ano??null,filter.executivo_id??null,filter.origem??null,filter.inicio??null,filter.fim??null];
    const from='FROM emails_fila q LEFT JOIN participantes_semana p ON p.id=q.participante_id LEFT JOIN semanas_comerciais s ON s.id=q.semana_id';
    return {pagina:filter.pagina,indicadores:(await db.query(`SELECT q.status,count(*)::int AS total ${from} ${where} GROUP BY q.status`,values)).rows,total:Number((await db.query(`SELECT count(*) ${from} ${where}`,values)).rows[0].count),itens:(await db.query(`SELECT ${safeColumns},p.nome_snapshot,s.ano_iso,s.semana_iso ${from} ${where} ORDER BY q.criado_em DESC,q.id LIMIT 25 OFFSET $10`,[...values,(filter.pagina-1)*25])).rows};
  }));
  app.get('/emails/:id',options,request=>run(request,async db=>must((await db.query(`SELECT ${safeColumns},p.nome_snapshot,s.ano_iso,s.semana_iso FROM emails_fila q LEFT JOIN participantes_semana p ON p.id=q.participante_id LEFT JOIN semanas_comerciais s ON s.id=q.semana_id WHERE q.id=$1`,[id(request)])).rows[0])));
  app.post('/emails/:id/cancelar',options,request=>run(request,async db=>{
    const input=confirmation.parse(request.body);const result=await db.query("UPDATE emails_fila SET status='CANCELADO',segredo_temporario=NULL,atualizado_em=$2 WHERE id=$1 AND status IN ('PENDENTE','FALHA_TEMPORARIA') RETURNING id,semana_id",[id(request),runtime.clock()]);if(!result.rows[0])throw new HttpError(409,'Somente tarefas pendentes podem ser canceladas.');await audit(db,request.usuario!.id,result.rows[0].semana_id,'CANCELAR_EMAIL',null,{...input,id:id(request)});return {cancelado:true};
  }));
  app.post('/emails/:id/reprocessar',options,request=>run(request,async db=>{
    const input=confirmation.extend({reconciliado:z.boolean().optional()}).parse(request.body);const old=must((await db.query('SELECT * FROM emails_fila WHERE id=$1',[id(request)])).rows[0]);
    if(!['FALHA_TEMPORARIA','FALHA_DEFINITIVA','ENVIO_INDETERMINADO'].includes(old.status)||!old.participante_id)throw new HttpError(409,'Esta tarefa não pode ser reprocessada.');
    if(old.status==='ENVIO_INDETERMINADO'&&!input.reconciliado)throw new HttpError(409,'Confirme a reconciliação com o provedor e o risco de duplicidade.');
    if(old.finalidade==='CONFIRMACAO_RESPOSTA'&&old.status==='FALHA_DEFINITIVA'&&new Date(old.atualizado_em).getTime()<runtime.clock().getTime()-30*86400000)throw new HttpError(409,'O prazo do conteúdo original terminou. Solicite a confirmação da resposta atual pelo participante.');
    await eligible(db,old.participante_id,old.finalidade,runtime.clock());
    if(old.finalidade==='SOLICITACAO_PREENCHIMENTO'&&(await db.query("SELECT 1 FROM emails_fila WHERE participante_id=$1 AND finalidade=$2 AND status='PROCESSANDO'",[old.participante_id,old.finalidade])).rowCount)throw new HttpError(409,'Aguarde a solicitação inicial em processamento antes de autorizar outro envio.');
    const next=await enqueue(db,{semana:old.semana_id,participante:old.participante_id,resposta:old.resposta_id??undefined,finalidade:old.finalidade,chave:`reprocessar:${old.id}`,quando:runtime.clock(),usuario:request.usuario!.id,motivo:input.motivo});
    if(!next)throw new HttpError(409,'Já existe um reprocessamento desta tarefa.');
    if(old.finalidade==='CONFIRMACAO_RESPOSTA')await db.query('UPDATE emails_fila SET contas_ids=$2 WHERE id=$1',[next,old.contas_ids]);
    await db.query("UPDATE emails_fila SET status=CASE WHEN status='FALHA_TEMPORARIA' THEN 'CANCELADO' ELSE status END,segredo_temporario=NULL WHERE id=$1",[old.id]);
    await audit(db,request.usuario!.id,old.semana_id,'REPROCESSAR_EMAIL',null,{anterior:old.id,nova:next,...input});return {id:next};
  }));
  app.get('/participantes/:id/email',options,request=>run(request,async db=>must((await db.query(`SELECT p.id,p.semana_id,p.nome_snapshot,p.email_snapshot AS destinatario,c.email_base_cc AS copia,p.envio_bloqueado,p.dispensado,s.ano_iso,s.semana_iso,s.status,s.suspensa,r.id AS resposta_id FROM participantes_semana p JOIN semanas_comerciais s ON s.id=p.semana_id CROSS JOIN configuracoes c LEFT JOIN respostas_semanais r ON r.participante_id=p.id WHERE p.id=$1 AND c.id=1`,[id(request)])).rows[0])));
  app.post('/participantes/:id/email',options,request=>run(request,async db=>{
    const input=confirmation.extend({finalidade:z.enum(['SOLICITACAO_PREENCHIMENTO','LEMBRETE_PREENCHIMENTO','CONFIRMACAO_RESPOSTA']),solicitacao_id:z.string().uuid()}).parse(request.body);const participant=await eligible(db,id(request),input.finalidade,runtime.clock());
    if(input.finalidade==='SOLICITACAO_PREENCHIMENTO')await db.query("UPDATE emails_fila SET status='CANCELADO',segredo_temporario=NULL,ultimo_erro='Substituída por solicitação manual autorizada.',atualizado_em=$2 WHERE participante_id=$1 AND finalidade='SOLICITACAO_PREENCHIMENTO' AND origem='AUTOMATICA' AND status IN ('PENDENTE','FALHA_TEMPORARIA')",[participant.id,runtime.clock()]);
    const pending=await db.query("SELECT id FROM emails_fila WHERE participante_id=$1 AND finalidade=$2 AND status IN ('PENDENTE','FALHA_TEMPORARIA','PROCESSANDO')",[participant.id,input.finalidade]);if(pending.rowCount)throw new HttpError(409,'Já existe uma mensagem deste tipo aguardando processamento.');
    const queued=await enqueue(db,{semana:participant.semana_id,participante:participant.id,resposta:input.finalidade==='CONFIRMACAO_RESPOSTA'?participant.resposta:undefined,finalidade:input.finalidade,chave:`manual:${input.solicitacao_id}`,quando:runtime.clock(),usuario:request.usuario!.id,motivo:input.motivo});if(!queued)throw new HttpError(409,'Esta solicitação já foi registrada.');
    await audit(db,request.usuario!.id,participant.semana_id,'REENVIAR_EMAIL',null,{id:queued,...input});return {id:queued};
  }));
  app.patch('/participantes/:id/email',options,request=>run(request,async db=>{
    const input=confirmation.extend({bloqueado:z.boolean()}).parse(request.body);const participant=must((await db.query('UPDATE participantes_semana SET envio_bloqueado=$2 WHERE id=$1 RETURNING id,semana_id',[id(request),input.bloqueado])).rows[0]);await reconcileEmailState(db,runtime.clock());await audit(db,request.usuario!.id,participant.semana_id,'BLOQUEIO_EMAIL',null,{participante_id:participant.id,...input});return participant;
  }));
  app.patch('/semanas/:id/automacao',options,request=>run(request,async db=>{
    const input=confirmation.extend({abertura_local:localDateTime,disparo_local:localDateTime,lembrete_local:localDateTime.nullable(),encerramento_local:localDateTime,suspensa:z.boolean(),lembrete_habilitado:z.boolean()}).parse(request.body);const before=await weekById(db,id(request));
    if(!['PROGRAMADA','ABERTA'].includes(before.status))throw new HttpError(409,'Altere somente uma coleta programada ou aberta.');
    const start=localInstant(input.abertura_local,before.timezone),dispatch=localInstant(input.disparo_local,before.timezone),end=localInstant(input.encerramento_local,before.timezone),reminder=input.lembrete_local?localInstant(input.lembrete_local,before.timezone):null;
    if(new Date(dispatch)<new Date(start)||new Date(dispatch)>=new Date(end)||(reminder&&(new Date(reminder)<new Date(dispatch)||new Date(reminder)>=new Date(end)))||(input.lembrete_habilitado&&!reminder))throw new HttpError(400,'Revise a ordem dos horários: abertura, disparo, lembrete e encerramento.');
    if(before.status==='ABERTA'&&new Date(start)>runtime.clock())throw new HttpError(409,'Uma coleta aberta não pode retornar ao estado programado.');
    await checkInterval(db,start,end,before.id);
    await db.query('UPDATE semanas_comerciais SET abertura_em=$2,disparo_em=$3,lembrete_em=$4,encerramento_em=$5,suspensa=$6,lembrete_habilitado=$7 WHERE id=$1',[before.id,start,dispatch,reminder,end,input.suspensa,input.lembrete_habilitado]);
    await db.query("UPDATE autorizacoes_formulario SET expira_em=LEAST(expira_em,$2::timestamptz) WHERE semana_id=$1 AND revogado_em IS NULL AND utilizado_em IS NULL",[before.id,end]);
    await db.query("UPDATE emails_fila SET agendado_em=CASE WHEN finalidade='LEMBRETE_PREENCHIMENTO' THEN COALESCE($3::timestamptz,$2::timestamptz) ELSE $2::timestamptz END,proxima_tentativa_em=CASE WHEN finalidade='LEMBRETE_PREENCHIMENTO' THEN COALESCE($3::timestamptz,$2::timestamptz) ELSE $2::timestamptz END WHERE semana_id=$1 AND origem='AUTOMATICA' AND finalidade IN ('SOLICITACAO_PREENCHIMENTO','LEMBRETE_PREENCHIMENTO') AND status IN ('PENDENTE','FALHA_TEMPORARIA')",[before.id,dispatch,reminder]);
    if(!input.lembrete_habilitado)await db.query("UPDATE emails_fila SET status='CANCELADO',segredo_temporario=NULL WHERE semana_id=$1 AND finalidade='LEMBRETE_PREENCHIMENTO' AND origem='AUTOMATICA' AND status IN ('PENDENTE','FALHA_TEMPORARIA')",[before.id]);
    await initializeWeekAutomation(db,before.id);await syncWeeks(db,runtime.clock());await reconcileEmailState(db,runtime.clock());const after=await weekById(db,before.id);await audit(db,request.usuario!.id,before.id,'EXCECAO_AUTOMACAO',before,{...after,motivo:input.motivo});return after;
  }));
}
async function eligible(db:PoolClient,id:string,purpose:string,now:Date){
  const row=must((await db.query(`SELECT p.*,e.ativo,s.status,s.suspensa,s.abertura_em,s.encerramento_em,r.id AS resposta FROM participantes_semana p JOIN executivos e ON e.id=p.executivo_id JOIN semanas_comerciais s ON s.id=p.semana_id LEFT JOIN respostas_semanais r ON r.participante_id=p.id WHERE p.id=$1`,[id])).rows[0]);
  if(!row.ativo||row.envio_bloqueado||(purpose==='CONFIRMACAO_RESPOSTA'?!row.resposta:row.dispensado||row.suspensa||row.status!=='ABERTA'||row.resposta||new Date(row.abertura_em)>now||new Date(row.encerramento_em)<=now))throw new HttpError(409,'Participante ou coleta não elegível para esta mensagem.');return row;
}
