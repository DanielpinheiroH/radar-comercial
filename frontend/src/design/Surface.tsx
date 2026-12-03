import {useState,type ReactNode} from 'react';
import {Moon,Sun} from 'lucide-react';
import './tokens.css';
export function Surface({children}:{children:ReactNode}){
  const [dark,setDark]=useState(()=>window.matchMedia('(prefers-color-scheme: dark)').matches);
  return <div className="radar-v2" data-theme={dark?'dark':'light'}><div className="surface-toolbar"><span>METRÓPOLES <b> / </b> INTELIGÊNCIA COMERCIAL</span><button type="button" aria-label={dark?'Ativar tema claro':'Ativar tema escuro'} onClick={()=>setDark(!dark)}>{dark?<Sun size={17}/>:<Moon size={17}/>}<span>{dark?'Claro':'Escuro'}</span></button></div>{children}</div>;
}
