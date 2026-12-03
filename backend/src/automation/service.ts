import type { PoolClient } from 'pg';
import { Temporal } from '@js-temporal/polyfill';
import { defaultSchedule,localInstant } from '../radar/time.js';
import { syncWeeks } from '../radar/service.js';
import { enqueue,reconcileEmailState } from '../email/queue.js';
import { environmentAllowed,type MailConfig } from '../email/config.js';

export async function logTask(db:PoolClient,week:string|null,type:string,key:string,now:Date,count=0,status='CONCLUIDA',error:string|null=null){await db.query(`INSERT INTO automacao_execucoes(semana_id,tipo_tarefa,chave_idempotencia,iniciado_em,concluido_em,status,quantidade_processada,erro_resumido) VALUES($1,$2,$3,$4,$4,$5,$6,$7) ON CONFLICT(chave_idempotencia) DO NOTHING`,[week,type,key,now,status,count,error]);}
export async function initializeWeekAutomation(db:PoolClient,id:string){
  const {rows:[row]}=await db.query(`SELECT s.*,c.horario_lembrete::text FROM semanas_comerciais s CROSS JOIN configuracoes c WHERE s.id=$1 AND c.id=1`,[id]);
  if(!row||row.disparo_em)return;
  const day=Temporal.Instant.from(new Date(row.abertura_em).toISOString()).toZonedDateTimeISO(row.timezone).toPlainDate().toString();
  const reminder=localInstant(`${day}T${row.horario_lembrete}`,row.timezone);
  const valid=new Date(reminder)>=new Date(row.abertura_em)&&new Date(reminder)<new Date(row.encerramento_em);
  await db.query('UPDATE semanas_comerciais SET disparo_em=abertura_em,lembrete_em=$2 WHERE id=$1 AND disparo_em IS NULL',[id,valid?reminder:null]);
}
export async function shiftWeekAutomation(db:PoolClient,id:string,oldStart:Date|string,newStart:Date|string,end:Date|string){
  const shift=new Date(newStart).getTime()-new Date(oldStart).getTime();
  await db.query(`UPDATE semanas_comerciais SET disparo_em=LEAST($3::timestamptz,COALESCE(disparo_em,$2::timestamptz)+$4*interval '1 millisecond'),
    lembrete_em=CASE WHEN lembrete_em+$4*interval '1 millisecond'<$3::timestamptz THEN lembrete_em+$4*interval '1 millisecond' ELSE NULL END WHERE id=$1`,[id,oldStart,end,shift]);
  await db.query(`UPDATE emails_fila q SET agendado_em=CASE WHEN q.finalidade='LEMBRETE_PREENCHIMENTO' THEN COALESCE(s.lembrete_em,s.encerramento_em) ELSE s.disparo_em END,
    proxima_tentativa_em=CASE WHEN q.finalidade='LEMBRETE_PREENCHIMENTO' THEN COALESCE(s.lembrete_em,s.encerramento_em) ELSE s.disparo_em END FROM semanas_comerciais s
    WHERE q.semana_id=s.id AND s.id=$1 AND q.origem='AUTOMATICA' AND q.finalidade IN ('SOLICITACAO_PREENCHIMENTO','LEMBRETE_PREENCHIMENTO') AND q.status IN ('PENDENTE','FALHA_TEMPORARIA')`,[id]);
  await db.query('UPDATE autorizacoes_formulario SET expira_em=LEAST(expira_em,$2::timestamptz) WHERE semana_id=$1 AND revogado_em IS NULL AND utilizado_em IS NULL',[id,end]);
}
export async function recoverQueue(db:PoolClient,now:Date){
  const abandoned=await db.query(`UPDATE emails_fila SET status=CASE WHEN envio_iniciado_em IS NULL THEN 'PENDENTE' ELSE 'ENVIO_INDETERMINADO' END,
    ultimo_erro=CASE WHEN envio_iniciado_em IS NULL THEN 'Tarefa recuperada antes do envio.' ELSE 'Processo interrompido após início do envio. Requer reconciliação.' END,
    segredo_temporario=CASE WHEN envio_iniciado_em IS NULL THEN segredo_temporario ELSE NULL END,bloqueado_em=NULL,bloqueado_por=NULL,atualizado_em=$1
    WHERE status='PROCESSANDO' AND bloqueado_em<$1::timestamptz-interval '5 minutes' RETURNING id`,[now]);
  if(abandoned.rowCount)await logTask(db,null,'RECUPERACAO',`recuperacao:${now.toISOString()}`,now,abandoned.rowCount);
  await reconcileEmailState(db,now);
}
export async function automationCycle(db:PoolClient,config:MailConfig,now:Date){
  const operational=(await db.query('SELECT * FROM automacao_config WHERE id=1')).rows[0];
  await recoverQueue(db,now);
  await db.query("UPDATE automacao_estado SET ultimo_ciclo_em=$1,proximo_ciclo_em=$1::timestamptz+interval '1 minute' WHERE id=1",[now]);
  await db.query("UPDATE semanas_comerciais SET status='ENCERRADA' WHERE status IN ('ABERTA','PROGRAMADA') AND encerramento_em<=$1",[now]);
  await reconcileEmailState(db,now);
  if(!operational.habilitada||!config.automationEnabled||!environmentAllowed(config))return {executada:false,motivo:'Automação desativada ou ambiente não autorizado.'};
  const scheduleConfig=(await db.query('SELECT dia_envio,horario_envio::text,horario_lembrete::text,horario_encerramento::text,timezone FROM configuracoes WHERE id=1')).rows[0];
  if(!scheduleConfig) return {executada:false,motivo:'Configure os horários da coleta.'};
  const today=Temporal.Instant.from(now.toISOString()).toZonedDateTimeISO(scheduleConfig.timezone).toPlainDate();
  for(const reference of [today,today.add({weeks:1})]){
    const planned=defaultSchedule(reference.toString(),scheduleConfig);if(new Date(planned.encerramento_em)<=now)continue;
    const exists=await db.query('SELECT id FROM semanas_comerciais WHERE ano_iso=$1 AND semana_iso=$2',[planned.ano_iso,planned.semana_iso]);if(exists.rowCount)continue;
    const overlap=await db.query("SELECT id FROM semanas_comerciais WHERE status IN ('ABERTA','PROGRAMADA') AND abertura_em<$2 AND encerramento_em>$1",[planned.abertura_em,planned.encerramento_em]);
    if(overlap.rowCount){await logTask(db,null,'CRIACAO_SEMANA',`conflito:${planned.ano_iso}:${planned.semana_iso}`,now,0,'IGNORADA','Programação manual sobreposta preservada.');continue;}
    const inserted=await db.query(`INSERT INTO semanas_comerciais(ano_iso,semana_iso,data_inicio,data_fim,abertura_em,encerramento_em,timezone,origem,lembrete_habilitado) VALUES($1,$2,$3,$4,$5,$6,$7,'AUTOMATICA',$8) ON CONFLICT(ano_iso,semana_iso) DO NOTHING RETURNING id`,[planned.ano_iso,planned.semana_iso,planned.data_inicio,planned.data_fim,planned.abertura_em,planned.encerramento_em,planned.timezone,operational.lembrete_habilitado]);
    if(inserted.rows[0]){await initializeWeekAutomation(db,inserted.rows[0].id);await logTask(db,inserted.rows[0].id,'CRIACAO_SEMANA',`criacao:${inserted.rows[0].id}`,now,1);}
  }
  await syncWeeks(db,now,true);
  const weeks=(await db.query("SELECT * FROM semanas_comerciais WHERE status='ABERTA' AND NOT suspensa AND abertura_em<=$1 AND encerramento_em>$1",[now])).rows;
  let queued=0;
  for(const week of weeks){
    await initializeWeekAutomation(db,week.id);const actual=(await db.query('SELECT * FROM semanas_comerciais WHERE id=$1',[week.id])).rows[0];
    await logTask(db,week.id,'ABERTURA_COLETA',`abertura:${week.id}`,now,1);
    const reminder=operational.lembrete_habilitado&&actual.lembrete_habilitado&&actual.lembrete_em&&new Date(actual.lembrete_em)<=now;
    if(new Date(actual.disparo_em)>now&&!reminder)continue;
    if(reminder)await db.query(`UPDATE emails_fila SET status='CANCELADO',segredo_temporario=NULL,ultimo_erro='Substituída pelo lembrete na recuperação.',atualizado_em=$2 WHERE semana_id=$1 AND finalidade='SOLICITACAO_PREENCHIMENTO' AND origem='AUTOMATICA' AND status IN ('PENDENTE','FALHA_TEMPORARIA')`,[week.id,now]);
    const participants=(await db.query(`SELECT p.id FROM participantes_semana p JOIN executivos e ON e.id=p.executivo_id WHERE p.semana_id=$1 AND NOT p.dispensado AND NOT p.envio_bloqueado AND e.ativo AND NOT EXISTS(SELECT 1 FROM respostas_semanais r WHERE r.participante_id=p.id)`,[week.id])).rows;
    let count=0;for(const participant of participants){const purpose=reminder?'LEMBRETE_PREENCHIMENTO':'SOLICITACAO_PREENCHIMENTO';if(!reminder&&(await db.query("SELECT 1 FROM emails_fila WHERE participante_id=$1 AND semana_id=$2 AND finalidade='SOLICITACAO_PREENCHIMENTO' AND status IN ('ENVIADO','ENVIO_INDETERMINADO','PROCESSANDO','PENDENTE','FALHA_TEMPORARIA')",[participant.id,week.id])).rowCount)continue;const id=await enqueue(db,{semana:week.id,participante:participant.id,finalidade:purpose,chave:`${purpose}:${week.id}:${participant.id}`,quando:now});if(id){count++;queued++;}}
    await logTask(db,week.id,reminder?'LEMBRETE':'DISPARO_INICIAL',`${reminder?'lembrete':'disparo'}:${week.id}`,now,count);
  }
  const closed=(await db.query("SELECT id FROM semanas_comerciais WHERE status='ENCERRADA' AND encerramento_em<=$1 AND encerramento_em>$1::timestamptz-interval '8 days'",[now])).rows;
  for(const week of closed)await logTask(db,week.id,'ENCERRAMENTO',`encerramento:${week.id}`,now,1);
  await db.query("UPDATE automacao_estado SET ultimo_ciclo_em=$1,proximo_ciclo_em=$1::timestamptz+interval '1 minute',ultimo_erro=NULL WHERE id=1",[now]);
  return {executada:true,enfileiradas:queued};
}
