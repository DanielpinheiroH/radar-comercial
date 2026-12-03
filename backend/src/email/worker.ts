import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { transaction } from '../security.js';
import { issueAuthorization, authorizedParticipant } from '../radar/authorization.js';
import { mailReady, type MailConfig } from './config.js';
import { encryptToken, decryptToken } from './crypto.js';
import { renderMail, type MailAccount } from './templates.js';
import { classifyMailError, type MailTransport, type OutgoingMail } from './transport.js';

export async function canSend(db:PoolClient,config:MailConfig,test=false){
  if(!mailReady(config))return false;
  if(config.mode==='test'&&!(await db.query("SELECT current_database() LIKE '%\\_test' ESCAPE '\\' AS isolated")).rows[0].isolated)return false;
  const settings=(await db.query('SELECT * FROM automacao_config WHERE id=1')).rows[0];
  return !settings.bloqueio_smtp&&(test||config.automationEnabled&&settings.habilitada);
}
// A committed lease precedes rendering/SMTP. A started lease is never automatically retried after a crash.
export type ProcessingResult=false|'sent'|'deferred'|'cancelled'|'failed';
export async function processOne(pool:Pool,config:MailConfig,transport:MailTransport,now=new Date(),visited?:Set<string>):Promise<ProcessingResult>{
  let outcome:ProcessingResult='deferred';
  const owner=randomUUID();
  const claimed=await transaction(pool,async db=>{
    if(!await canSend(db,config,true))return null;
    const operational=await canSend(db,config);
    const row=(await db.query(`SELECT q.id FROM emails_fila q WHERE NOT(q.id=ANY($3::uuid[])) AND q.status IN ('PENDENTE','FALHA_TEMPORARIA') AND q.quantidade_tentativas<q.maximo_tentativas AND q.proxima_tentativa_em<=$1 AND q.agendado_em<=$1 AND ($2 OR q.finalidade='TESTE_SMTP')
      AND (q.finalidade<>'SOLICITACAO_PREENCHIMENTO' OR NOT EXISTS (
        SELECT 1 FROM emails_fila other WHERE other.participante_id=q.participante_id AND other.semana_id=q.semana_id
        AND other.finalidade=q.finalidade AND other.id<>q.id
        AND (other.status='PROCESSANDO' OR (q.origem='AUTOMATICA' AND other.origem='MANUAL' AND other.status IN ('PENDENTE','FALHA_TEMPORARIA')))))
      ORDER BY q.prioridade,q.proxima_tentativa_em,q.id FOR UPDATE OF q SKIP LOCKED LIMIT 1`,[now,operational,[...(visited??[])]] )).rows[0];
    if(!row)return null;
    await db.query("UPDATE emails_fila SET status='PROCESSANDO',bloqueado_em=$2,bloqueado_por=$3,envio_iniciado_em=NULL,atualizado_em=$2 WHERE id=$1",[row.id,now,owner]);return row.id as string;
  });
  if(!claimed)return false;
  visited?.add(claimed);
  let outgoing:OutgoingMail|null=null;
  try{
    outgoing=await transaction(pool,async db=>{
      const q=(await db.query("SELECT * FROM emails_fila WHERE id=$1 AND bloqueado_por=$2 AND status='PROCESSANDO' FOR UPDATE",[claimed,owner])).rows[0];if(!q)return null;
      const defer=async(until?:Date)=>{const next=new Date(Math.max(now.getTime()+60000,until?.getTime()??0));await db.query("UPDATE emails_fila SET status='PENDENTE',proxima_tentativa_em=$2,bloqueado_por=NULL,bloqueado_em=NULL,atualizado_em=$3 WHERE id=$1",[claimed,next,now]);return null;};
      const cancel=async(reason='Prazo ou elegibilidade alterados.')=>{outcome='cancelled';await db.query("UPDATE emails_fila SET status='CANCELADO',segredo_temporario=NULL,bloqueado_por=NULL,bloqueado_em=NULL,ultimo_erro=$3,atualizado_em=$2 WHERE id=$1",[claimed,now,reason]);return null;};
      if(!await canSend(db,config,q.finalidade==='TESTE_SMTP'))return defer();
      let rendered={subject:'TESTE | Radar Comercial',html:'<p>Teste fictício de configuração SMTP. Nenhum dado comercial.</p>',text:'Teste fictício de configuração SMTP. Nenhum dado comercial.'};
      if(q.finalidade!=='TESTE_SMTP'){
        const p=(await db.query(`SELECT p.*,e.ativo,s.status,s.suspensa,s.abertura_em,s.disparo_em,s.lembrete_em,s.lembrete_habilitado,s.encerramento_em,s.timezone,s.semana_iso,s.ano_iso,s.versao_formulario,to_char(s.data_inicio,'YYYY-MM-DD') AS inicio,to_char(s.data_fim,'YYYY-MM-DD') AS fim,r.id AS resposta,r.enviado_em FROM participantes_semana p JOIN semanas_comerciais s ON s.id=p.semana_id JOIN executivos e ON e.id=p.executivo_id LEFT JOIN respostas_semanais r ON r.participante_id=p.id WHERE p.id=$1 AND p.semana_id=$2`,[q.participante_id,q.semana_id])).rows[0];
        if(!p||!p.ativo||p.envio_bloqueado)return cancel();
        const confirmation=q.finalidade==='CONFIRMACAO_RESPOSTA';
        const settings=(await db.query('SELECT * FROM automacao_config WHERE id=1')).rows[0];
        let link:string|undefined;let individual=false;
        if(!confirmation){
          if(q.finalidade==='SOLICITACAO_PREENCHIMENTO'&&q.origem==='AUTOMATICA'){
            const previous=(await db.query("SELECT status FROM emails_fila WHERE participante_id=$1 AND semana_id=$2 AND finalidade=$3 AND id<>$4 AND status IN ('ENVIADO','ENVIO_INDETERMINADO')",[p.id,q.semana_id,q.finalidade,q.id])).rows;
            if(previous.some(row=>row.status==='ENVIADO'))return cancel('Solicitação inicial já atendida por envio anterior.');
            if(previous.length)return defer();
          }
          if(p.dispensado||p.suspensa||['ENCERRADA','CANCELADA'].includes(p.status)||new Date(p.encerramento_em)<=now||p.resposta)return cancel();
          if(p.status!=='ABERTA'||new Date(p.abertura_em)>now)return defer(new Date(p.abertura_em));
          if(q.origem==='AUTOMATICA'&&new Date(p.disparo_em??p.abertura_em)>now)return defer(new Date(p.disparo_em??p.abertura_em));
          if(q.finalidade==='LEMBRETE_PREENCHIMENTO'&&q.origem==='AUTOMATICA'){
            if(!settings.lembrete_habilitado||!p.lembrete_habilitado||!p.lembrete_em)return cancel();
            if(new Date(p.lembrete_em)>now)return defer(new Date(p.lembrete_em));
            const recent=(await db.query("SELECT max(enviado_em) AS ultimo FROM emails_fila WHERE participante_id=$1 AND status='ENVIADO' AND finalidade='SOLICITACAO_PREENCHIMENTO'",[p.id])).rows[0].ultimo;
            if(recent&&now.getTime()-new Date(recent).getTime()<30*60000){await db.query("UPDATE emails_fila SET status='PENDENTE',proxima_tentativa_em=$2,bloqueado_em=NULL,bloqueado_por=NULL WHERE id=$1",[q.id,new Date(new Date(recent).getTime()+30*60000)]);return null;}
          }
          individual=settings.modo_formulario==='INDIVIDUAL';link=`${config.publicUrl}/formulario`;
          if(individual){
            if(!config.individualAllowed||!config.key)return defer();
            let token:string;
            if(q.segredo_temporario){token=decryptToken(q.segredo_temporario,config.key,q.id);await authorizedParticipant(db,token,now);}
            else{const auth=await issueAuthorization(db,p.id,p.semana_id,new Date(p.encerramento_em),now);token=auth.token;await db.query('UPDATE emails_fila SET autorizacao_id=$2,segredo_temporario=$3 WHERE id=$1',[q.id,auth.id,encryptToken(token,config.key,q.id)]);}
            link+=`#token=${token}`;
          }
        }else if(!p.resposta||p.resposta!==q.resposta_id)return cancel();
        const accounts:MailAccount[]=confirmation?(await db.query(`SELECT categoria,nome_conta,observacao,valor_atual_mensal,valor_potencial_mensal,valor_campanha,modelo_financeiro,valor_atual,possivel_aumento,(SELECT coalesce(jsonb_agg(a.nome ORDER BY a.ordem),'[]'::jsonb) FROM projetos_anunciantes a WHERE a.conta_id=contas_radar.id) AS anunciantes FROM contas_radar WHERE id=ANY($1::uuid[]) AND resposta_id=$2 ORDER BY array_position($1::uuid[],id)`,[q.contas_ids,q.resposta_id])).rows:[];
        rendered=renderMail(q.finalidade,{versao:p.versao_formulario,nome:p.nome_snapshot,semana:p.semana_iso,ano:p.ano_iso,inicio:p.inicio,fim:p.fim,encerramento:p.encerramento_em,timezone:p.timezone,link,individual,enviado:p.enviado_em,contas:accounts});
      }
      // TEST replaces the complete envelope, including all original CC recipients.
      const test=config.mode==='test'||q.finalidade==='TESTE_SMTP';
      if(test&&!config.testRecipients.length)return cancel();
      const mail:OutgoingMail={...rendered,subject:(test?'[TESTE] ':'')+rendered.subject,to:test?config.testRecipients:[q.destinatario],cc:test?[]:q.copia?[q.copia]:[],messageId:`<radar-${q.id}@${new URL(config.publicUrl).hostname}>`};
      await db.query('UPDATE emails_fila SET envio_iniciado_em=$2,quantidade_tentativas=quantidade_tentativas+1,message_id=$3,atualizado_em=$2 WHERE id=$1',[q.id,now,mail.messageId]);return mail;
    });
  }catch{
    await pool.query("UPDATE emails_fila SET status='FALHA_DEFINITIVA',segredo_temporario=NULL,ultimo_erro='Não foi possível preparar a mensagem com segurança.',bloqueado_por=NULL,bloqueado_em=NULL,atualizado_em=$3 WHERE id=$1 AND bloqueado_por=$2 AND envio_iniciado_em IS NULL",[claimed,owner,now]);return 'failed';
  }
  if(!outgoing)return outcome;
  let failure:ReturnType<typeof classifyMailError>|null=null;
  try{const result=await transport.send(outgoing);const accepted=result.accepted.map(s=>s.toLowerCase());if(![...outgoing.to,...outgoing.cc].every(s=>accepted.includes(s.toLowerCase())))failure={status:'ENVIO_INDETERMINADO',message:'Aceitação parcial. Confira os destinatários no provedor antes de qualquer reenvio.',authentication:false};}
  catch(error){failure=classifyMailError(error);}
  // If persisting this outcome fails, the started lease remains indeterminate on recovery.
  await transaction(pool,async db=>{
    if(!failure){await db.query("UPDATE emails_fila SET status='ENVIADO',enviado_em=$3,segredo_temporario=NULL,ultimo_erro=NULL,bloqueado_por=NULL,bloqueado_em=NULL,atualizado_em=$3 WHERE id=$1 AND bloqueado_por=$2 AND status='PROCESSANDO'",[claimed,owner,now]);return;}
    const q=(await db.query('SELECT quantidade_tentativas,maximo_tentativas FROM emails_fila WHERE id=$1 AND bloqueado_por=$2',[claimed,owner])).rows[0];if(!q)return;
    const status=failure.status==='FALHA_TEMPORARIA'&&q.quantidade_tentativas>=q.maximo_tentativas?'FALHA_DEFINITIVA':failure.status;
    const retry=new Date(now.getTime()+([5,15,30,60][q.quantidade_tentativas-1]??60)*60000);
    await db.query("UPDATE emails_fila SET status=$3,ultimo_erro=$4,proxima_tentativa_em=$5,segredo_temporario=CASE WHEN $3='FALHA_TEMPORARIA' THEN segredo_temporario ELSE NULL END,bloqueado_por=NULL,bloqueado_em=NULL,atualizado_em=$6 WHERE id=$1 AND bloqueado_por=$2",[claimed,owner,status,failure.message,retry,now]);
    if(failure.authentication)await db.query('UPDATE automacao_config SET bloqueio_smtp=true WHERE id=1');
  });return failure?'failed':'sent';
}
