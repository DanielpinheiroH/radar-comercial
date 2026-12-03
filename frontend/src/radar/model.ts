export const categories = ['OPORTUNIDADES','PROJETOS_ESPECIAIS','CONTAS_TRAVADAS','POTENCIAL_INVESTIMENTO','NOVAS_CONTAS_RADAR'] as const;
export type Category = typeof categories[number];
export const labels: Record<Category,string> = { OPORTUNIDADES: 'Oportunidades', PROJETOS_ESPECIAIS:'Projetos especiais enviados nessa semana', CONTAS_TRAVADAS: 'Contas travadas', POTENCIAL_INVESTIMENTO: 'Potencial para aumentar o investimento', NOVAS_CONTAS_RADAR: 'Contas novas que entraram no radar' };
export interface Account { id?: string; categoria?: Category; nome_conta: string; observacao: string | null; valor_atual_mensal: string | null; valor_potencial_mensal: string | null; valor_campanha: string | null; conta_origem_id: string | null; incremento_mensal?: string | null }
export type Groups = Record<Category,Account[]>;
export const emptyGroups = (): Groups => ({ OPORTUNIDADES: [], PROJETOS_ESPECIAIS:[], CONTAS_TRAVADAS: [], POTENCIAL_INVESTIMENTO: [], NOVAS_CONTAS_RADAR: [] });
export interface Account {modelo_financeiro?:1|2;valor_atual?:string|null;possivel_aumento?:string|null;anunciantes?:string[]}
export interface Week {versao_formulario?:1|2}
export const potentialTotal=(account:Account)=>account.valor_atual!=null&&account.possivel_aumento!=null?`${(toCents(account.valor_atual)+toCents(account.possivel_aumento))/100n}.${((toCents(account.valor_atual)+toCents(account.possivel_aumento))%100n).toString().padStart(2,'0')}`:null;
export const growth=(account:Account)=>account.valor_atual!=null&&account.possivel_aumento!=null&&toCents(account.valor_atual)>0n?Number(toCents(account.possivel_aumento)*10000n/toCents(account.valor_atual))/100:null;
export interface Week { disparo_em?:string; lembrete_em?:string|null; lembrete_habilitado?:boolean; suspensa?:boolean; id: string; ano_iso: number; semana_iso: number; data_inicio: string; data_fim: string; abertura_em: string; encerramento_em: string; timezone: string; status: 'PROGRAMADA'|'ABERTA'|'ENCERRADA'|'CANCELADA'; participantes?: number; respostas?: number; pendentes?: number; taxa?: string }
export interface Participant { id: string; executivo_id: string; nome_snapshot: string; dispensado: boolean; situacao: string; resposta_id: string | null; enviado_em: string | null; quantidade_contas: number }
export interface RadarResponse { id: string; nome_snapshot: string; executivo_id: string; enviado_em: string; atualizado_em: string; contas: Account[] }
export interface Receipt { nome: string; semana: Week; enviado_em: string; quantidades: Record<Category,number> }
export const dateBR = (value: string) => value.split('-').reverse().join('/');
export const weekLabel = (week: Week) => `Semana ${week.semana_iso} — ${week.ano_iso}`;
export const period = (week: Week) => `${dateBR(week.data_inicio)} a ${dateBR(week.data_fim)}`;
export const timestamp = (value: string, timezone: string) => new Intl.DateTimeFormat('pt-BR',{ timeZone: timezone,dateStyle: 'short',timeStyle: 'short' }).format(new Date(value));
export function localInput(value: string, timezone: string) {
  const parts = new Intl.DateTimeFormat('sv-SE',{ timeZone: timezone,year: 'numeric',month: '2-digit',day: '2-digit',hour: '2-digit',minute: '2-digit',hourCycle: 'h23' }).formatToParts(new Date(value));
  const get = (name: string) => parts.find(part => part.type===name)?.value;
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}
export const toCents = (value: string) => BigInt(value.split('.')[0]!) * 100n + BigInt((value.split('.')[1] ?? '').padEnd(2,'0'));
export function currency(value: string | null) {
  if (value === null) return 'Não informado';
  const cents = toCents(value); return `R$ ${(cents/100n).toLocaleString('pt-BR')},${(cents%100n).toString().padStart(2,'0')}`;
}
export const increment = (account: Account) => {
  if (!account.valor_atual_mensal || !account.valor_potencial_mensal) return null;
  const value = toCents(account.valor_potencial_mensal)-toCents(account.valor_atual_mensal);
  if (value<0n) return null;
  return `${value/100n}.${(value%100n).toString().padStart(2,'0')}`;
};
export function validateGroups(groups: Groups) {
  for (const category of categories) for (const account of groups[category]) {
    if(category==='PROJETOS_ESPECIAIS'){
      if(!account.nome_conta.trim())throw new Error('Informe o nome do projeto especial.');
      const names=(account.anunciantes??[]).map(value=>value.trim().replace(/\s+/g,' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase());
      if(!names.length)throw new Error(`Informe pelo menos um anunciante para o projeto “${account.nome_conta}”.`);
      if(!names.length||names.some(name=>!name)||new Set(names).size!==names.length)throw new Error('Informe anunciantes sem nomes vazios ou duplicados em cada projeto.');
    }
    if (!account.nome_conta.trim()) throw new Error(`Informe o nome de cada conta em ${labels[category]}.`);
    if (account.valor_atual_mensal && account.valor_potencial_mensal && toCents(account.valor_potencial_mensal)<toCents(account.valor_atual_mensal)) throw new Error('Revise o potencial de investimento ou deixe as estimativas em branco para registrar somente a observação.');
  }
}
export function groupAccounts(accounts: Account[]): Groups {
  const groups = emptyGroups();
  for (const account of accounts) {
    if (account.categoria) groups[account.categoria].push({ modelo_financeiro:account.modelo_financeiro,valor_atual:account.valor_atual,possivel_aumento:account.possivel_aumento,anunciantes:account.anunciantes,nome_conta: account.nome_conta, observacao: account.observacao, valor_atual_mensal: account.valor_atual_mensal, valor_potencial_mensal: account.valor_potencial_mensal, valor_campanha: account.valor_campanha, conta_origem_id: account.conta_origem_id });
  }
  return groups;
}

export function sumReviewValues(values:(string|null|undefined)[]){
  const informed=values.filter((value):value is string=>value!=null);
  if(!informed.length)return null;
  const cents=informed.reduce((sum,value)=>sum+toCents(value),0n);
  return `${cents/100n}.${(cents%100n).toString().padStart(2,'0')}`;
}
