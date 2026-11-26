import type { ReactNode } from 'react';
import { timestamp } from '../radar/model';
import type { Slide, Snapshot } from './model';
export function SlideLayout({slide,snapshot,children}:{slide:Slide;snapshot:Snapshot;children:ReactNode}) {
  const week=snapshot.semana!;
  return <article className={`presentation-slide slide-${slide.section}`} aria-label={`${slide.title}, parte ${slide.page} de ${slide.pages}`}><header className="slide-header"><span>METRÓPOLES <b>| COMERCIAL</b></span><span>Semana {week.semana_iso} — {week.ano_iso} <strong>{week.status==='ABERTA'?'DADOS PARCIAIS':week.status}</strong></span></header><h1 className="slide-title">{slide.title}{slide.pages>1&&<small>{slide.page} de {slide.pages}</small>}</h1><div className="slide-content">{children}</div><footer className="slide-footer"><span>{snapshot.escopo.nome}</span><span>Dados consultados em {timestamp(snapshot.consultado_em,week.timezone)}</span><span>desenvolvido por daniel</span></footer></article>;
}
