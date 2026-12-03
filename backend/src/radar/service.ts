import type { PoolClient } from 'pg';
import { HttpError } from '../validation.js';
import { categories, type Groups, cents, decimal, noAccounts } from './validation.js';
import { queueConfirmation,reconcileEmailState } from '../email/queue.js';
export const weekColumns = "s.*,to_char(s.data_inicio,'YYYY-MM-DD') AS data_inicio,to_char(s.data_fim,'YYYY-MM-DD') AS data_fim";
export const must = <T>(value: T | undefined): T => { if (!value) throw new HttpError(404, 'Registro não encontrado.'); return value; };
export async function audit(db: PoolClient, user: string | null, week: string | null, action: string, before: unknown, after: unknown, response: string | null = null) {
  await db.query('INSERT INTO auditoria_radar(usuario_id,semana_id,resposta_id,acao,dados_anteriores,dados_posteriores) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb)', [user,week,response,action,JSON.stringify(before),JSON.stringify(after)]);
}
export async function syncWeeks(db: PoolClient,clock?:Date,automatic=false) {
  // Called inside the shared transaction lock. Clock is read after acquiring it.
  const now = clock??(await db.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]!.now;
  await db.query("UPDATE semanas_comerciais SET status='ENCERRADA' WHERE status='ABERTA' AND encerramento_em<=$1", [now]);
  const due = await db.query("SELECT id,encerramento_em,participantes_registrados_em FROM semanas_comerciais WHERE status='PROGRAMADA' AND NOT suspensa AND (origem='MANUAL' OR $2) AND abertura_em<=$1 ORDER BY abertura_em", [now,automatic]);
  for (const week of due.rows) {
    if (!week.participantes_registrados_em) await snapshot(db, week.id);
    await db.query('UPDATE semanas_comerciais SET status=$1 WHERE id=$2', [new Date(week.encerramento_em) <= now ? 'ENCERRADA' : 'ABERTA', week.id]);
  }
  await reconcileEmailState(db,now);
  return now;
}
export async function snapshot(db: PoolClient, weekId: string) {
  const week = must((await db.query('SELECT participantes_registrados_em FROM semanas_comerciais WHERE id=$1', [weekId])).rows[0]);
  if (week.participantes_registrados_em) return;
  await db.query('INSERT INTO participantes_semana(semana_id,executivo_id,nome_snapshot,email_snapshot) SELECT $1,id,nome,email FROM executivos WHERE ativo ON CONFLICT DO NOTHING', [weekId]);
  await db.query('UPDATE semanas_comerciais SET participantes_registrados_em=clock_timestamp() WHERE id=$1', [weekId]);
}
export async function weekById(db: PoolClient, id: string) { return must((await db.query(`SELECT ${weekColumns} FROM semanas_comerciais s WHERE s.id=$1`, [id])).rows[0]); }
export async function checkInterval(db: PoolClient, start: string | Date, end: string | Date, exclude: string | null = null) {
  if (new Date(end) <= new Date(start)) throw new HttpError(400, 'O encerramento deve ser posterior à abertura.');
  const conflicts = await db.query("SELECT id FROM semanas_comerciais WHERE status IN ('PROGRAMADA','ABERTA') AND ($3::uuid IS NULL OR id<>$3) AND abertura_em<$2 AND encerramento_em>$1", [start,end,exclude]);
  if (conflicts.rowCount) throw new HttpError(409, 'Os horários coincidem com outra coleta. Não é permitido abrir duas coletas simultaneamente.');
}
export async function currentWeek(db: PoolClient) {
  return (await db.query(`SELECT ${weekColumns} FROM semanas_comerciais s ORDER BY CASE status WHEN 'ABERTA' THEN 0 WHEN 'PROGRAMADA' THEN 1 ELSE 2 END, CASE WHEN status='PROGRAMADA' THEN abertura_em END ASC, abertura_em DESC LIMIT 1`)).rows[0] ?? null;
}
export function publicWeek(week: Awaited<ReturnType<typeof currentWeek>>) {
  if (!week) return null;
  return { id: week.id, ano_iso: week.ano_iso, semana_iso: week.semana_iso, data_inicio: week.data_inicio, data_fim: week.data_fim, abertura_em: week.abertura_em, encerramento_em: week.encerramento_em, timezone: week.timezone, status: week.status, suspensa: week.suspensa, versao_formulario: week.versao_formulario };
}
export async function metrics(db: PoolClient, id: string) {
  return (await db.query(`SELECT count(*) FILTER(WHERE NOT p.dispensado OR r.id IS NOT NULL)::int AS participantes,
    count(r.id)::int AS respostas, count(*) FILTER(WHERE NOT p.dispensado AND r.id IS NULL)::int AS pendentes,
    COALESCE(round(100.0*count(r.id)/NULLIF(count(*) FILTER(WHERE NOT p.dispensado OR r.id IS NOT NULL),0),1),0)::text AS taxa
    FROM participantes_semana p LEFT JOIN respostas_semanais r ON r.participante_id=p.id WHERE p.semana_id=$1`, [id])).rows[0];
}
export async function responseById(db: PoolClient, weekId: string, responseId: string) {
  const response = must((await db.query<{ id: string; semana_id: string; executivo_id: string; nome_snapshot: string; enviado_em: Date; atualizado_em: Date; atualizado_por: string | null }>(`SELECT r.*,p.nome_snapshot FROM respostas_semanais r JOIN participantes_semana p ON p.id=r.participante_id WHERE r.id=$1 AND r.semana_id=$2`, [responseId,weekId])).rows[0]);
  const accounts = (await db.query<Groups['OPORTUNIDADES'][number] & { id: string; categoria: typeof categories[number]; ordem: number }>('SELECT id,categoria,nome_conta,observacao,valor_atual_mensal,valor_potencial_mensal,valor_campanha,modelo_financeiro,valor_atual,possivel_aumento,(SELECT coalesce(jsonb_agg(a.nome ORDER BY a.ordem),\'[]\'::jsonb) FROM projetos_anunciantes a WHERE a.conta_id=contas_radar.id) AS anunciantes,conta_origem_id,ordem FROM contas_radar WHERE resposta_id=$1 AND removida_em IS NULL ORDER BY ordem,id', [responseId])).rows;
  return { ...response, contas: accounts.map(account => ({ ...account, incremento_mensal: account.valor_atual_mensal !== null && account.valor_potencial_mensal !== null ? decimal(cents(account.valor_potencial_mensal) - cents(account.valor_atual_mensal)) : null })) };
}
export async function writeAccounts(db: PoolClient, responseId: string, executive: string, week: string, groups: Groups, authenticated: boolean) {
  let order = 0;
  for (const category of categories) for (const item of groups[category]) {
    if (item.conta_origem_id) {
      if (!authenticated) throw new HttpError(400, 'Reaproveitamento indisponível no formulário público.');
      const source = await db.query(`SELECT c.id FROM contas_radar c JOIN respostas_semanais r ON r.id=c.resposta_id JOIN semanas_comerciais s ON s.id=r.semana_id
        WHERE c.id=$1 AND r.executivo_id=$2 AND s.data_inicio<(SELECT data_inicio FROM semanas_comerciais WHERE id=$3)`, [item.conta_origem_id,executive,week]);
      if (!source.rowCount) throw new HttpError(400, 'Conta de origem não autorizada.');
    }
    const inserted=await db.query(`INSERT INTO contas_radar(resposta_id,categoria,nome_conta,observacao,valor_atual_mensal,valor_potencial_mensal,valor_campanha,conta_origem_id,ordem,modelo_financeiro,valor_atual,possivel_aumento)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`, [responseId,category,item.nome_conta,item.observacao,item.valor_atual_mensal,item.valor_potencial_mensal,item.valor_campanha,item.conta_origem_id,order++,item.modelo_financeiro,item.valor_atual,item.possivel_aumento]);
    for(const [index,name] of item.anunciantes.entries())await db.query('INSERT INTO projetos_anunciantes(conta_id,nome,ordem) VALUES($1,$2,$3)',[inserted.rows[0].id,name,index]);
  }
}
export async function submit(db: PoolClient, input: { semana_id: string; executivo_id: string; contas: Groups; confirmar_sem_contas?: boolean }, user: string | null, administrative = !!user,options:{authorized?:boolean;now?:Date}={}) {
  const week = await weekById(db, input.semana_id);
  const now = options.now??(await db.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]!.now;
  if (week.suspensa || week.status !== 'ABERTA' || now < new Date(week.abertura_em) || now >= new Date(week.encerramento_em)) throw new HttpError(409, 'Esta coleta não está aberta para envio.');
  const participant = (await db.query('SELECT id,nome_snapshot,dispensado FROM participantes_semana WHERE semana_id=$1 AND executivo_id=$2', [input.semana_id,input.executivo_id])).rows[0];
  if (!participant || participant.dispensado) throw new HttpError(403, 'Executivo não elegível para esta coleta.');
  if ((await db.query('SELECT id FROM respostas_semanais WHERE semana_id=$1 AND executivo_id=$2', [input.semana_id,input.executivo_id])).rowCount) throw new HttpError(409, 'Seu Radar Comercial desta semana já foi enviado. Caso precise realizar alguma alteração, entre em contato com o administrador.');
  if (noAccounts(input.contas) && !input.confirmar_sem_contas) throw new HttpError(400, 'Confirme o envio sem contas registradas.');
  const response = (await db.query('INSERT INTO respostas_semanais(semana_id,executivo_id,participante_id,atualizado_por) VALUES($1,$2,$3,$4) RETURNING id,enviado_em', [input.semana_id,input.executivo_id,participant.id,user])).rows[0];
  await writeAccounts(db,response.id,input.executivo_id,input.semana_id,input.contas,!!user||!!options.authorized);
  await db.query('DELETE FROM rascunhos_radar WHERE participante_id=$1',[participant.id]);
  await queueConfirmation(db,input.semana_id,participant.id,response.id,now);
  if (user && administrative) await audit(db,user,input.semana_id,'PREENCHIMENTO_ADMINISTRATIVO',null,await responseById(db,input.semana_id,response.id),response.id);
  return { message: 'Radar Comercial enviado com sucesso!', nome: participant.nome_snapshot, semana: publicWeek(week), enviado_em: response.enviado_em, quantidades: Object.fromEntries(categories.map(category => [category,input.contas[category].length])) };
}

export async function reusePrevious(db:PoolClient,weekId:string,executiveId:string){
    const week = await weekById(db,weekId);
    const source = (await db.query(`SELECT r.id,r.semana_id FROM respostas_semanais r JOIN semanas_comerciais s ON s.id=r.semana_id
      WHERE r.executivo_id=$1 AND s.data_inicio<$2 ORDER BY s.data_inicio DESC,r.enviado_em DESC LIMIT 1`, [executiveId,week.data_inicio])).rows[0];
    if (!source) return { origem: null, contas: Object.fromEntries(categories.map(category => [category,[]])) };
    const previous = await responseById(db,source.semana_id,source.id);
    return { origem: publicWeek(await weekById(db,source.semana_id)), contas: Object.fromEntries(categories.map(category => [category,previous.contas.filter(item => item.categoria === category).map(item => ({ nome_conta: item.nome_conta, observacao: item.observacao, valor_atual_mensal: item.valor_atual_mensal, valor_potencial_mensal: item.valor_potencial_mensal, valor_campanha: item.valor_campanha, modelo_financeiro:item.modelo_financeiro,valor_atual:item.valor_atual,possivel_aumento:item.possivel_aumento,anunciantes:item.anunciantes, conta_origem_id: item.id }))])) };
}
