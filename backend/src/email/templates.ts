import { cents,decimal } from '../radar/validation.js';
export interface MailAccount {modelo_financeiro?:1|2;valor_atual?:string|null;possivel_aumento?:string|null;anunciantes?:string[]}
export interface MailContent {versao?:number}
export interface MailAccount {categoria:string;nome_conta:string;observacao:string|null;valor_atual_mensal:string|null;valor_potencial_mensal:string|null;valor_campanha:string|null}
export interface MailContent {nome:string;semana:number;ano:number;inicio:string;fim:string;encerramento:string;timezone:string;link?:string;individual?:boolean;enviado?:string;contas?:MailAccount[]}
export const escapeHtml=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const br=(date:string)=>date.split('-').reverse().join('/');
export const money=(value:string|null)=>{if(value===null)return 'Não informado';const amount=cents(value);return `R$ ${(amount/100n).toLocaleString('pt-BR')},${(amount%100n).toString().padStart(2,'0')}`;};
function weekSubject(type:string,week:Pick<MailContent,'semana'|'inicio'|'fim'>){const prefix=type==='LEMBRETE_PREENCHIMENTO'?'Lembrete | ':type==='CONFIRMACAO_RESPOSTA'?'Confirmação de envio | ':'';return `${prefix}Radar Comercial | Semana ${week.semana} – ${br(week.inicio).slice(0,5)} a ${br(week.fim)}`;}
export function subject(type:string,data:Pick<MailContent,'nome'|'semana'|'inicio'|'fim'>){
  const name=data.nome.replace(/[\r\n\t]+/g,' ').trim();
  return `${weekSubject(type,data)} | ${name}`;
}
export function renderMail(type:string,data:MailContent){
  const dateTime=(value:string)=>new Intl.DateTimeFormat('pt-BR',{timeZone:data.timezone,dateStyle:'short',timeStyle:'short'}).format(new Date(value));
  const lines=[`Olá, ${data.nome}!`,'',`Radar Comercial — Semana ${data.semana} de ${data.ano}`,`Período comercial: ${br(data.inicio)} a ${br(data.fim)}.`,''];
  if(type==='CONFIRMACAO_RESPOSTA'){
    lines.push('Seu Radar Comercial foi registrado com sucesso.',`Data e horário do envio: ${dateTime(data.enviado!)}.`,'Confira abaixo as informações registradas.','');
    if(!data.contas?.length)lines.push('Foi recebida uma resposta sem registros comerciais.','');
    const labels:Record<string,string>={OPORTUNIDADES:'OPORTUNIDADES',CONTAS_TRAVADAS:'CONTAS TRAVADAS',POTENCIAL_INVESTIMENTO:'POTENCIAL PARA AUMENTAR O INVESTIMENTO',NOVAS_CONTAS_RADAR:'CONTAS QUE ENTRARAM NO RADAR'};
    if(data.versao===2){labels.PROJETOS_ESPECIAIS='PROJETOS ESPECIAIS ENVIADOS NESSA SEMANA';labels.NOVAS_CONTAS_RADAR='CONTAS NOVAS QUE ENTRARAM NO RADAR';}
    for(const [category,label] of Object.entries(labels)){lines.push(label);const accounts=(data.contas??[]).filter(item=>item.categoria===category);if(!accounts.length)lines.push('Nenhum registro informado.');
      for(const item of accounts){lines.push(item.nome_conta,item.observacao??'Sem observação.');if(item.anunciantes?.length)lines.push(`Anunciantes: ${item.anunciantes.join(', ')}`);if(category==='POTENCIAL_INVESTIMENTO'&&item.modelo_financeiro===2){
        const current=item.valor_atual??null,increase=item.possivel_aumento??null;
        const total=current!==null&&increase!==null?decimal(cents(current)+cents(increase)):null;
        lines.push(`Valor atual: ${money(current)}`,`Possível aumento: ${money(increase)}`,`Investimento potencial total: ${money(total)}`);
      }else if(category==='POTENCIAL_INVESTIMENTO'){
        const increment=item.valor_atual_mensal!==null&&item.valor_potencial_mensal!==null?decimal(cents(item.valor_potencial_mensal)-cents(item.valor_atual_mensal)):null;
        lines.push(`Investimento mensal atual: ${money(item.valor_atual_mensal)}`,`Investimento mensal potencial: ${money(item.valor_potencial_mensal)}`,`Incremento mensal estimado: ${money(increment)}`,`Campanha pontual: ${money(item.valor_campanha)}`);
      }lines.push('');}lines.push('');}
    lines.push('Caso seja necessário realizar alguma alteração, entre em contato com o administrador.');
  }else{
    lines.push(type==='LEMBRETE_PREENCHIMENTO'?'Seu Radar Comercial ainda está pendente. Pedimos, por gentileza, o preenchimento.':'Está disponível o formulário do Radar Comercial. Solicitamos o preenchimento das categorias: Oportunidades; Contas travadas; Potencial para aumentar o investimento; Contas que entraram no radar.',`Prazo de preenchimento: ${dateTime(data.encerramento)}.`,data.individual?'O link é pessoal e temporário. Não compartilhe.':'O formulário geral não comprova a identidade de quem responde.');
    if(type==='LEMBRETE_PREENCHIMENTO')lines.push('Caso já tenha enviado suas informações recentemente, desconsidere esta mensagem.');
  }
  if(data.versao===2&&type!=='CONFIRMACAO_RESPOSTA')lines.push('Inclua os projetos especiais enviados nessa semana e as contas novas que entraram no radar.');
  lines.push('','Obrigado!','Equipe Comercial | Metrópoles','Mensagem automática do Radar Comercial.');
  const text=lines.join('\n')+(data.link?`\n\nPreencher Radar Comercial: ${data.link}`:'');
  const html=`<!doctype html><html lang="pt-BR"><head><title>${escapeHtml(weekSubject(type,data))}</title><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"></head><body style="margin:0;background:#f5f6f8;font-family:Arial,sans-serif;color:#171717"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 10px"><table role="presentation" width="640" style="width:100%;max-width:640px;background:#fff;border-collapse:collapse"><tr><td style="background:#b71925;color:#fff;padding:24px;font-size:22px">METRÓPOLES | COMERCIAL<br><strong>Radar Comercial</strong></td></tr><tr><td style="padding:24px;font-size:16px;line-height:1.6;overflow-wrap:anywhere">${escapeHtml(lines.join('\n')).replaceAll('\n','<br>')}${data.link?`<p style="margin:28px 0"><a href="${escapeHtml(data.link)}" style="display:inline-block;background:#92141d;color:white;text-decoration:none;padding:14px 24px;border-radius:4px">Preencher Radar Comercial</a></p>`:''}</td></tr><tr><td style="padding:18px 24px;background:#eee;color:#555;font-size:12px">Mensagem automática · Radar Comercial | Metrópoles</td></tr></table></td></tr></table></body></html>`;
  return {subject:subject(type,data),text,html};
}
