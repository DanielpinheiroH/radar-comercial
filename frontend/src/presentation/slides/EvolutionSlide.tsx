import { CartesianGrid, Legend, Line, LineChart, XAxis, YAxis, ResponsiveContainer } from 'recharts';
import { commercial } from '../../analytics/model';
import type { Snapshot } from '../model';
const colors=['#70b7ff','#ff7d87','#79d8ab','#c4a1f0'];
export default function EvolutionSlide({snapshot}:{snapshot:Snapshot}) {
  const rows=snapshot.evolucao??[];
  if(!rows.some(row=>row.respondidos))return <p className="slide-empty">Não há respostas disponíveis para a evolução neste período.</p>;
  return <><div className="presentation-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={rows.map(row=>({...row,rotulo:`${row.rotulo}${row.status==='ABERTA'?'*':''}`}))} margin={{left:20,right:40,top:25,bottom:25}}><CartesianGrid stroke="#444" strokeDasharray="4 4"/><XAxis dataKey="rotulo" tick={{fill:'#d1d5db',fontSize:20}} interval={0}/><YAxis allowDecimals={false} tick={{fill:'#d1d5db',fontSize:22}}/><Legend wrapperStyle={{fontSize:22,paddingTop:25}}/>{commercial.map((item,index)=><Line key={item.key} name={item.label} dataKey={item.key} stroke={colors[index]} strokeWidth={4} dot={{r:6}} connectNulls={false} isAnimationActive={false}/>)}</LineChart></ResponsiveContainer></div><p className="slide-note">Registros por semana · Lacunas: sem coleta ou resposta · Zero: resposta sem registros · * Coleta parcial</p></>;
}
