// Every analytical account row is scoped through its response and participant snapshot.
export const accountSelect = `c.modelo_financeiro,c.valor_atual::text,c.possivel_aumento::text,(c.valor_atual+c.possivel_aumento)::text AS potencial_total,(SELECT coalesce(jsonb_agg(a.nome ORDER BY a.ordem),'[]'::jsonb) FROM projetos_anunciantes a WHERE a.conta_id=c.id) AS anunciantes,c.id,c.resposta_id,c.categoria,c.nome_conta,c.observacao,c.valor_atual_mensal::text,c.valor_potencial_mensal::text,c.valor_campanha::text,
  (c.valor_potencial_mensal-c.valor_atual_mensal)::text AS incremento_mensal,c.conta_origem_id,c.ordem,c.created_at AS registrado_em,
  r.executivo_id,r.semana_id,r.enviado_em,r.atualizado_em,p.nome_snapshot AS executivo_nome,
  s.ano_iso,s.semana_iso,to_char(s.data_inicio,'YYYY-MM-DD') AS data_inicio,to_char(s.data_fim,'YYYY-MM-DD') AS data_fim,s.status,s.timezone,
  radar_nome_normalizado(c.nome_conta) AS nome_normalizado`;
export const accountJoins = `FROM contas_radar c JOIN respostas_semanais r ON r.id=c.resposta_id
  JOIN participantes_semana p ON p.id=r.participante_id JOIN semanas_comerciais s ON s.id=r.semana_id`;
export const aggregateColumns = `count(c.id)::int AS total,
  count(c.id) FILTER(WHERE c.categoria='PROJETOS_ESPECIAIS')::int AS projetos,
  sum((SELECT count(*) FROM projetos_anunciantes a WHERE a.conta_id=c.id))::int AS vinculos_anunciantes,
  sum(c.valor_atual) FILTER(WHERE c.modelo_financeiro=2)::text AS atual_v2,
  sum(c.possivel_aumento) FILTER(WHERE c.modelo_financeiro=2)::text AS aumento_v2,
  sum(c.valor_atual+c.possivel_aumento) FILTER(WHERE c.modelo_financeiro=2)::text AS total_v2,
  (100*sum(c.possivel_aumento) FILTER(WHERE c.modelo_financeiro=2 AND c.valor_atual>0 AND c.possivel_aumento IS NOT NULL)/NULLIF(sum(c.valor_atual) FILTER(WHERE c.modelo_financeiro=2 AND c.valor_atual>0 AND c.possivel_aumento IS NOT NULL),0))::text AS crescimento_v2,
  count(c.valor_atual) FILTER(WHERE c.modelo_financeiro=2)::int AS n_atual_v2,
  count(c.possivel_aumento) FILTER(WHERE c.modelo_financeiro=2)::int AS n_aumento_v2,
  count(c.valor_atual+c.possivel_aumento) FILTER(WHERE c.modelo_financeiro=2)::int AS n_total_v2,
  count(c.id) FILTER(WHERE c.modelo_financeiro=2 AND c.categoria='POTENCIAL_INVESTIMENTO')::int AS potenciais_v2,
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
export const accountOrder = { atual_v2:'c.valor_atual',aumento_v2:'c.possivel_aumento',total_v2:'(c.valor_atual+c.possivel_aumento)', semana:'s.data_inicio',conta:'radar_nome_normalizado(c.nome_conta)',executivo:'p.nome_snapshot',categoria:'c.categoria',atual:'c.valor_atual_mensal',potencial:'c.valor_potencial_mensal',incremento:'(c.valor_potencial_mensal-c.valor_atual_mensal)',campanha:'c.valor_campanha',total:'s.data_inicio',situacao:'s.status' };
export interface AccountRow {
  id:string;resposta_id:string;categoria:string;nome_conta:string;observacao:string|null;valor_atual_mensal:string|null;valor_potencial_mensal:string|null;valor_campanha:string|null;incremento_mensal:string|null;conta_origem_id:string|null;ordem:number;
  executivo_id:string;executivo_nome:string;semana_id:string;ano_iso:number;semana_iso:number;data_inicio:string;data_fim:string;status:string;timezone:string;registrado_em:Date;enviado_em:Date;atualizado_em:Date;nome_normalizado:string;
}
export interface Aggregate { total:number;oportunidades:number;travadas:number;potenciais:number;novas:number;nomes_distintos:number;atual:string|null;potencial:string|null;incremento:string|null;campanha:string|null;n_atual:number;n_potencial:number;n_incremento:number;n_campanha:number;registros_financeiros:number }

export interface AccountRow {modelo_financeiro:1|2;valor_atual:string|null;possivel_aumento:string|null;potencial_total:string|null;anunciantes:string[]}
export interface Aggregate {projetos:number;vinculos_anunciantes:number|null;atual_v2:string|null;aumento_v2:string|null;total_v2:string|null;crescimento_v2:string|null;n_atual_v2:number;n_aumento_v2:number;n_total_v2:number;potenciais_v2:number}
