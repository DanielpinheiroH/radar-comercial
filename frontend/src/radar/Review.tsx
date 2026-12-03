import {Target,BriefcaseBusiness,Lock,TrendingUp,Radar,Pencil,CheckCheck} from 'lucide-react';
import {categories,labels,currency,sumReviewValues,potentialTotal,growth,period,weekLabel,type Groups,type Week} from './model';
import './review.css';

const icons={OPORTUNIDADES:Target,PROJETOS_ESPECIAIS:BriefcaseBusiness,CONTAS_TRAVADAS:Lock,POTENCIAL_INVESTIMENTO:TrendingUp,NOVAS_CONTAS_RADAR:Radar};
export function Review({value,edit,week,executive}:{value:Groups;edit:(step:number)=>void;week?:Week;executive?:string}){
  const investments=value.POTENCIAL_INVESTIMENTO.filter(row=>row.modelo_financeiro===2);
  const totals=[['Valor atual',sumReviewValues(investments.map(row=>row.valor_atual))],['Possível aumento',sumReviewValues(investments.map(row=>row.possivel_aumento))],['Total potencial',sumReviewValues(investments.map(potentialTotal))]];
  return <div className="radar-review">
    <div className="review-context"><CheckCheck size={22} aria-hidden="true"/><div><strong>{executive}</strong>{week&&<p>{weekLabel(week)} · {period(week)}</p>}<p>Confira os registros e os valores. Você pode editar qualquer categoria antes de enviar.</p></div></div>
    <dl className="review-totals"><div><dt>Total de registros</dt><dd>{categories.reduce((sum,key)=>sum+value[key].length,0)}</dd></div><div><dt>Projetos especiais</dt><dd>{value.PROJETOS_ESPECIAIS.length}</dd></div>{totals.map(([label,total])=><div key={label}><dt>{label}</dt><dd>{currency(total??null)}</dd></div>)}</dl>
    <p className="review-disclaimer">Estimativas comerciais, não receita confirmada. Totais somam apenas valores informados do modelo atual; o total potencial considera registros com os dois valores. Dados históricos ficam separados.</p>
    <div className="review-categories">{categories.map((category,index)=>{const Icon=icons[category];return <section className="review-category" key={category} aria-labelledby={`review-${category}`}>
      <div className="review-category-heading"><span className="review-icon"><Icon size={19} aria-hidden="true"/></span><h3 id={`review-${category}`}>{labels[category]}</h3><span className="review-count" aria-label={`${value[category].length} registros`}>{value[category].length}</span><button type="button" onClick={()=>edit(index)} aria-label={`Editar ${labels[category]}`}><Pencil size={14} aria-hidden="true"/>Editar</button></div>
      {!value[category].length?<p className="review-empty">Nenhum registro nesta categoria.</p>:value[category].map((row,i)=><article className="review-record" key={i}><h4>{row.nome_conta}</h4>{!!row.anunciantes?.length&&<div className="review-advertisers"><span>Anunciantes</span><ul>{row.anunciantes.map((name,j)=><li key={j}>{name}</li>)}</ul></div>}<p className="review-note">{row.observacao||'Sem observações.'}</p>
        {category==='POTENCIAL_INVESTIMENTO'&&(row.modelo_financeiro===2?<dl className="review-money"><div><dt>Valor atual</dt><dd>{currency(row.valor_atual??null)}</dd></div><div><dt>Possível aumento</dt><dd>{currency(row.possivel_aumento??null)}</dd></div><div><dt>Total potencial</dt><dd>{currency(potentialTotal(row))}</dd></div><div><dt>Crescimento estimado</dt><dd>{growth(row)===null?'Não calculável':`${growth(row)!.toLocaleString('pt-BR')}%`}</dd></div></dl>:<div className="review-legacy"><strong>Modelo histórico · fora dos totais acima</strong><dl className="review-money"><div><dt>Mensal atual</dt><dd>{currency(row.valor_atual_mensal)}</dd></div><div><dt>Mensal potencial</dt><dd>{currency(row.valor_potencial_mensal)}</dd></div><div><dt>Campanha pontual</dt><dd>{currency(row.valor_campanha)}</dd></div></dl></div>)}
      </article>)}
    </section>;})}</div>
  </div>;
}
