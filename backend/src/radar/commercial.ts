import { z } from 'zod';
import type { PoolClient } from 'pg';
import { HttpError } from '../validation.js';
import { categories } from './validation.js';

export const selection = z.union([
  z.object({ semana: z.string().uuid() }).strict(),
  z.object({ ano: z.string().regex(/^\d{4}$/) }).strict(),
  z.object({ inicio: z.string().date(), fim: z.string().date() }).strict().refine(q=>q.inicio<=q.fim),
  z.object({}).strict()
]);
type Filter = z.infer<typeof selection>;
type Item = {
  category: typeof categories[number]; name:string; notes:string|null; advertisers:string;
  model:number; current:string|null; increase:string|null; monthly:string|null;
  target:string|null; campaign:string|null;
};
export type Person = {name:string; sent:string|null; exempt:boolean; items:Item[]};
export type Collection = {year:number; week:number; start:string; end:string; status:string; people:Person[]};

export async function collections(db:PoolClient, filter:Filter) {
  const id='semana' in filter ? filter.semana : null;
  const year='ano' in filter ? filter.ano : null;
  const range='inicio' in filter ? filter : null;
  // One statement keeps participation, account details and advertisers in the same snapshot.
  const {rows}=await db.query<Collection>(`
    SELECT s.ano_iso AS year,s.semana_iso AS week,s.data_inicio::text AS start,s.data_fim::text AS "end",s.status,
      ARRAY(SELECT json_build_object('name',p.nome_snapshot,'exempt',p.dispensado,
        'sent',to_char(r.enviado_em AT TIME ZONE s.timezone,'DD/MM/YYYY HH24:MI'),
        'items',ARRAY(SELECT json_build_object('category',c.categoria,'name',c.nome_conta,'notes',c.observacao,
          'advertisers',(SELECT string_agg(a.nome,'; ' ORDER BY a.ordem) FROM projetos_anunciantes a WHERE a.conta_id=c.id),
          'model',c.modelo_financeiro,'current',c.valor_atual::text,'increase',c.possivel_aumento::text,
          'monthly',c.valor_atual_mensal::text,'target',c.valor_potencial_mensal::text,'campaign',c.valor_campanha::text)
          FROM contas_radar c WHERE c.resposta_id=r.id AND c.removida_em IS NULL ORDER BY c.ordem,c.id))
        FROM participantes_semana p LEFT JOIN respostas_semanais r ON r.participante_id=p.id
        WHERE p.semana_id=s.id ORDER BY p.id) AS people
    FROM semanas_comerciais s WHERE s.status IN ('ABERTA','ENCERRADA')
      AND ($1::uuid IS NULL OR s.id=$1) AND ($2::int IS NULL OR s.ano_iso=$2)
      AND ($3::date IS NULL OR (s.data_fim >= $3 AND s.data_inicio <= $4::date))
    ORDER BY s.ano_iso,s.semana_iso`,[id,year,range?.inicio??null,range?.fim??null]);
  if(id&&!rows.length) throw new HttpError(404,'Selecione uma semana aberta ou encerrada.');
  for(const w of rows) w.people.sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
  const suffix=year ? '_'+year : range ? '_'+range.inicio+'_a_'+range.fim : '';
  const filename='Radar_Comercial_'+(id ? rows[0]!.year+'_Semana_'+String(rows[0]!.week).padStart(2,'0') : 'Consolidado'+suffix)+'.xlsx';
  return {rows,filename,individual:!!id,period:year || (range ? br(range.inicio)+' a '+br(range.fim) : 'Todas as semanas')};
}
export const br=(date:string)=>date.split('-').reverse().join('/');
