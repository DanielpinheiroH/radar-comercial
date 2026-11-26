import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountFragments, autoStep, buildSlides, CONTENT_HEIGHT, fallbackMeasure, move, preserveSection, shortcutAction, wrapText } from '../../frontend/src/presentation/slideBuilder.js';
import { allSections, readSettings, settingsQuery, type Snapshot } from '../../frontend/src/presentation/model.js';
import type { RecordRow } from '../../frontend/src/analytics/model.js';
import { currency } from '../../frontend/src/radar/model.js';
const record=(id:string,observacao:string|null='',categoria:RecordRow['categoria']='OPORTUNIDADES'):RecordRow=>({id,resposta_id:'response',nome_conta:`Conta fictícia ${id}`,nome_normalizado:'conta',categoria,executivo_id:'exec',executivo_nome:'Executivo fictício',semana_id:'week',ano_iso:2026,semana_iso:48,data_inicio:'2026-11-23',data_fim:'2026-11-27',status:'ABERTA',timezone:'America/Sao_Paulo',observacao,valor_atual_mensal:null,valor_potencial_mensal:null,incremento_mensal:null,valor_campanha:null,registrado_em:'2026-11-24T12:00:00Z',atualizado_em:'2026-11-24T12:00:00Z'});
const snapshot=(contas:RecordRow[]=[],secoes=allSections):Snapshot=>({semana:{id:'week',ano_iso:2026,semana_iso:48,data_inicio:'2026-11-23',data_fim:'2026-11-27',abertura_em:'2026-11-24T00:00:00Z',encerramento_em:'2026-11-27T23:00:00Z',timezone:'America/Sao_Paulo',status:'ABERTA'},consultado_em:'2026-11-24T12:00:00Z',secoes,escopo:{executivo_id:null,nome:'Visão consolidada',perfil:'ADMIN'},preenchimento:{previstos:1,respondidos:1,pendentes:0,dispensados:0,taxa:100,ultima_atualizacao:null},contas});
test('apresentação: padrões, seções autorizadas e parâmetros de reprodução separados da API',()=>{
  const settings=readSettings(new URLSearchParams());assert.deepEqual(settings.secoes,allSections);assert.equal(settings.automatico,false);assert.equal(settings.intervalo,15);assert.equal(settings.repetir,false);assert.equal(settings.janela,'8');
  const query=settingsQuery({...settings,automatico:true,intervalo:5,repetir:true});assert.ok(!query.includes('automatico'));assert.ok(!query.includes('intervalo'));assert.ok(!query.includes('repetir'));
  assert.deepEqual(readSettings(new URLSearchParams(settingsQuery(settings,true))),settings);assert.equal(readSettings(new URLSearchParams('secoes=&intervalo=0')).secoes.length,0);
});
test('apresentação: ordem institucional, seleção, capa e numeração determinística',()=>{
  const slides=buildSlides(snapshot());assert.deepEqual(slides.map(s=>s.section),allSections);assert.ok(slides.every(s=>s.page===1&&s.pages===1));assert.equal(new Set(slides.map(s=>s.id)).size,slides.length);
  assert.deepEqual(buildSlides(snapshot([],['encerramento','capa'])).map(s=>s.section),['capa','encerramento']);assert.deepEqual(buildSlides(snapshot([],[])),[]);
});
test('apresentação: todas as contas preservadas, sem limite de 25 registros',()=>{
  const records=Array.from({length:137},(_,n)=>record(String(n),'Observação fictícia.'));const slides=buildSlides(snapshot(records,['oportunidades']));
  assert.deepEqual(slides.flatMap(s=>s.accounts??[]).map(f=>f.account.id),records.map(r=>r.id));assert.ok(slides.length>25);assert.ok(slides.every((s,i)=>s.page===i+1&&s.pages===slides.length));
});
test('apresentação: observação extensa e Unicode sem perda ou corte silencioso',()=>{
  const text='Linha com acentuação, 👩🏽‍💻 e espaços.\n\n\tContinuação de observação. '.repeat(60);
  const row={...record('long',text),nome_conta:'Nome extenso '.repeat(15),executivo_nome:'Executivo de nome longo '.repeat(6)};
  const fragments=accountFragments(row,true,fallbackMeasure);assert.ok(fragments.length>1);assert.equal(fragments.map(f=>f.text).join(''),text);assert.ok(fragments.every(f=>f.height<=CONTENT_HEIGHT));assert.ok(fragments.every((f,i)=>f.part===i+1&&f.parts===fragments.length));
  for(const text of ['\n','A\n\nB\n','  espaços  ','👩🏽‍💻'.repeat(100),'\tconteúdo'])assert.equal(wrapText(text,100,24).join(''),text);
});
test('apresentação: orçamento vertical e quantidade adaptativa por categoria',()=>{
  for(const categoria of ['OPORTUNIDADES','POTENCIAL_INVESTIMENTO'] as const){const rows=Array.from({length:20},(_,n)=>record(String(n),'Observação '.repeat(n*15),categoria));const slides=buildSlides(snapshot(rows,[categoria==='OPORTUNIDADES'?'oportunidades':'potencial']));for(const slide of slides){const fragments=slide.accounts??[];assert.ok(fragments.length<=(categoria==='OPORTUNIDADES'?4:3));assert.ok(fragments.reduce((total,f)=>total+f.height,0)+Math.max(0,fragments.length-1)*16<=CONTENT_HEIGHT);}}
});
test('apresentação: categorias vazias, nenhuma semana, parcial e valores ausentes',()=>{
  const data=snapshot([]);assert.equal(data.semana?.status,'ABERTA');assert.equal(buildSlides(data).filter(s=>['oportunidades','travadas','potencial','novas'].includes(s.section)).length,4);assert.deepEqual(buildSlides({...data,semana:null}),[]);
  const row={...record('money',null,'POTENCIAL_INVESTIMENTO'),valor_atual_mensal:'0.00',valor_potencial_mensal:'0.30',incremento_mensal:'0.30',valor_campanha:'100.01'};
  const fragment=buildSlides(snapshot([row],['potencial']))[0]!.accounts![0]!;assert.equal(fragment.account.valor_atual_mensal,'0.00');assert.equal(fragment.account.observacao,null);assert.equal(currency('100.01'),'R$ 100,01');assert.equal(currency(null),'Não informado');
});
test('apresentação: comparação e pendentes sem omissão e seções paginadas',()=>{
  const data=snapshot([],['comparativo','preenchimento']);data.comparativo={disponivel:true,cobertura:1,respostas:1,total:40,itens:Array.from({length:40},(_,n)=>({tipo:'RECORRENTE',atual:record(String(n)),anterior:record(`old${n}`),alteracoes:['Valores']}))};data.participantes=Array.from({length:19},(_,n)=>({executivo_id:String(n),nome:`Pendente fictício ${n}`,situacao:'Pendente'}));
  const slides=buildSlides(data);assert.equal(slides.flatMap(s=>s.comparison??[]).length,40);assert.equal(slides.flatMap(s=>s.participants??[]).length,19);assert.equal(slides.filter(s=>s.section==='preenchimento').length,6);
});
test('apresentação: navegação não ultrapassa limites',()=>{
  assert.equal(move(0,10,'previous'),0);assert.equal(move(9,10,'next'),9);assert.equal(move(5,10,'first'),0);assert.equal(move(5,10,'last'),9);assert.equal(move(5,10,'next'),6);assert.equal(move(5,10,'previous'),4);assert.equal(move(0,0,'last'),0);
});
test('apresentação: atalhos preservam controles nativos e ignoram repetição/modificadores',()=>{
  assert.equal(shortcutAction('ArrowRight',{button:true}),'next');assert.equal(shortcutAction(' ',{button:true}),null);assert.equal(shortcutAction(' ',{}),'next');
  for(const context of [{repeat:true},{modified:true},{editable:true}])assert.equal(shortcutAction('ArrowRight',context),null);
  assert.equal(shortcutAction('P'),'play');assert.equal(shortcutAction('f'),'fullscreen');assert.equal(shortcutAction('Escape'),'exit');assert.equal(shortcutAction('Tab'),null);
});
test('apresentação: reprodução para no último slide e só repete explicitamente',()=>{
  assert.deepEqual(autoStep(0,3,false),{index:1,playing:true});assert.deepEqual(autoStep(1,3,false),{index:2,playing:false});assert.deepEqual(autoStep(2,3,false),{index:2,playing:false});assert.deepEqual(autoStep(2,3,true),{index:0,playing:true});assert.deepEqual(autoStep(0,1,true),{index:0,playing:false});
});
test('apresentação: atualização preserva seção e trata remoção de páginas',()=>{
  const before=buildSlides(snapshot(Array.from({length:30},(_,n)=>record(String(n))),['capa','oportunidades','encerramento']));const after=buildSlides(snapshot([record('new')],['capa','oportunidades','encerramento']));
  assert.equal(preserveSection(before.find(s=>s.section==='oportunidades'&&s.page===5),after),1);assert.equal(preserveSection(before.at(-1),after),after.length-1);assert.equal(preserveSection(undefined,[]),0);
});
