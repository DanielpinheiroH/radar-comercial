import type { PoolClient } from 'pg';
import { Temporal } from '@js-temporal/polyfill';
import { HttpError } from '../validation.js';
import { publicWeek, weekColumns } from '../radar/service.js';
import { range, type Filters } from './filters.js';
import { accountJoins, accountSelect, accountOrder, aggregateColumns, type AccountRow, type Aggregate } from './sql.js';
import { compareAccounts } from './comparison.js';

export async function selectedWeek(db: PoolClient, f: Filters) {
  const result=await db.query(`SELECT ${weekColumns} FROM semanas_comerciais s WHERE ($1::uuid IS NULL OR s.id=$1)
    AND ($2::int IS NULL OR s.ano_iso=$2) AND ($3 OR s.status<>'CANCELADA')
    AND ($1::uuid IS NOT NULL OR s.abertura_em<=clock_timestamp())
    AND ($4::text IS NULL OR s.status=$4) ORDER BY (s.status='ABERTA') DESC,s.data_inicio DESC LIMIT 1`,[f.semana_id??null,f.ano??null,f.canceladas==='1',f.situacao_coleta??null]);
  if (f.semana_id && !result.rows[0]) throw new HttpError(404,'Semana não encontrada nos filtros selecionados.');
  return result.rows[0]??null;
}
export async function options(db: PoolClient,f: Filters) {
  const years=(await db.query('SELECT DISTINCT ano_iso FROM semanas_comerciais ORDER BY ano_iso DESC')).rows.map(row=>row.ano_iso);
  const weeks=(await db.query(`SELECT ${weekColumns} FROM semanas_comerciais s WHERE ($1::int IS NULL OR ano_iso=$1) AND ($2 OR status<>'CANCELADA') ORDER BY s.data_inicio DESC LIMIT 200`,[f.ano??null,f.canceladas==='1'])).rows.map(publicWeek);
  const executives=(await db.query(`SELECT id,nome FROM executivos WHERE ($1::uuid IS NULL OR id=$1) ORDER BY nome,id`,[f.executivo_id??null])).rows;
  return {anos:years,semanas:weeks,executivos:executives};
}
export async function adherence(db: PoolClient,week: string,f: Filters) {
  const {rows:[row]}=await db.query(`SELECT count(*) FILTER(WHERE NOT p.dispensado OR r.id IS NOT NULL)::int AS previstos,
    count(r.id)::int AS respondidos,count(*) FILTER(WHERE NOT p.dispensado AND r.id IS NULL)::int AS pendentes,
    count(*) FILTER(WHERE p.dispensado)::int AS dispensados,max(r.atualizado_em) AS ultima_atualizacao
    FROM participantes_semana p LEFT JOIN respostas_semanais r ON r.participante_id=p.id WHERE p.semana_id=$1 AND ($2::uuid IS NULL OR p.executivo_id=$2)`,[week,f.executivo_id??null]);
  return {...row,taxa:row.previstos? Math.round(row.respondidos/row.previstos*10000)/100:null};
}
export async function totals(db:PoolClient,week:string,f:Filters):Promise<Aggregate> {
  return (await db.query(`SELECT ${aggregateColumns} ${accountJoins} WHERE c.removida_em IS NULL AND s.id=$1 AND ($2::uuid IS NULL OR r.executivo_id=$2) AND ($3::text IS NULL OR c.categoria=$3)`,[week,f.executivo_id??null,f.categoria??null])).rows[0];
}
export async function comparison(db:PoolClient,week: {id:string;data_inicio:string},f:Filters) {
  const old=(await db.query(`SELECT id FROM semanas_comerciais WHERE data_inicio=$1::date-7 AND ($2 OR status<>'CANCELADA')`,[week.data_inicio,f.canceladas==='1'])).rows[0];
  const responseRows=(await db.query(`SELECT executivo_id,semana_id FROM respostas_semanais WHERE semana_id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR executivo_id=$2)`,[[week.id,...(old?[old.id]:[])],f.executivo_id??null])).rows;
  const currentIds=new Set<string>(responseRows.filter(r=>r.semana_id===week.id).map(r=>r.executivo_id));
  const comparable=new Set<string>(responseRows.filter(r=>r.semana_id===old?.id && currentIds.has(r.executivo_id)).map(r=>r.executivo_id));
  const rows=(await db.query<AccountRow>(`SELECT ${accountSelect} ${accountJoins} WHERE c.removida_em IS NULL AND s.id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR r.executivo_id=$2) ORDER BY r.executivo_id,c.id LIMIT 10001`,[[week.id,...(old?[old.id]:[])],f.executivo_id??null])).rows;
  if(rows.length>10000) return {disponivel:false,motivo:'Refine o filtro de executivo para comparar até 10.000 registros.',total:0,itens:[],cobertura:comparable.size,respostas:currentIds.size};
  const items=compareAccounts(rows.filter(r=>r.semana_id===week.id),rows.filter(r=>r.semana_id===old?.id),comparable,f.categoria);
  const counts:Record<string,number>={}; for(const item of items) counts[item.tipo]=(counts[item.tipo]??0)+1;
  return {disponivel:true,semana_anterior_id:old?.id??null,cobertura:comparable.size,respostas:currentIds.size,total:items.length,contagens:counts,itens:items.slice((f.pagina-1)*f.tamanho,f.pagina*f.tamanho)};
}
export async function dashboard(db:PoolClient,f:Filters,comparisonSize=25,features:{evolution?:boolean;top?:boolean;comparison?:boolean}={}) {
  const week=await selectedWeek(db,f);
  if(!week) return {semana:null};
  const fill=await adherence(db,week.id,f); const aggregate=await totals(db,week.id,f);
  const advertiserCount=(await db.query(`SELECT count(DISTINCT a.nome_normalizado)::int AS total FROM projetos_anunciantes a JOIN contas_radar c ON c.id=a.conta_id JOIN respostas_semanais r ON r.id=c.resposta_id WHERE r.semana_id=$1 AND c.removida_em IS NULL AND ($2::uuid IS NULL OR r.executivo_id=$2) AND ($3::text IS NULL OR c.categoria=$3)`,[week.id,f.executivo_id??null,f.categoria??null])).rows[0].total;
  Object.assign(aggregate,{anunciantes_distintos:advertiserCount});
  const previous=(await db.query(`SELECT ${weekColumns} FROM semanas_comerciais s WHERE s.data_inicio=$1::date-7 AND ($2 OR s.status<>'CANCELADA')`,[week.data_inicio,f.canceladas==='1'])).rows[0];
  const previousFill=previous?await adherence(db,previous.id,f):null;
  const previousTotals=previous?await totals(db,previous.id,f):null;
  const period=range(f,week.data_inicio);
  const evolution=features.evolution===false?[]:(await db.query(`WITH calendar AS (SELECT generate_series($1::date,$2::date,'1 week')::date AS monday),
    responses AS (SELECT r.semana_id,count(*)::int AS respondidos FROM respostas_semanais r WHERE ($3::uuid IS NULL OR r.executivo_id=$3) GROUP BY r.semana_id),
    accounts AS (SELECT r.semana_id,${aggregateColumns} ${accountJoins} WHERE c.removida_em IS NULL AND ($3::uuid IS NULL OR r.executivo_id=$3) AND ($4::text IS NULL OR c.categoria=$4) AND s.data_inicio BETWEEN $1::date AND $2::date GROUP BY r.semana_id)
    SELECT to_char(calendar.monday,'YYYY-MM-DD') AS data_inicio,to_char(calendar.monday,'IYYY-"S"IW') AS rotulo,s.id AS id_coleta,s.status,s.versao_formulario,
      coalesce(responses.respondidos,0)::int AS respondidos,accounts.* FROM calendar
      LEFT JOIN semanas_comerciais s ON s.data_inicio=calendar.monday AND ($5 OR s.status<>'CANCELADA')
      LEFT JOIN responses ON responses.semana_id=s.id LEFT JOIN accounts ON accounts.semana_id=s.id ORDER BY calendar.monday`,[period.inicio,period.fim,f.executivo_id??null,f.categoria??null,f.canceladas==='1'])).rows.map(row=>{
        row.semana_id=row.id_coleta;
        row.projetos=row.versao_formulario===2&&row.respondidos?(row.projetos??0):null;
        for(const key of ['total','oportunidades','travadas','potenciais','novas']) row[key]=row.respondidos?row[key]??0:null;
        return row;
      });
  const top:Record<string,AccountRow[]>={};
  if(features.top!==false) for(const key of ['potencial','incremento','campanha'] as const) top[key]=(await db.query<AccountRow>(`SELECT ${accountSelect} ${accountJoins} WHERE c.removida_em IS NULL AND s.id=$1 AND ($2::uuid IS NULL OR r.executivo_id=$2) AND c.categoria='POTENCIAL_INVESTIMENTO' AND ($3::text IS NULL OR c.categoria=$3) AND ${accountOrder[key]} IS NOT NULL ORDER BY ${accountOrder[key]} DESC,c.id LIMIT 5`,[week.id,f.executivo_id??null,f.categoria??null])).rows;
  const duplicates=(await db.query(`SELECT count(*)::int AS total FROM (SELECT radar_nome_normalizado(c.nome_conta) ${accountJoins} WHERE c.removida_em IS NULL AND s.id=$1 AND ($2::uuid IS NULL OR r.executivo_id=$2) AND ($3::text IS NULL OR c.categoria=$3) GROUP BY radar_nome_normalizado(c.nome_conta) HAVING count(DISTINCT r.executivo_id)>1) d`,[week.id,f.executivo_id??null,f.categoria??null])).rows[0].total;
  const messages:string[]=[];
  if(week.status==='ABERTA') messages.push('Coleta aberta: os resultados são parciais.');
  if(fill.taxa!==null && fill.taxa<80) messages.push(`Preenchimento em ${fill.taxa}%: ${fill.pendentes} participante(s) ainda sem resposta.`);
  if(aggregate.potenciais-(aggregate.potenciais_v2??0)>aggregate.n_incremento) messages.push(`${aggregate.potenciais-(aggregate.potenciais_v2??0)-aggregate.n_incremento} registro(s) de potencial sem o par completo de valores mensais.`);
  if(!aggregate.registros_financeiros&&!aggregate.n_atual_v2&&!aggregate.n_aumento_v2) messages.push('Não há informações financeiras disponíveis nos filtros selecionados.');
  if(duplicates) messages.push(`${duplicates} nome(s) normalizado(s) aparece(m) em mais de um executivo. Os valores não foram deduplicados.`);
  if(!previousFill?.respondidos) messages.push('Sem base de respostas na semana ISO imediatamente anterior.');
  if(previousFill?.respondidos && aggregate.travadas>(previousTotals?.travadas??0)) messages.push('A quantidade de registros de contas travadas aumentou em relação à semana ISO anterior.');
  return {semana:publicWeek(week),preenchimento:fill,totais:aggregate,anterior:previous?{semana:publicWeek(previous),preenchimento:previousFill,totais:previousTotals}:null,periodo:period,evolucao:evolution,top,nomes_sobrepostos:duplicates,resumo:messages,comparativo:features.comparison===false?undefined:await comparison(db,week,{...f,pagina:1,tamanho:comparisonSize})};
}

export async function monitor(db:PoolClient,f:Filters) {
  const week=await selectedWeek(db,f); if(!week) return {total:0,itens:[]};
  const cte=`WITH accounts AS (SELECT r.executivo_id,${aggregateColumns} ${accountJoins} WHERE c.removida_em IS NULL AND s.id=$1 AND ($2::uuid IS NULL OR r.executivo_id=$2) AND ($3::text IS NULL OR c.categoria=$3) GROUP BY r.executivo_id),
    entries AS (SELECT p.executivo_id,p.nome_snapshot AS nome,r.id AS resposta_id,r.enviado_em,r.atualizado_em,
    CASE WHEN r.id IS NOT NULL THEN 'Respondido' WHEN p.dispensado THEN 'Dispensado' ELSE 'Pendente' END AS situacao,
    CASE WHEN r.id IS NOT NULL THEN coalesce(a.total,0) END AS total,
    CASE WHEN r.id IS NOT NULL THEN coalesce(a.oportunidades,0) END AS oportunidades,
    CASE WHEN r.id IS NOT NULL THEN coalesce(a.travadas,0) END AS travadas,
    CASE WHEN r.id IS NOT NULL THEN coalesce(a.potenciais,0) END AS potenciais,
    CASE WHEN r.id IS NOT NULL THEN coalesce(a.novas,0) END AS novas,a.atual,a.potencial,a.incremento,a.campanha
    FROM participantes_semana p LEFT JOIN respostas_semanais r ON r.participante_id=p.id LEFT JOIN accounts a ON a.executivo_id=p.executivo_id
    WHERE p.semana_id=$1 AND ($2::uuid IS NULL OR p.executivo_id=$2))`;
  const where=`WHERE position(radar_nome_normalizado($4) IN radar_nome_normalizado(nome))>0 AND ($5::text IS NULL OR situacao=$5)`;
  const args=[week.id,f.executivo_id??null,f.categoria??null,f.busca_executivo,f.situacao??null];
  const total=(await db.query(`${cte} SELECT count(*)::int AS total FROM entries ${where}`,args)).rows[0].total;
  const orders:Record<string,string>={executivo:'nome',situacao:'situacao',total:'total',potencial:'potencial::numeric',incremento:'incremento::numeric',campanha:'campanha::numeric',atual:'atual::numeric'};
  const order=orders[f.ordem]??'nome';
  const items=(await db.query(`${cte} SELECT * FROM entries ${where} ORDER BY ${order} ${f.direcao} NULLS LAST,executivo_id LIMIT $6 OFFSET $7`,[...args,f.tamanho,(f.pagina-1)*f.tamanho])).rows;
  return {semana_id:week.id,total,itens:items};
}

function historyWhere(f:Filters) {
  const args:unknown[]=[]; const conditions=['c.removida_em IS NULL'];
  const add=(sql:string,value:unknown)=>{ args.push(value); conditions.push(sql.replace('?',`$${args.length}`)); };
  if(f.canceladas!=='1') conditions.push("s.status<>'CANCELADA'");
  if(f.ano) add('s.ano_iso=?',f.ano);
  if(f.semana_id) add('s.id=?',f.semana_id);
  if(f.executivo_id) add('r.executivo_id=?',f.executivo_id);
  if(f.categoria) add('c.categoria=?',f.categoria);
  if(f.situacao_coleta) add('s.status=?',f.situacao_coleta);
  if(f.inicio) { add('s.data_inicio>=?::date',Temporal.PlainDate.from(f.inicio).subtract({days:Temporal.PlainDate.from(f.inicio).dayOfWeek-1}).toString()); add('s.data_inicio<=?::date',f.fim); }
  if(f.busca){args.push(f.busca);conditions.push(`(position(radar_nome_normalizado($${args.length}) IN radar_nome_normalizado(c.nome_conta))>0 OR EXISTS(SELECT 1 FROM projetos_anunciantes a WHERE a.conta_id=c.id AND position(radar_nome_normalizado($${args.length}) IN a.nome_normalizado)>0))`);}
  if(f.valor) conditions.push(`${accountOrder[f.valor]} IS NOT NULL`);
  return {args,where:conditions.join(' AND ')};
}
export async function history(db:PoolClient,f:Filters) {
  const {args,where}=historyWhere(f);
  const total=(await db.query(`SELECT count(*)::int AS total ${accountJoins} WHERE ${where}`,args)).rows[0].total;
  const items=(await db.query(`SELECT ${accountSelect} ${accountJoins} WHERE ${where} ORDER BY ${accountOrder[f.ordem]} ${f.direcao} NULLS LAST,c.id LIMIT $${args.length+1} OFFSET $${args.length+2}`,[...args,f.tamanho,(f.pagina-1)*f.tamanho])).rows;
  const summary=(await db.query(`SELECT count(DISTINCT radar_nome_normalizado(c.nome_conta))::int AS nomes_distintos,count(DISTINCT r.executivo_id)::int AS executivos,count(DISTINCT s.id) FILTER(WHERE s.status='ENCERRADA')::int AS semanas_encerradas ${accountJoins} WHERE ${where}`,args)).rows[0];
  const counts=(await db.query(`SELECT c.categoria,count(*)::int AS quantidade ${accountJoins} WHERE ${where} GROUP BY c.categoria`,args)).rows;
  return {total,pagina:f.pagina,tamanho:f.tamanho,itens:items,indicadores:summary,categorias:counts};
}
export async function timeline(db:PoolClient,id:string,f:Filters) {
  const target=(await db.query<AccountRow>(`SELECT ${accountSelect} ${accountJoins} WHERE c.id=$1 AND c.removida_em IS NULL AND ($2::uuid IS NULL OR r.executivo_id=$2) AND ($3 OR s.status<>'CANCELADA')`,[id,f.executivo_id??null,f.canceladas==='1'])).rows[0];
  if(!target) throw new HttpError(404,'Registro não encontrado.');
  const cte=`WITH RECURSIVE lineage(id) AS (SELECT id FROM contas_radar WHERE id=$1 UNION SELECT next.id FROM lineage l JOIN contas_radar root ON root.id=l.id JOIN contas_radar next ON next.conta_origem_id=root.id OR next.id=root.conta_origem_id JOIN respostas_semanais nr ON nr.id=next.resposta_id WHERE nr.executivo_id=$2), entries AS (SELECT ${accountSelect},CASE WHEN c.id IN (SELECT id FROM lineage) THEN 'Vínculo de origem' ELSE 'Nome normalizado' END AS associacao ${accountJoins} WHERE c.removida_em IS NULL AND r.executivo_id=$2 AND (c.id IN (SELECT id FROM lineage) OR radar_nome_normalizado(c.nome_conta)=$3) AND ($4 OR s.status<>'CANCELADA'))`;
  const args=[id,target.executivo_id,target.nome_normalizado,f.canceladas==='1'];
  const summary=(await db.query(`${cte} SELECT count(*)::int AS total,max(data_inicio) AS ultima_ocorrencia FROM entries`,args)).rows[0];
  const items=(await db.query(`${cte}, changes AS (SELECT *,lag(to_jsonb(entries)) OVER(ORDER BY data_inicio,id) AS anterior,
    count(*) OVER(PARTITION BY semana_id) AS ocorrencias_na_semana FROM entries)
    SELECT *,CASE WHEN anterior IS NULL THEN ARRAY['Primeira ocorrência disponível']
      WHEN ocorrencias_na_semana>1 OR semana_id::text=anterior->>'semana_id' THEN ARRAY['Múltiplos registros na semana: comparação ambígua']
      ELSE array_remove(ARRAY[
        CASE WHEN categoria IS DISTINCT FROM anterior->>'categoria' THEN 'Categoria' END,
        CASE WHEN nome_conta IS DISTINCT FROM anterior->>'nome_conta' THEN 'Nome' END,
        CASE WHEN observacao IS DISTINCT FROM anterior->>'observacao' THEN 'Observação' END,
        CASE WHEN valor_atual_mensal IS DISTINCT FROM anterior->>'valor_atual_mensal' OR valor_potencial_mensal IS DISTINCT FROM anterior->>'valor_potencial_mensal' OR valor_campanha IS DISTINCT FROM anterior->>'valor_campanha' THEN 'Valores' END],NULL) END AS alteracoes
    FROM changes ORDER BY data_inicio DESC,id LIMIT $5 OFFSET $6`,[...args,f.tamanho,(f.pagina-1)*f.tamanho])).rows.map(({anterior:_anterior,...row})=>{void _anterior;return row;});
  return {conta:target,...summary,itens:items};
}
