import { z } from 'zod';
import type { PoolClient } from 'pg';
import type { User } from '../security.js';
import { HttpError } from '../validation.js';
import { parseFilters } from '../analytics/filters.js';
import { dashboard } from '../analytics/service.js';
import { accountJoins, accountSelect } from '../analytics/sql.js';

export const sections=['capa','panorama','oportunidades','projetos','travadas','potencial','novas','financeiro','evolucao','comparativo','resumo','preenchimento','encerramento'] as const;
const categorySections={oportunidades:'OPORTUNIDADES',projetos:'PROJETOS_ESPECIAIS',travadas:'CONTAS_TRAVADAS',potencial:'POTENCIAL_INVESTIMENTO',novas:'NOVAS_CONTAS_RADAR'};
export const presentationSchema=z.object({
  ano:z.coerce.number().int().min(1).max(9999).optional(),semana_id:z.string().uuid().optional(),executivo_id:z.string().uuid().optional(),
  janela:z.enum(['4','8','12']).default('8'),canceladas:z.enum(['0','1']).default('0'),
  secoes:z.string().max(200).transform(value=>value.split(',')).pipe(z.array(z.enum(sections)).min(1).max(sections.length).refine(value=>new Set(value).size===value.length)).default([...sections]),
}).strict();

export async function presentation(db:PoolClient,query:unknown,user:User) {
  const input=presentationSchema.parse(query);const {secoes,...base}=input;
  const filters=parseFilters(base,user);const selected=new Set<string>(secoes);
  const result=await dashboard(db,filters,10000,{evolution:selected.has('evolucao'),top:false,comparison:selected.has('comparativo')});
  if(!result.semana) return {semana:null,consultado_em:new Date().toISOString(),secoes};
  const week=result.semana;
  const executive=filters.executivo_id?(await db.query(`SELECT coalesce(p.nome_snapshot,e.nome) AS nome FROM executivos e LEFT JOIN participantes_semana p ON p.executivo_id=e.id AND p.semana_id=$2 WHERE e.id=$1`,[filters.executivo_id,week.id])).rows[0]:null;
  if(filters.executivo_id&&!executive) throw new HttpError(404,'Executivo não encontrado.');
  const categories=Object.entries(categorySections).filter(([key])=>selected.has(key)).map(([,category])=>category);
  const records=categories.length?(await db.query(`SELECT ${accountSelect} ${accountJoins}
    WHERE s.id=$1 AND c.removida_em IS NULL AND ($2::uuid IS NULL OR r.executivo_id=$2) AND c.categoria=ANY($3::text[])
    ORDER BY p.nome_snapshot,r.executivo_id,c.ordem,c.id LIMIT 10001`,[week.id,filters.executivo_id??null,categories])).rows:undefined;
  if(records&&records.length>10000) throw new HttpError(413,'Esta apresentação excede 10.000 contas. Selecione um executivo ou menos categorias para apresentar todos os registros do escopo.');
  const participants=selected.has('preenchimento')?(await db.query(`SELECT p.executivo_id,p.nome_snapshot AS nome,
    CASE WHEN r.id IS NOT NULL THEN 'Respondido' WHEN p.dispensado THEN 'Dispensado' ELSE 'Pendente' END AS situacao
    FROM participantes_semana p LEFT JOIN respostas_semanais r ON r.participante_id=p.id
    WHERE p.semana_id=$1 AND ($2::uuid IS NULL OR p.executivo_id=$2) ORDER BY p.nome_snapshot,p.executivo_id LIMIT 10001`,[week.id,filters.executivo_id??null])).rows:undefined;
  if(participants&&participants.length>10000) throw new HttpError(413,'Há mais de 10.000 participantes. Refine a apresentação por executivo.');
  const response={semana:week,consultado_em:new Date().toISOString(),secoes,escopo:{executivo_id:filters.executivo_id??null,nome:executive?.nome??'Visão consolidada',perfil:user.perfil},
    preenchimento:result.preenchimento,
    ...(selected.has('panorama')||selected.has('financeiro')||selected.has('resumo')?{totais:result.totais}:{}),
    ...(selected.has('panorama')?{anterior:result.anterior}:{}),
    ...(selected.has('financeiro')?{nomes_sobrepostos:result.nomes_sobrepostos}:{}),
    ...(selected.has('resumo')?{resumo:result.resumo}:{}),
    ...(selected.has('evolucao')?{evolucao:result.evolucao}:{}),
    ...(selected.has('comparativo')?{comparativo:result.comparativo}:{}),
    ...(records?{contas:records}:{}),...(participants?{participantes:participants}:{}),
  };
  if(Buffer.byteLength(JSON.stringify(response),'utf8')>8*1024*1024) throw new HttpError(413,'O conteúdo excede 8 MiB. Selecione um executivo ou menos seções; nenhum registro será omitido.');
  return response;
}
