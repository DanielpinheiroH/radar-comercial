import { z } from 'zod';
import { Temporal } from '@js-temporal/polyfill';
import type { User } from '../security.js';
import { HttpError } from '../validation.js';
import { categories } from '../radar/validation.js';
export const filterSchema = z.object({
  ano: z.coerce.number().int().min(1).max(9999).optional(),
  semana_id: z.string().uuid().optional(), executivo_id: z.string().uuid().optional(),
  categoria: z.enum(categories).optional(), janela: z.enum(['4','8','12']).default('8'),
  inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), fim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  canceladas: z.enum(['0','1']).default('0'), situacao_coleta: z.enum(['PROGRAMADA','ABERTA','ENCERRADA','CANCELADA']).optional(),
  busca: z.string().trim().max(200).default(''), busca_executivo: z.string().trim().max(160).default(''),
  situacao: z.enum(['Respondido','Pendente','Dispensado']).optional(),
  pagina: z.coerce.number().int().min(1).max(100000).default(1),
  tamanho: z.coerce.number().refine(value => [10,25,50,100].includes(value)).default(25),
  ordem: z.enum(['atual_v2','aumento_v2','total_v2','semana','conta','executivo','categoria','atual','potencial','incremento','campanha','total','situacao']).default('semana'),
  direcao: z.enum(['asc','desc']).default('desc'),
  valor: z.enum(['potencial','incremento','campanha']).optional(),
}).strict();
export type Filters = z.infer<typeof filterSchema>;
export function parseFilters(query: unknown, user: User): Filters {
  const filters = filterSchema.parse(query);
  if (user.perfil === 'EXECUTIVO') {
    if (!user.executivo_id || (filters.executivo_id && filters.executivo_id !== user.executivo_id)) throw new HttpError(403,'Você só pode consultar os próprios registros.');
    filters.executivo_id = user.executivo_id;
  }
  if (filters.situacao_coleta === 'CANCELADA') filters.canceladas='1';
  if (!!filters.inicio !== !!filters.fim) throw new HttpError(400,'Informe o início e o fim do período personalizado.');
  if (filters.inicio && filters.fim) {
    try {
      const start=Temporal.PlainDate.from(filters.inicio); const end=Temporal.PlainDate.from(filters.fim);
      const firstMonday=start.subtract({days:start.dayOfWeek-1});
      const lastMonday=end.subtract({days:end.dayOfWeek-1});
      if (start.year<1 || end.year<1 || Temporal.PlainDate.compare(start,end)>0 || firstMonday.until(lastMonday).days>721) throw new Error();
    } catch { throw new HttpError(400,'Use um intervalo válido de até 104 semanas.'); }
  }
  return filters;
}
export function range(filters: Filters, monday: string) {
  const start=Temporal.PlainDate.from(filters.inicio ?? monday);
  const end=Temporal.PlainDate.from(filters.fim ?? monday);
  return { inicio: (filters.inicio ? start.subtract({days:start.dayOfWeek-1}) : start.subtract({weeks:Number(filters.janela)-1})).toString(), fim:end.subtract({days:end.dayOfWeek-1}).toString() };
}
