import { useState } from 'react';
import { FileText, FileSpreadsheet } from 'lucide-react';
import { Feedback, Field, Modal } from '../ui';
import type { Week } from '../radar/model';
import './collection-export.css';

export function CollectionExport({week,weeks=[]}:{week?:Week;weeks?:Week[]}) {
  const [pdf,setPdf]=useState(false);
  const [open,setOpen]=useState(false);
  const [mode,setMode]=useState('all');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const years=[...new Set(weeks.map(w=>w.ano_iso))].sort((a,b)=>b-a);
  async function download(query:URLSearchParams,isPdf=pdf){
    if(busy)return;
    setBusy(true);
    setError('');
    try{
      const response=await fetch('/api/semanas/exportar'+(isPdf?'.pdf':'')+'?'+query,{credentials:'include'});
      if(!response.ok||!response.headers.get('Content-Type')?.includes(isPdf?'application/pdf':'spreadsheetml')){
        setError(!isPdf&&response.status===422?'Há dados acima dos limites do Excel. A exportação foi interrompida.':
          response.status===401||response.status===403?'Acesse novamente com uma conta administrativa.':
          'Não foi possível gerar o '+(isPdf?'PDF':'Excel')+'. Confira a seleção e tente novamente.');
        return;
      }
      const filename=response.headers.get('Content-Disposition')?.match(/filename="(Radar_Comercial_[\w-]+\.(?:xlsx|pdf))"/)?.[1];
      const link=document.createElement('a');
      link.href=URL.createObjectURL(await response.blob());
      link.download=filename??('Radar_Comercial.'+(isPdf?'pdf':'xlsx'));
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),10000);
      setOpen(false);
    }catch{setError('Falha na conexão. Tente exportar novamente.');}
    finally{setBusy(false);}
  }
  return <div className="collection-export">
    <div className="collection-actions">{[false,true].map(asPdf=>
      <button key={String(asPdf)} className={asPdf?'pdf-button':'excel-button'} disabled={busy} onClick={()=>{
        setPdf(asPdf);
        if(week)void download(new URLSearchParams({semana:week.id}),asPdf);
        else {setMode('all');setError('');setOpen(true);}
      }}>{asPdf?<FileText size={18}/>:<FileSpreadsheet size={18}/>}
      {busy&&pdf===asPdf?'Gerando '+(asPdf?'PDF':'Excel')+'…':asPdf?(week?'Exportar PDF':'PDF consolidado'):(week?'Exportar Excel':'Exportar todas as semanas')}</button>
    )}</div>
    {week&&<Feedback error={error}/>}
    {open&&<Modal title={pdf?'PDF consolidado':'Exportar todas as semanas'} className="excel-dialog" busy={busy} onClose={()=>setOpen(false)}>
      <form onSubmit={event=>{
        event.preventDefault();
        const query=new URLSearchParams();
        new FormData(event.currentTarget).forEach((value,key)=>query.set(key,String(value)));
        if(mode==='range'&&query.get('inicio')!>query.get('fim')!){setError('A data final deve ser igual ou posterior à inicial.');return;}
        void download(query);
      }}>
        <p className="help">Inclui semanas abertas e encerradas, independentemente dos filtros da lista.</p>
        <Field label="Período"><select value={mode} disabled={busy} onChange={e=>{setMode(e.target.value);setError('');}}>
          <option value="all">Todas as semanas</option><option value="year" disabled={!years.length}>Ano específico</option><option value="range">Período personalizado</option>
        </select></Field>
        {mode==='year'&&<Field label="Ano"><select required name="ano" disabled={busy}>{years.map(year=><option key={year}>{year}</option>)}</select></Field>}
        {mode==='range'&&<><Field label="Data inicial"><input name="inicio" type="date" required disabled={busy}/></Field>
          <Field label="Data final"><input name="fim" type="date" required disabled={busy}/></Field></>}
        <Feedback error={error}/>
        <div className="form-actions"><button type="button" disabled={busy} onClick={()=>setOpen(false)}>Cancelar</button>
          <button disabled={busy} className={pdf?'pdf-button':'excel-button'}>{busy?'Gerando…':pdf?'Exportar PDF':'Exportar Excel'}</button></div>
      </form>
    </Modal>}
  </div>;
}
