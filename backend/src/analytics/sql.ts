// Every analytical account row is scoped through its response and participant snapshot.
export const accountSelect = `c.id,c.resposta_id,c.categoria,c.nome_conta,c.observacao,c.valor_atual_mensal::text,c.valor_potencial_mensal::text,c.valor_campanha::text,
  (c.valor_potencial_mensal-c.valor_atual_mensal)::text AS incremento_mensal,c.conta_origem_id,c.ordem,c.created_at AS registrado_em,
  r.executivo_id,r.semana_id,r.enviado_em,r.atualizado_em,p.nome_snapshot AS executivo_nome,
  s.ano_iso,s.semana_iso,to_char(s.data_inicio,'YYYY-MM-DD') AS data_inicio,to_char(s.data_fim,'YYYY-MM-DD') AS data_fim,s.status,s.timezone,
  radar_nome_normalizado(c.nome_conta) AS nome_normalizado`;
export const accountJoins = `FROM contas_radar c JOIN respostas_semanais r ON r.id=c.resposta_id
  JOIN participantes_semana p ON p.id=r.participante_id JOIN semanas_comerciais s ON s.id=r.semana_id`;
export const aggregateColumns = `count(c.id)::int AS total,
  count(c.id) FILTER(WHERE c.categoria='OPORTUNIDADES')::int AS oportunidades,
  count(c.id) FILTER(WHERE c.categoria='CONTAS_TRAVADAS')::int AS travadas,
  count(c.id) FILTER(WHERE c.categoria='POTENCIAL_INVESTIMENTO')::int AS potenciais,
  count(c.id) FILTER(WHERE c.categoria='NOVAS_CONTAS_RADAR')::int AS novas,
  count(DISTINCT radar_nome_normalizado(c.nome_conta))::int AS nomes_distintos,
  sum(c.valor_atual_mensal) FILTER(WHERE c.categoria='POTENCIAL_INVESTIMENTO')::text AS atual,
  sum(c.valor_potencial_mensal) FILTER(WHERE c.categoria='POTENCIAL_INVESTIMENTO')::text AS potencial,
  sum(c.valor_potencial_mensal-c.valor_atual_mensal) FILTER(WHERE c.categoria='POTENCIAL_INVESTIMENTO')::text AS incremento,
  sum(c.valor_campanha) FILTER(WHERE c.categoria='POTENCIAL_INVESTIMENTO')::text AS campanha,
  count(c.valor_atual_mensal) FILTER(WHERE c.categoria='POTENCIAL_INVESTIMENTO')::int AS n_atual,
  count(c.valor_potencial_mensal) FILTER(WHERE c.categoria='POTENCIAL_INVESTIMENTO')::int AS n_potencial,
  count(c.valor_potencial_mensal-c.valor_atual_mensal) FILTER(WHERE c.categoria='POTENCIAL_INVESTIMENTO')::int AS n_incremento,
  count(c.valor_campanha) FILTER(WHERE c.categoria='POTENCIAL_INVESTIMENTO')::int AS n_campanha,
  count(c.id) FILTER(WHERE c.categoria='POTENCIAL_INVESTIMENTO' AND (c.valor_atual_mensal IS NOT NULL OR c.valor_potencial_mensal IS NOT NULL OR c.valor_campanha IS NOT NULL))::int AS registros_financeiros`;
export const accountOrder = { semana:'s.data_inicio',conta:'radar_nome_normalizado(c.nome_conta)',executivo:'p.nome_snapshot',categoria:'c.categoria',atual:'c.valor_atual_mensal',potencial:'c.valor_potencial_mensal',incremento:'(c.valor_potencial_mensal-c.valor_atual_mensal)',campanha:'c.valor_campanha',total:'s.data_inicio',situacao:'s.status' };
export interface AccountRow {
  id:string;resposta_id:string;categoria:string;nome_conta:string;observacao:string|null;valor_atual_mensal:string|null;valor_potencial_mensal:string|null;valor_campanha:string|null;incremento_mensal:string|null;conta_origem_id:string|null;ordem:number;
  executivo_id:string;executivo_nome:string;semana_id:string;ano_iso:number;semana_iso:number;data_inicio:string;data_fim:string;status:string;timezone:string;registrado_em:Date;enviado_em:Date;atualizado_em:Date;nome_normalizado:string;
}
export interface Aggregate { total:number;oportunidades:number;travadas:number;potenciais:number;novas:number;nomes_distintos:number;atual:string|null;potencial:string|null;incremento:string|null;campanha:string|null;n_atual:number;n_potencial:number;n_incremento:number;n_campanha:number;registros_financeiros:number }
