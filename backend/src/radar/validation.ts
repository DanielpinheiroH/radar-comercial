import { z } from 'zod';
export const categories = ['OPORTUNIDADES','CONTAS_TRAVADAS','POTENCIAL_INVESTIMENTO','NOVAS_CONTAS_RADAR'] as const;
export const cents = (value: string) => BigInt(value.split('.')[0]!) * 100n + BigInt((value.split('.')[1] ?? '').padEnd(2, '0'));
export const decimal = (value: bigint) => `${value / 100n}.${(value % 100n).toString().padStart(2, '0')}`;
const money = z.string().regex(/^(0|[1-9]\d{0,13})(\.\d{1,2})?$/, 'Informe um valor positivo com até duas casas decimais.').nullable().optional().transform(value => value == null ? null : decimal(cents(value)));
const account = z.object({ nome_conta: z.string().trim().min(1).max(200), observacao: z.string().max(5000).nullable().optional().transform(value => value || null), valor_atual_mensal: money, valor_potencial_mensal: money, valor_campanha: money, conta_origem_id: z.string().uuid().nullable().optional().transform(value => value ?? null) }).strict();
export const groupsSchema = z.object({
  OPORTUNIDADES: z.array(account), CONTAS_TRAVADAS: z.array(account), POTENCIAL_INVESTIMENTO: z.array(account), NOVAS_CONTAS_RADAR: z.array(account),
}).strict().superRefine((groups, ctx) => {
  for (const category of categories) groups[category].forEach((item, index) => {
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
