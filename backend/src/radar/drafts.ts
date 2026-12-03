import type { PoolClient } from 'pg';
import { z } from 'zod';
import { HttpError } from '../validation.js';

// Incomplete form fields may be saved; final submission uses the stricter groupsSchema.
const amount=z.string().regex(/^\d{1,14}(\.\d{0,2})?$/).nullable();
const row=z.object({nome_conta:z.string().max(200),observacao:z.string().max(5000).nullable(),valor_atual_mensal:amount,valor_potencial_mensal:amount,valor_campanha:amount,conta_origem_id:z.string().uuid().nullable(),modelo_financeiro:z.union([z.literal(1),z.literal(2)]).optional(),valor_atual:amount.optional(),possivel_aumento:amount.optional(),anunciantes:z.array(z.string().max(200)).max(100).optional()}).strict();
export const draftSchema=z.object({revisao:z.number().int().min(0),contas:z.object({OPORTUNIDADES:z.array(row).max(100),PROJETOS_ESPECIAIS:z.array(row).max(100),CONTAS_TRAVADAS:z.array(row).max(100),POTENCIAL_INVESTIMENTO:z.array(row).max(100),NOVAS_CONTAS_RADAR:z.array(row).max(100)}).strict()}).strict();
export async function draftParticipant(db:PoolClient,week:string,executive:string,now:Date){
  const p=(await db.query(`SELECT p.id FROM participantes_semana p JOIN semanas_comerciais s ON s.id=p.semana_id JOIN executivos e ON e.id=p.executivo_id WHERE p.semana_id=$1 AND p.executivo_id=$2 AND NOT p.dispensado AND NOT p.envio_bloqueado AND e.ativo AND s.status='ABERTA' AND NOT s.suspensa AND s.abertura_em<=$3 AND s.encerramento_em>$3 AND NOT EXISTS(SELECT 1 FROM respostas_semanais r WHERE r.participante_id=p.id)`,[week,executive,now])).rows[0];
  if(!p)throw new HttpError(403,'Rascunho indisponível para este participante ou prazo.');return p.id as string;
}
export async function readDraft(db:PoolClient,participant:string){
  return (await db.query('SELECT conteudo AS contas,revisao,atualizado_em FROM rascunhos_radar WHERE participante_id=$1',[participant])).rows[0]??{contas:null,revisao:0};
}
export async function saveDraft(db:PoolClient,participant:string,input:z.infer<typeof draftSchema>){
  const current=await readDraft(db,participant);
  if(current.revisao!==input.revisao)throw new HttpError(409,'O rascunho foi alterado em outra janela. Recarregue antes de continuar.');
  return (await db.query(`INSERT INTO rascunhos_radar(participante_id,conteudo) VALUES($1,$2::jsonb) ON CONFLICT(participante_id) DO UPDATE SET conteudo=EXCLUDED.conteudo,revisao=rascunhos_radar.revisao+1,atualizado_em=clock_timestamp() RETURNING revisao,atualizado_em`,[participant,JSON.stringify(input.contas)])).rows[0];
}
