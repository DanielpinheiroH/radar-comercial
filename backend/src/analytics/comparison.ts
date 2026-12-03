import type { AccountRow } from './sql.js';
export function compareAccounts(current: AccountRow[], previous: AccountRow[], comparable: Set<string>, category?: string) {
  const used = new Set<string>();
  const matched = new Map<string,AccountRow>();
  const ambiguous = new Set<string>();
  const indexes = [new Map<string,AccountRow[]>(),new Map<string,AccountRow[]>(),new Map<string,AccountRow[]>()];
  const keys=(row:AccountRow)=>[`${row.executivo_id}|${row.id}`,`${row.executivo_id}|${row.nome_normalizado}|${row.categoria}`,`${row.executivo_id}|${row.nome_normalizado}`];
  for(const old of previous) keys(old).forEach((key,phase)=>{const index=indexes[phase]!;index.set(key,[...(index.get(key)??[]),old]);});
  // Resolve the entire higher-priority phase before allowing weaker associations.
  for(let phase=0;phase<3;phase++) {
    const candidates=current.filter(now=>comparable.has(now.executivo_id)&&!matched.has(now.id)&&!ambiguous.has(now.id)).map(now=>{
      const key=phase===0?`${now.executivo_id}|${now.conta_origem_id}`:keys(now)[phase]!;
      return {now,matches:(indexes[phase]!.get(key)??[]).filter(old=>!used.has(old.id))};
    });
    const claims=new Map<string,number>();
    for(const row of candidates) for(const old of row.matches) claims.set(old.id,(claims.get(old.id)??0)+1);
    for(const {now,matches} of candidates) {
      if(!matches.length) continue;
      matches.forEach(old=>used.add(old.id));
      if(matches.length>1||matches.some(old=>claims.get(old.id)!>1)) ambiguous.add(now.id);
      else matched.set(now.id,matches[0]!);
    }
  }
  const items: { tipo:string; atual:AccountRow|null; anterior:AccountRow|null; alteracoes:string[] }[]=[];
  for (const now of current) {
    if (!comparable.has(now.executivo_id)) { items.push({tipo:'PRIMEIRA_OBSERVACAO',atual:now,anterior:null,alteracoes:[]}); continue; }
    if (ambiguous.has(now.id)) {
      items.push({tipo:'AMBIGUA',atual:now,anterior:null,alteracoes:[]}); continue;
    }
    const old=matched.get(now.id);
    if (!old) { items.push({tipo:'NOVA_OBSERVACAO',atual:now,anterior:null,alteracoes:[]}); continue; }
    used.add(old.id);
    const alteracoes=[];
    if (old.categoria!==now.categoria) alteracoes.push('Categoria');
    if (old.observacao!==now.observacao) alteracoes.push('Observação');
    if (old.nome_conta!==now.nome_conta) alteracoes.push('Nome');
    if(old.modelo_financeiro!==now.modelo_financeiro)alteracoes.push('Mudança metodológica: valores não comparáveis');
    else if (['valor_atual_mensal','valor_potencial_mensal','valor_campanha','valor_atual','possivel_aumento'].some(key => old[key as keyof AccountRow]!==now[key as keyof AccountRow])) alteracoes.push('Valores');
    if(JSON.stringify(old.anunciantes??[])!==JSON.stringify(now.anunciantes??[]))alteracoes.push('Anunciantes');
    items.push({tipo:'RECORRENTE',atual:now,anterior:old,alteracoes});
  }
  for (const old of previous) if (comparable.has(old.executivo_id) && !used.has(old.id)) items.push({tipo:'AUSENTE_NESTA_RESPOSTA',atual:null,anterior:old,alteracoes:[]});
  return items.filter(row => !category || row.atual?.categoria===category || row.anterior?.categoria===category);
}
