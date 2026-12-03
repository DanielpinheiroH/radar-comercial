import { useEffect, useRef, useState } from 'react';
import { Target, BriefcaseBusiness, Lock, TrendingUp, Radar, Plus, Trash2 } from 'lucide-react';
import { Field } from '../ui';
import { categories, currency, potentialTotal, growth, increment, labels, toCents, type Account, type Groups, type Category } from './model';
const icons = { OPORTUNIDADES: Target, PROJETOS_ESPECIAIS:BriefcaseBusiness, CONTAS_TRAVADAS: Lock, POTENCIAL_INVESTIMENTO: TrendingUp, NOVAS_CONTAS_RADAR: Radar };
function Advertisers({value,onChange}:{value:string[];onChange:(names:string[])=>void}){
  const [text,setText]=useState('');const [error,setError]=useState('');const addButton=useRef<HTMLButtonElement>(null);
  const add=(explicit=true)=>{const name=text.trim().replace(/\s+/g,' ');const normalized=(s:string)=>s.trim().replace(/\s+/g,' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();if(!name){if(explicit)setError('Digite o nome do anunciante.');return;}if(!value.some(item=>normalized(item)===normalized(name)))onChange([...value,name]);setText('');setError('');};
  // Commit before navigation/validation; the explicit Add button commits in its own click.
  return <div><Field label="Anunciantes do projeto"><input maxLength={200} value={text} onChange={e=>{setText(e.target.value);setError('');}} onBlur={e=>{if(e.relatedTarget!==addButton.current)add(false);}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();add();}}}/></Field><button ref={addButton} type="button" onClick={()=>add()}>Adicionar anunciante</button>{error&&<p role="alert">{error}</p>}<ul className="advertiser-chips">{value.map((name,index)=><li key={index}>{name}<button type="button" aria-label={`Remover anunciante ${name}`} onClick={()=>onChange(value.filter((_,i)=>i!==index))}>×</button></li>)}</ul></div>;
}
function MoneyInput({ value, onChange }: { value: string | null; onChange: (value: string | null) => void }) {
  const [text,setText] = useState(value === null ? '' : currency(value).replace('R$ ',''));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(value === null ? '' : currency(value).replace('R$ ','')); },[value]);
  return <input inputMode="decimal" placeholder="Não informado" value={text} maxLength={22} onFocus={() => { focused.current=true; }} onChange={event => {
    const raw = event.target.value; setText(raw);
    const normalized = raw.replace(/\./g,'').replace(',','.');
    const valid = raw === '' || /^\d{1,14}(\.\d{0,2})?$/.test(normalized);
    event.currentTarget.setCustomValidity(valid ? '' : 'Use um valor em reais, sem sinal negativo e com até duas casas decimais.');
    if (valid) onChange(raw === '' ? null : `${BigInt(normalized.split('.')[0]!)}.${(normalized.split('.')[1] ?? '').padEnd(2,'0')}`);
  }} onBlur={event => { focused.current=false; if (event.currentTarget.validity.valid) setText(value === null ? '' : currency(value).replace('R$ ','')); }} />;
}
export function AccountEditor({ value, onChange, disabled = false, only }: { only?:Category; value: Groups; onChange: (groups: Groups) => void; disabled?: boolean }) {
  const patch = (category: Category,index: number,change: Partial<Account>) => onChange({ ...value,[category]: value[category].map((account,i) => i===index ? { ...account,...change } : account) });
  return <fieldset disabled={disabled} className="account-editor">{(only?[only]:categories).map(category => {
    const Icon = icons[category]; const names = value[category].map(item => item.nome_conta.trim().toLocaleLowerCase('pt-BR')).filter(Boolean);
    return <section className="category-card" key={category}><div className="category-heading"><Icon size={21} /><h2>{labels[category]}</h2><span className="count-tag">{value[category].length}</span></div>
      {new Set(names).size !== names.length && <p className="radar-warning" role="status">Há nomes repetidos nesta categoria. Revise se são contas diferentes; o envio continua permitido.</p>}
      {!value[category].length && <p className="help">Nenhuma conta nesta categoria. Você pode deixá-la vazia.</p>}
      {value[category].map((account,index) => <div className="account-row" key={`${category}-${index}`}><div className="account-row-heading"><strong>Conta {index+1}</strong><button type="button" className="icon-button" aria-label={`Remover conta ${index+1} de ${labels[category]}`} onClick={() => onChange({ ...value,[category]: value[category].filter((_,i) => i!==index) })}><Trash2 size={18} />Remover</button></div>
        <Field label={category==='PROJETOS_ESPECIAIS'?'Nome do projeto especial':'Nome da conta ou anunciante'}><input required maxLength={200} value={account.nome_conta} onInvalid={event=>{if(category==='PROJETOS_ESPECIAIS')event.currentTarget.setCustomValidity('Informe o nome do projeto especial.');}} onChange={event => {event.currentTarget.setCustomValidity('');patch(category,index,{ nome_conta: event.target.value });}} /></Field>
        {!only&&<Field label="Categoria"><select value={category} onChange={event => { const target=event.target.value as Category; onChange({...value,[category]:value[category].filter((_,i)=>i!==index),[target]:[...value[target],{...account,anunciantes:target==='PROJETOS_ESPECIAIS'?(account.anunciantes??[]):[],...(target!=='POTENCIAL_INVESTIMENTO'?{valor_atual_mensal:null,valor_potencial_mensal:null,valor_campanha:null,valor_atual:null,possivel_aumento:null}:{})}]}); }}>{categories.map(key=><option key={key} value={key}>{labels[key]}</option>)}</select></Field>}
        {category==='POTENCIAL_INVESTIMENTO' && !only && <p className="help">Ao mover para outra categoria, os valores financeiros serão removidos do rascunho. O histórico permanece preservado.</p>}
        {category === 'POTENCIAL_INVESTIMENTO' && account.modelo_financeiro!==2 && !only && <><div className="money-grid"><Field label="Investimento mensal atual (R$)"><MoneyInput value={account.valor_atual_mensal} onChange={number => patch(category,index,{ valor_atual_mensal: number })} /></Field><Field label="Investimento mensal potencial (R$)"><MoneyInput value={account.valor_potencial_mensal} onChange={number => patch(category,index,{ valor_potencial_mensal: number })} /></Field><Field label="Campanha ou proposta pontual (R$)"><MoneyInput value={account.valor_campanha} onChange={number => patch(category,index,{ valor_campanha: number })} /></Field></div><p className="increment">Incremento mensal estimado: <strong>{currency(increment(account))}</strong></p><p className="help">Campanhas pontuais não são somadas aos investimentos mensais. Todos os valores são opcionais.</p>
          {account.valor_atual_mensal && account.valor_potencial_mensal && toCents(account.valor_potencial_mensal)<toCents(account.valor_atual_mensal) && <p className="radar-warning">Revise o potencial ou deixe as estimativas em branco para enviar somente a observação.</p>}</>}
        {category==='POTENCIAL_INVESTIMENTO'&&account.modelo_financeiro!==2&&only&&<section><p>Referência histórica preservada: mensal atual {currency(account.valor_atual_mensal)}, mensal potencial {currency(account.valor_potencial_mensal)}, campanha {currency(account.valor_campanha)}.</p><p>Estes valores não são convertidos para o novo modelo.</p><button type="button" onClick={()=>patch(category,index,{modelo_financeiro:2,valor_atual:null,possivel_aumento:null,valor_atual_mensal:null,valor_potencial_mensal:null,valor_campanha:null})}>Informar novas estimativas nesta resposta</button></section>}
        {category==='PROJETOS_ESPECIAIS'&&<Advertisers value={account.anunciantes??[]} onChange={anunciantes=>patch(category,index,{anunciantes})}/>}
        {category==='POTENCIAL_INVESTIMENTO'&&account.modelo_financeiro===2&&<><div className="money-grid"><Field label="Valor atual (R$)"><MoneyInput value={account.valor_atual??null} onChange={valor_atual=>patch(category,index,{valor_atual})}/></Field><Field label="Possível aumento (R$)"><MoneyInput value={account.possivel_aumento??null} onChange={possivel_aumento=>patch(category,index,{possivel_aumento})}/></Field></div><p>Investimento potencial total: <strong>{currency(potentialTotal(account))}</strong> · Crescimento: {growth(account)===null?'Não calculável':`${growth(account)}%`}</p><p className="help">O aumento representa o valor adicional. Contextualize o período nas observações. Valores vazios permanecem não informados.</p></>}
        <Field label="Observação (opcional)"><textarea rows={3} maxLength={5000} value={account.observacao ?? ''} onChange={event => patch(category,index,{ observacao: event.target.value })} /></Field>
      </div>)}
      <button className="add-account" type="button" onClick={() => onChange({ ...value,[category]: [...value[category],{ nome_conta: '',observacao: null,valor_atual_mensal: null,valor_potencial_mensal: null,valor_campanha: null,conta_origem_id: null,modelo_financeiro:2,valor_atual:null,possivel_aumento:null,anunciantes:[] }] })}><Plus size={17} />Adicionar conta</button>
    </section>;
  })}</fieldset>;
}
