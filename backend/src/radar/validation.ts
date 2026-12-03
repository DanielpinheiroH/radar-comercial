import { z } from 'zod';
export const categories = ['OPORTUNIDADES','PROJETOS_ESPECIAIS','CONTAS_TRAVADAS','POTENCIAL_INVESTIMENTO','NOVAS_CONTAS_RADAR'] as const;
export const cents = (value: string) => BigInt(value.split('.')[0]!) * 100n + BigInt((value.split('.')[1] ?? '').padEnd(2, '0'));
export const decimal = (value: bigint) => `${value / 100n}.${(value % 100n).toString().padStart(2, '0')}`;
const money = z.string().regex(/^(0|[1-9]\d{0,13})(\.\d{1,2})?$/, 'Informe um valor positivo com até duas casas decimais.').nullable().optional().transform(value => value == null ? null : decimal(cents(value)));
export const normalizeAdvertiser=(value:string)=>value.trim().replace(/\s+/g,' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const account = z.object({ nome_conta: z.string().trim().min(1).max(200), observacao: z.string().max(5000).nullable().optional().transform(value => value || null), valor_atual_mensal: money, valor_potencial_mensal: money, valor_campanha: money, conta_origem_id: z.string().uuid().nullable().optional().transform(value => value ?? null), modelo_financeiro:z.union([z.literal(1),z.literal(2)]).default(1),valor_atual:money,possivel_aumento:money,anunciantes:z.array(z.string().trim().min(1).max(200)).max(100).default([]) }).strict();
export const groupsSchema = z.object({
  OPORTUNIDADES: z.array(account).max(100), PROJETOS_ESPECIAIS:z.array(account).max(100).default([]), CONTAS_TRAVADAS: z.array(account).max(100), POTENCIAL_INVESTIMENTO: z.array(account).max(100), NOVAS_CONTAS_RADAR: z.array(account).max(100),
}).strict().superRefine((groups, ctx) => {
  for (const category of categories) groups[category].forEach((item, index) => {
    const issue=(message:string)=>ctx.addIssue({code:'custom',path:[category,index],message});
    if(category==='PROJETOS_ESPECIAIS'&&!item.anunciantes.length)issue('Informe pelo menos um anunciante por projeto.');
    if(category!=='PROJETOS_ESPECIAIS'&&item.anunciantes.length)issue('Anunciantes vinculados pertencem a projetos especiais.');
    if(new Set(item.anunciantes.map(normalizeAdvertiser)).size!==item.anunciantes.length)issue('Remova os anunciantes duplicados neste projeto.');
    if(category!=='POTENCIAL_INVESTIMENTO'&&(item.valor_atual!==null||item.possivel_aumento!==null))issue('Valores pertencem à categoria de potencial.');
    if(item.modelo_financeiro===1&&(item.valor_atual!==null||item.possivel_aumento!==null))issue('Use o modelo v2 para as novas estimativas.');
    if(item.modelo_financeiro===2&&[item.valor_atual_mensal,item.valor_potencial_mensal,item.valor_campanha].some(value=>value!==null))issue('Não misture valores históricos com estimativas v2.');
    if (category !== 'POTENCIAL_INVESTIMENTO' && [item.valor_atual_mensal,item.valor_potencial_mensal,item.valor_campanha].some(value => value !== null)) ctx.addIssue({ code: 'custom', path: [category,index], message: 'Valores financeiros pertencem à categoria de potencial de investimento.' });
    if (item.valor_atual_mensal !== null && item.valor_potencial_mensal !== null && cents(item.valor_potencial_mensal) < cents(item.valor_atual_mensal)) ctx.addIssue({ code: 'custom', path: [category,index], message: 'Revise o potencial: ele deve ser maior ou igual ao investimento atual, ou deixe as estimativas em branco.' });
  });
});
export type Groups = z.infer<typeof groupsSchema>;
export const submissionSchema = z.object({ semana_id: z.string().uuid(), executivo_id: z.string().uuid(), contas: groupsSchema, confirmar_sem_contas: z.boolean().optional() }).strict();
export const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/);
export const newWeekSchema = z.object({ data_referencia: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), abertura_local: localDateTime.optional(), encerramento_local: localDateTime.optional() }).strict();
export const confirmSchema = z.object({ confirmar: z.literal(true), encerramento_local: localDateTime.optional() }).strict();
export const noAccounts = (groups: Groups) => categories.every(category => groups[category].length === 0);
