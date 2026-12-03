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
const categories=[
  ['OPORTUNIDADES','Oportunidades'],
  ['PROJETOS_ESPECIAIS','Projetos especiais enviados nessa semana'],
  ['CONTAS_TRAVADAS','Contas travadas'],
  ['POTENCIAL_INVESTIMENTO','Potencial para aumentar o investimento'],
  ['NOVAS_CONTAS_RADAR','Contas novas que entraram no radar'],
] as const;
const signature='Daniel Henrique | Equipe Comercial | Metrópoles';
const footer='Mensagem automática · Radar Comercial | Metrópoles';
const paragraph=(content:string)=>`<p style="margin:0 0 16px;font-size:16px;line-height:1.6">${content}</p>`;
const table=(content:string,style='')=>`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;border-spacing:0;font-family:Arial,Helvetica,sans-serif;${style}">${content}</table>`;
function greetingName(name:string){
  const clean=name.trim().replace(/\s+/g,' ');
  if(clean!==clean.toLocaleUpperCase('pt-BR'))return clean;
  return clean.toLocaleLowerCase('pt-BR').split(' ').map((part,index)=>index>0&&['da','de','do','das','dos','e'].includes(part)?part:part.charAt(0).toLocaleUpperCase('pt-BR')+part.slice(1)).join(' ');
}
function financialLines(item:MailAccount){
  if(item.modelo_financeiro!==2){
    const increment=item.valor_atual_mensal!==null&&item.valor_potencial_mensal!==null?decimal(cents(item.valor_potencial_mensal)-cents(item.valor_atual_mensal)):null;
    return [['Investimento mensal atual',money(item.valor_atual_mensal)],['Investimento mensal potencial',money(item.valor_potencial_mensal)],['Incremento mensal estimado',money(increment)],['Campanha pontual',money(item.valor_campanha)]];
  }
  const current=item.valor_atual??null,increase=item.possivel_aumento??null;
  const total=current!==null&&increase!==null?decimal(cents(current)+cents(increase)):null;
  const growth=current!==null&&increase!==null&&cents(current)>0n?`${decimal(cents(increase)*10000n/cents(current)).replace('.',',')}%`:'Não calculável';
  return [['Investimento atual',money(current)],['Possível aumento',money(increase)],['Investimento total potencial',money(total)],['Crescimento potencial',growth]];
}
export function renderMail(type:string,data:MailContent){
  const confirmation=type==='CONFIRMACAO_RESPOSTA',reminder=type==='LEMBRETE_PREENCHIMENTO';
  const subtitle=confirmation?'Confirmação de preenchimento':reminder?'Lembrete de preenchimento':'Acompanhamento semanal';
  const dateTime=(value:string)=>new Intl.DateTimeFormat('pt-BR',{timeZone:data.timezone,dateStyle:'short',timeStyle:'short'}).format(new Date(value));
  const period=`${br(data.inicio)} a ${br(data.fim)}`;
  const hello=`Olá, ${greetingName(data.nome)}!`;
  const deadline=dateTime(data.encerramento);
  const lines=['METRÓPOLES | COMERCIAL','Radar Comercial',subtitle,'',hello,''];
  let body='';
  if(confirmation){
    const sent=dateTime(data.enviado!);
    body+=table(`<tr><td style="padding:16px;background:#F0FDF4;border:1px solid #BBF7D0;border-radius:8px;color:#15803D"><h2 style="margin:0 0 6px;font-size:21px;line-height:1.3">Radar registrado com sucesso!</h2><p style="margin:0;font-size:15px;line-height:1.5">Data e horário do envio: ${escapeHtml(sent)}.</p></td></tr>`,'margin-bottom:20px;');
    body+=paragraph(`<strong>${escapeHtml(hello)}</strong>`)+paragraph('Confira abaixo as informações registradas no seu Radar Comercial.');
    lines.push('Radar registrado com sucesso!',`Data e horário do envio: ${sent}.`,'Confira abaixo as informações registradas no seu Radar Comercial.','');
  }else{
    const intro=reminder?'Seu Radar Comercial ainda está pendente. Por gentileza, compartilhe as movimentações desta semana até o prazo abaixo.':'Está na hora de atualizar seu Radar Comercial. Compartilhe as principais movimentações comerciais desta semana.';
    body+=paragraph(`<strong>${escapeHtml(hello)}</strong>`)+paragraph(escapeHtml(intro));lines.push(intro,'');
  }
  body+=table(`<tr><td style="padding:18px;background:#F4F4F5;border:1px solid #E4E4E7;border-radius:8px"><p style="margin:0 0 6px;font-size:18px;font-weight:bold">Semana ${escapeHtml(String(data.semana))} · ${escapeHtml(String(data.ano))}</p><p style="margin:0;font-size:15px;line-height:1.6">Período de referência: ${escapeHtml(period)}</p>${confirmation?'':`<p style="margin:12px 0 0;font-size:16px;line-height:1.5;color:#B51227"><strong>Prazo de preenchimento: ${escapeHtml(deadline)}</strong></p>`}</td></tr>`,'margin-bottom:20px;');
  lines.push(`Radar Comercial — Semana ${data.semana} de ${data.ano}`,`Período comercial: ${period}.`,'');
  if(confirmation){
    const accounts=data.contas??[];
    const amounts=accounts.filter(item=>item.categoria==='POTENCIAL_INVESTIMENTO'&&item.modelo_financeiro===2&&item.possivel_aumento!=null).map(item=>item.possivel_aumento!);
    const increase=amounts.length?decimal(amounts.reduce((sum,value)=>sum+cents(value),0n)):null;
    const increaseColor=increase!==null&&cents(increase)>0n?'#15803D':'#18181B';
    body+=table(`<tr><td width="43%" valign="top" style="padding:14px;border:1px solid #E4E4E7;border-radius:8px"><p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:#71717A">Total de registros enviados</p><p style="margin:0;font-size:24px;font-weight:bold">${accounts.length}</p></td><td width="3%"></td><td width="54%" valign="top" style="padding:14px;border:1px solid #E4E4E7;border-radius:8px"><p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:#71717A">Possível aumento de investimento</p><p style="margin:0;font-size:20px;line-height:1.4;font-weight:bold;color:${increaseColor};word-wrap:break-word">${escapeHtml(money(increase))}</p></td></tr>`);
    const estimate='Estimativas comerciais, não receita realizada. O aumento consolidado soma somente valores informados do modelo atual. Valores históricos não entram nesse indicador.';
    body+=`<p style="margin:10px 0 20px;font-size:14px;line-height:1.5;color:#71717A">${estimate}</p>`;
    lines.push(`Total de registros enviados: ${accounts.length}`,`Possível aumento de investimento: ${money(increase)}`,estimate,'');
    if(!accounts.length){body+=paragraph('Foi recebida uma resposta sem registros comerciais.');lines.push('Foi recebida uma resposta sem registros comerciais.','');}
    for(const [category,label] of categories){
      const records=accounts.filter(item=>item.categoria===category);
      let rows=`<tr><td style="padding:14px 16px;background:#F4F4F5;border-bottom:1px solid #E4E4E7"><h2 style="margin:0;font-size:17px;line-height:1.4;color:#18181B">${label}</h2></td></tr>`;
      lines.push(label.toLocaleUpperCase('pt-BR'));
      if(!records.length){rows+='<tr><td style="padding:16px;font-size:15px;color:#71717A">Nenhum registro informado.</td></tr>';lines.push('Nenhum registro informado.');}
      records.forEach((item,index)=>{
        let record=`<h3 style="margin:0 0 8px;font-size:16px;line-height:1.5;word-wrap:break-word">${escapeHtml(item.nome_conta)}</h3>`;
        lines.push(item.nome_conta);
        if(item.anunciantes?.length){
          record+='<p style="margin:8px 0 6px;font-size:14px;color:#71717A">Anunciantes vinculados</p>'+table(item.anunciantes.map(name=>`<tr><td style="padding:4px 0;font-size:15px;line-height:1.5;word-wrap:break-word">• ${escapeHtml(name)}</td></tr>`).join(''));
          lines.push('Anunciantes:',...item.anunciantes.map(name=>`- ${name}`));
        }
        record+=`<p style="margin:8px 0 0;font-size:15px;line-height:1.6;color:#71717A;word-wrap:break-word">${escapeHtml(item.observacao??'Sem observação.').replaceAll('\n','<br>')}</p>`;
        lines.push(item.observacao??'Sem observação.');
        if(category==='POTENCIAL_INVESTIMENTO'){
          if(item.modelo_financeiro!==2){record+='<p style="margin:14px 0 6px;font-size:14px;font-weight:bold">Modelo histórico · valores mensais e campanha separados</p>';lines.push('Modelo histórico · valores mensais e campanha separados');}
          const values=financialLines(item);
          record+=table(values.map(([name,value])=>{
            const total=name==='Investimento total potencial';
            const positive=item.modelo_financeiro===2&&item.possivel_aumento!=null&&cents(item.possivel_aumento)>0n&&(name==='Possível aumento'||name==='Crescimento potencial'&&item.valor_atual!=null&&cents(item.valor_atual)>0n);
            return `<tr><td width="55%" valign="top" style="padding:10px 8px;border-top:1px solid #E4E4E7;font-size:14px;line-height:1.5;${total?'background:#F4F4F5;font-weight:bold;':''}">${escapeHtml(name!)}</td><td width="45%" valign="top" align="right" style="padding:10px 8px;border-top:1px solid #E4E4E7;font-size:15px;line-height:1.5;font-weight:bold;color:${positive?'#15803D':'#18181B'};word-wrap:break-word;${total?'background:#F4F4F5;':''}">${escapeHtml(value!)}</td></tr>`;
          }).join(''),'margin-top:14px;');
          lines.push(...values.map(([name,value])=>`${name}: ${value}`));
        }
        rows+=`<tr><td style="padding:16px;${index?'border-top:1px solid #E4E4E7;':''}">${record}</td></tr>`;lines.push('');
      });
      body+=table(rows,'margin-bottom:16px;border:1px solid #E4E4E7;border-radius:8px;');lines.push('');
    }
    const guidance='Caso seja necessário realizar alguma alteração, entre em contato com o administrador.';
    body+=table(`<tr><td style="padding:16px;background:#F4F4F5;border-radius:8px;font-size:15px;line-height:1.6">${guidance}</td></tr>`,'margin-top:4px;');lines.push(guidance);
  }else{
    body+=paragraph('Organize sua atualização nas cinco categorias:')+`<ol style="margin:0 0 20px;padding-left:24px;font-size:16px;line-height:1.6">${categories.map(([,label])=>`<li style="padding:3px 0">${label}.</li>`).join('')}</ol>`;
    lines.push(`Prazo de preenchimento: ${deadline}.`,...categories.map(([,label],index)=>`${index+1}. ${label}.`),'');
    if(data.link){body+=table(`<tr><td align="center" style="padding:4px 0 12px">${table(`<tr><td align="center" bgcolor="#C8102E" style="padding:16px 22px;background:#C8102E;border-radius:6px"><a href="${escapeHtml(data.link)}" style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;font-weight:bold;color:#FFFFFF;text-decoration:none;display:inline-block">Preencher Radar Comercial</a></td></tr>`,'max-width:320px;')}</td></tr>`);lines.push(`Preencher Radar Comercial: ${data.link}`);}
    const linkNotice=data.individual?'Seu link é pessoal e temporário. Não compartilhe.':'O formulário geral não comprova a identidade de quem responde.';
    body+=`<p style="margin:0 0 16px;text-align:center;font-size:14px;line-height:1.5;color:#71717A">${linkNotice}</p>`;lines.push(linkNotice);
    if(reminder){const note='Caso já tenha enviado suas informações recentemente, desconsidere esta mensagem.';body+=paragraph(note);lines.push(note);}
  }
  body+=`<p style="margin:24px 0 6px;font-size:15px;line-height:1.6">Atenciosamente,</p><p style="margin:0;font-size:15px;line-height:1.6;font-weight:bold">${signature}</p>`;
  lines.push('','Atenciosamente,',signature,'',footer);
  const html=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(weekSubject(type,data))}</title></head><body style="margin:0;padding:0;background:#F4F4F5;color:#18181B;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%">${table(`<tr><td align="center" style="padding:24px 8px"><!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->${table(`<tr><td bgcolor="#C8102E" style="padding:24px;background:#C8102E;color:#FFFFFF"><p style="margin:0 0 12px;font-size:14px;font-weight:bold;letter-spacing:1px">METRÓPOLES | COMERCIAL</p><h1 style="margin:0 0 8px;font-size:28px;line-height:1.2;color:#FFFFFF">Radar Comercial</h1><p style="margin:0;font-size:16px;line-height:1.5;color:#FFFFFF">${subtitle}</p></td></tr><tr><td style="padding:24px 20px;font-size:16px;line-height:1.6;word-wrap:break-word">${body}</td></tr><tr><td style="padding:18px 20px;border-top:1px solid #E4E4E7;text-align:center;font-size:14px;line-height:1.5;color:#71717A">${footer}</td></tr>`,'max-width:600px;background:#FFFFFF;border:1px solid #E4E4E7;')}<!--[if mso]></td></tr></table><![endif]--></td></tr>`,'background:#F4F4F5;')}</body></html>`;
  return {subject:subject(type,data),text:lines.join('\n'),html};
}
