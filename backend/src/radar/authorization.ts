import type { PoolClient } from 'pg';
import { hashToken,newToken } from '../security.js';
import { HttpError } from '../validation.js';
export const formCookie='radar_form_authorization';
export const invalidAuthorization=()=>new HttpError(403,'Link inválido, expirado, revogado ou já utilizado. Solicite um novo link ao administrador.');
export async function issueAuthorization(db:PoolClient,participant:string,week:string,expires:Date,now:Date){
  await db.query("UPDATE autorizacoes_formulario SET revogado_em=$2,motivo_revogacao='NOVO_LINK' WHERE participante_id=$1 AND revogado_em IS NULL AND utilizado_em IS NULL",[participant,now]);
  const token=newToken();const id=(await db.query('INSERT INTO autorizacoes_formulario(semana_id,participante_id,token_hash,expira_em,criado_em) VALUES($1,$2,$3,$4,$5) RETURNING id',[week,participant,hashToken(token),expires,now])).rows[0].id as string;
  return {id,token};
}
export async function authorizedParticipant(db:PoolClient,token:string|undefined,now=new Date()){
  if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token))throw invalidAuthorization();
  const row=(await db.query(`SELECT a.id,a.semana_id,a.participante_id,a.expira_em,p.executivo_id,p.nome_snapshot
    FROM autorizacoes_formulario a JOIN participantes_semana p ON p.id=a.participante_id AND p.semana_id=a.semana_id
    JOIN semanas_comerciais s ON s.id=a.semana_id JOIN executivos e ON e.id=p.executivo_id
    WHERE a.token_hash=$1 AND a.revogado_em IS NULL AND a.utilizado_em IS NULL AND a.expira_em>$2
    AND s.status='ABERTA' AND NOT s.suspensa AND s.abertura_em<=$2 AND s.encerramento_em>$2
    AND NOT p.dispensado AND NOT p.envio_bloqueado AND e.ativo
    AND NOT EXISTS(SELECT 1 FROM respostas_semanais r WHERE r.participante_id=p.id)`,[hashToken(token),now])).rows[0];
  if(!row)throw invalidAuthorization();return row;
}
