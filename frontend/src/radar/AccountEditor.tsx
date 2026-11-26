import { useEffect, useRef, useState } from 'react';
import { Target, Lock, TrendingUp, Radar, Plus, Trash2 } from 'lucide-react';
import { Field } from '../ui';
import { categories, currency, increment, labels, toCents, type Account, type Groups, type Category } from './model';
const icons = { OPORTUNIDADES: Target, CONTAS_TRAVADAS: Lock, POTENCIAL_INVESTIMENTO: TrendingUp, NOVAS_CONTAS_RADAR: Radar };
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
export function AccountEditor({ value, onChange, disabled = false }: { value: Groups; onChange: (groups: Groups) => void; disabled?: boolean }) {
  const patch = (category: Category,index: number,change: Partial<Account>) => onChange({ ...value,[category]: value[category].map((account,i) => i===index ? { ...account,...change } : account) });
  return <fieldset disabled={disabled} className="account-editor">{categories.map(category => {
    const Icon = icons[category]; const names = value[category].map(item => item.nome_conta.trim().toLocaleLowerCase('pt-BR')).filter(Boolean);
    return <section className="category-card" key={category}><div className="category-heading"><Icon size={21} /><h2>{labels[category]}</h2><span className="count-tag">{value[category].length}</span></div>
      {new Set(names).size !== names.length && <p className="radar-warning" role="status">Há nomes repetidos nesta categoria. Revise se são contas diferentes; o envio continua permitido.</p>}
      {!value[category].length && <p className="help">Nenhuma conta nesta categoria. Você pode deixá-la vazia.</p>}
      {value[category].map((account,index) => <div className="account-row" key={`${category}-${index}`}><div className="account-row-heading"><strong>Conta {index+1}</strong><button type="button" className="icon-button" aria-label={`Remover conta ${index+1} de ${labels[category]}`} onClick={() => onChange({ ...value,[category]: value[category].filter((_,i) => i!==index) })}><Trash2 size={18} />Remover</button></div>
        <Field label="Nome da conta ou anunciante"><input required maxLength={200} value={account.nome_conta} onChange={event => patch(category,index,{ nome_conta: event.target.value })} /></Field>
        <Field label="Categoria"><select value={category} onChange={event => { const target=event.target.value as Category; onChange({...value,[category]:value[category].filter((_,i)=>i!==index),[target]:[...value[target],{...account,...(target!=='POTENCIAL_INVESTIMENTO'?{valor_atual_mensal:null,valor_potencial_mensal:null,valor_campanha:null}:{})}]}); }}>{categories.map(key=><option key={key} value={key}>{labels[key]}</option>)}</select></Field>
        {category==='POTENCIAL_INVESTIMENTO' && <p className="help">Ao mover para outra categoria, os valores financeiros serão removidos do rascunho. O histórico permanece preservado.</p>}
        {category === 'POTENCIAL_INVESTIMENTO' && <><div className="money-grid"><Field label="Investimento mensal atual (R$)"><MoneyInput value={account.valor_atual_mensal} onChange={number => patch(category,index,{ valor_atual_mensal: number })} /></Field><Field label="Investimento mensal potencial (R$)"><MoneyInput value={account.valor_potencial_mensal} onChange={number => patch(category,index,{ valor_potencial_mensal: number })} /></Field><Field label="Campanha ou proposta pontual (R$)"><MoneyInput value={account.valor_campanha} onChange={number => patch(category,index,{ valor_campanha: number })} /></Field></div><p className="increment">Incremento mensal estimado: <strong>{currency(increment(account))}</strong></p><p className="help">Campanhas pontuais não são somadas aos investimentos mensais. Todos os valores são opcionais.</p>
          {account.valor_atual_mensal && account.valor_potencial_mensal && toCents(account.valor_potencial_mensal)<toCents(account.valor_atual_mensal) && <p className="radar-warning">Revise o potencial ou deixe as estimativas em branco para enviar somente a observação.</p>}</>}
        <Field label="Observação (opcional)"><textarea rows={3} maxLength={5000} value={account.observacao ?? ''} onChange={event => patch(category,index,{ observacao: event.target.value })} /></Field>
      </div>)}
      <button className="add-account" type="button" onClick={() => onChange({ ...value,[category]: [...value[category],{ nome_conta: '',observacao: null,valor_atual_mensal: null,valor_potencial_mensal: null,valor_campanha: null,conta_origem_id: null }] })}><Plus size={17} />Adicionar conta</button>
    </section>;
  })}</fieldset>;
}
