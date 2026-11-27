import type { PoolClient } from 'pg';
import { subject } from './templates.js';
export const pendingStatuses=['PENDENTE','FALHA_TEMPORARIA'];
export type Purpose='SOLICITACAO_PREENCHIMENTO'|'LEMBRETE_PREENCHIMENTO'|'CONFIRMACAO_RESPOSTA'|'TESTE_SMTP';
export async function enqueue(db:PoolClient,input:{semana:string;participante:string;finalidade:Purpose;chave:string;quando:Date;resposta?:string;usuario?:string;motivo?:string}) {
  const row=(await db.query(`SELECT p.nome_snapshot,p.email_snapshot,c.email_base_cc,s.semana_iso,to_char(s.data_inicio,'YYYY-MM-DD') AS inicio,to_char(s.data_fim,'YYYY-MM-DD') AS fim FROM participantes_semana p JOIN semanas_comerciais s ON s.id=p.semana_id CROSS JOIN configuracoes c WHERE p.id=$1 AND p.semana_id=$2 AND c.id=1`,[input.participante,input.semana])).rows[0];
  if(!row)throw new Error('Configuração de confirmação indisponível.');
  const ids=input.resposta?(await db.query('SELECT id FROM contas_radar WHERE resposta_id=$1 AND removida_em IS NULL ORDER BY ordem,id',[input.resposta])).rows.map(row=>row.id):[];
  const result=await db.query(`INSERT INTO emails_fila(semana_id,participante_id,resposta_id,tipo,finalidade,origem,destinatario,copia,assunto,contas_ids,agendado_em,proxima_tentativa_em,chave_idempotencia,usuario_id,motivo)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11,$12,$13,$14) ON CONFLICT(chave_idempotencia) DO NOTHING RETURNING id`,[input.semana,input.participante,input.resposta??null,input.usuario?'REENVIO_MANUAL':input.finalidade,input.finalidade,input.usuario?'MANUAL':'AUTOMATICA',row.email_snapshot,row.email_base_cc,subject(input.finalidade,{nome:row.nome_snapshot,semana:row.semana_iso,inicio:row.inicio,fim:row.fim}),ids,input.quando,input.chave,input.usuario??null,input.motivo??null]);
  return result.rows[0]?.id as string|undefined;
}
export async function queueConfirmation(db:PoolClient,week:string,participant:string,response:string,now:Date){return enqueue(db,{semana:week,participante:participant,resposta:response,finalidade:'CONFIRMACAO_RESPOSTA',chave:`confirmacao:${response}`,quando:now});}
export async function reconcileEmailState(db:PoolClient,now:Date){
  await db.query(`UPDATE autorizacoes_formulario a SET revogado_em=$1,motivo_revogacao='PRAZO_OU_ELEGIBILIDADE' FROM participantes_semana p JOIN semanas_comerciais s ON s.id=p.semana_id JOIN executivos e ON e.id=p.executivo_id
    WHERE a.participante_id=p.id AND a.revogado_em IS NULL AND a.utilizado_em IS NULL AND (a.expira_em<=$1 OR s.status IN ('ENCERRADA','CANCELADA') OR s.suspensa OR p.dispensado OR p.envio_bloqueado OR NOT e.ativo OR EXISTS(SELECT 1 FROM respostas_semanais r WHERE r.participante_id=p.id))`,[now]);
  await db.query(`UPDATE emails_fila q SET status='CANCELADO',segredo_temporario=NULL,ultimo_erro='Prazo ou elegibilidade alterados.',atualizado_em=$1 FROM participantes_semana p JOIN semanas_comerciais s ON s.id=p.semana_id JOIN executivos e ON e.id=p.executivo_id
    WHERE q.participante_id=p.id AND q.status=ANY($2::text[]) AND (p.envio_bloqueado OR NOT e.ativo OR (q.finalidade IN ('SOLICITACAO_PREENCHIMENTO','LEMBRETE_PREENCHIMENTO') AND (p.dispensado OR s.suspensa OR s.status IN ('ENCERRADA','CANCELADA') OR s.encerramento_em<=$1 OR EXISTS(SELECT 1 FROM respostas_semanais r WHERE r.participante_id=p.id))))`,[now,pendingStatuses]);
  await db.query(`UPDATE emails_fila SET segredo_temporario=NULL WHERE segredo_temporario IS NOT NULL AND (status IN ('ENVIADO','FALHA_DEFINITIVA','ENVIO_INDETERMINADO','CANCELADO') OR autorizacao_id IN (SELECT id FROM autorizacoes_formulario WHERE expira_em<=$1 OR revogado_em IS NOT NULL OR utilizado_em IS NOT NULL))`,[now]);
  // Only temporary content references are retired; audit/history rows are never deleted.
  await db.query(`UPDATE emails_fila SET contas_ids='{}' WHERE cardinality(contas_ids)>0 AND status IN ('ENVIADO','CANCELADO','FALHA_DEFINITIVA') AND atualizado_em<$1::timestamptz-interval '30 days'`,[now]);
}
