import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { Modal, errorMessage } from '../ui';
import type { Usuario } from '../types';
import { readSettings, settingsQuery, type Snapshot } from './model';
import { autoStep, browserMeasure, buildSlides, move, preserveSection, shortcutAction } from './slideBuilder';
import { SlideLayout } from './SlideLayout';
import { SlideRenderer } from './SlideRenderer';
import { PresentationControls } from './PresentationControls';
import './presentation.css';

export function PresentationPlayer() {
  const [params]=useSearchParams();const navigate=useNavigate();const {user,setUser}=useAuth();
  const settings=useMemo(()=>readSettings(params),[params]);const query=settingsQuery(settings);
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);const snapshotRef=useRef<Snapshot|null>(null);
  const [error,setError]=useState('');const [notice,setNotice]=useState('');const [loading,setLoading]=useState(true);
  const [index,setIndex]=useState(0);const [playing,setPlaying]=useState(false);const [interval,setIntervalSeconds]=useState(settings.intervalo);const [loop,setLoop]=useState(settings.repetir);
  const [confirmExit,setConfirmExit]=useState(false);const [visible,setVisible]=useState(!document.hidden);const [verified,setVerified]=useState(true);
  const [controlsVisible,setControlsVisible]=useState(true);const [fullscreen,setFullscreen]=useState(false);const [scale,setScale]=useState(1);
  const container=useRef<HTMLDivElement>(null);const viewport=useRef<HTMLDivElement>(null);const abort=useRef<AbortController|null>(null);const hideTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const lastFullscreenExit=useRef(0);const indexRef=useRef(0);const measure=useMemo(browserMeasure,[]);
  const slides=useMemo(()=>snapshot?buildSlides(snapshot,measure):[],[snapshot,measure]);const slidesRef=useRef(slides);slidesRef.current=slides;indexRef.current=index;
  const wake=useCallback(()=>{setControlsVisible(true);if(hideTimer.current)clearTimeout(hideTimer.current);hideTimer.current=setTimeout(()=>setControlsVisible(false),4000);},[]);
  const refresh=useCallback(async(initial=false)=>{
    abort.current?.abort();const controller=new AbortController();abort.current=controller;setPlaying(false);setLoading(true);setError('');
    const previous=slidesRef.current[indexRef.current];
    const nextQuery=new URLSearchParams(query);if(snapshotRef.current?.semana)nextQuery.set('semana_id',snapshotRef.current.semana.id);
    try {
      if(!settings.secoes.length)throw new Error('Selecione pelo menos uma seção na configuração.');
      const data=await api<Snapshot>(`/apresentacao?${nextQuery}`,{signal:controller.signal});
      if(controller.signal.aborted)return;
      const nextSlides=buildSlides(data,measure);snapshotRef.current=data;setSnapshot(data);setIndex(preserveSection(previous,nextSlides));
      setVerified(true);if(initial&&settings.automatico&&nextSlides.length>1)setPlaying(true);
    } catch(caught) {if(!controller.signal.aborted){setError(errorMessage(caught));if(caught instanceof ApiError&&[401,403].includes(caught.status)){snapshotRef.current=null;setSnapshot(null);}}}
    finally {if(!controller.signal.aborted)setLoading(false);}
  },[query,measure,settings.automatico,settings.secoes.length]);
  useEffect(()=>{snapshotRef.current=null;setSnapshot(null);void refresh(true);return ()=>{abort.current?.abort();snapshotRef.current=null;};},[refresh]);
  useEffect(()=>()=>{if(hideTimer.current)clearTimeout(hideTimer.current);if(document.fullscreenElement===container.current)void document.exitFullscreen().catch(()=>{});},[]);
  useEffect(()=>{
    const area=viewport.current;if(!area)return;
    const observer=new ResizeObserver(([entry])=>{if(entry)setScale(Math.max(.05,Math.min(entry.contentRect.width/1600,entry.contentRect.height/900)));});observer.observe(area);return ()=>observer.disconnect();
  },[]);
  // Session checks never replace commercial content. On failure, hide it and stop playback.
  useEffect(()=>{
    const controller=new AbortController();let checking=false;let alive=true;
    const check=async()=>{
      if(checking||document.hidden)return;checking=true;
      try {
        const result=await api<{usuario:Usuario}>('/auth/me',{signal:controller.signal});if(!alive)return;
        if(result.usuario.id!==user?.id||result.usuario.perfil!==user?.perfil||result.usuario.executivo_id!==user?.executivo_id){snapshotRef.current=null;setSnapshot(null);setPlaying(false);setUser(result.usuario);navigate('/apresentacao',{replace:true});return;}
        setVerified(true);
      } catch {if(alive){setPlaying(false);setVerified(false);}}
      finally {checking=false;}
    };
    const visibility=()=>{setVisible(!document.hidden);if(document.hidden){setPlaying(false);setVerified(false);}else void check();};
    const focus=()=>void check();document.addEventListener('visibilitychange',visibility);window.addEventListener('focus',focus);
    const timer=setInterval(()=>void check(),30000);
    return ()=>{alive=false;controller.abort();clearInterval(timer);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('focus',focus);};
  },[user?.id,user?.perfil,user?.executivo_id,navigate,setUser]);
  useEffect(()=>{
    const change=()=>{const active=document.fullscreenElement===container.current;if(!active)lastFullscreenExit.current=Date.now();setFullscreen(active);wake();};
    document.addEventListener('fullscreenchange',change);return ()=>document.removeEventListener('fullscreenchange',change);
  },[wake]);
  const toggleFullscreen=useCallback(async()=>{
    setNotice('');try{if(document.fullscreenElement){await document.exitFullscreen();}else if(container.current?.requestFullscreen&&document.fullscreenEnabled){await container.current.requestFullscreen();}else setNotice('Tela cheia não disponível neste navegador. O modo imersivo permanece ativo.');}catch{setNotice('Não foi possível ativar a tela cheia. Continue no modo imersivo do navegador.');}wake();
  },[wake]);
  const go=useCallback((action:'first'|'previous'|'next'|'last')=>{setIndex(current=>move(current,slidesRef.current.length,action));wake();},[wake]);
  const togglePlay=useCallback(()=>{if(!slidesRef.current.length)return;setPlaying(value=>!value);wake();},[wake]);
  useEffect(()=>{
    if(!playing||loading||confirmExit||!visible||!verified||error||slides.length<2)return;
    const timer=setTimeout(()=>{const next=autoStep(index,slides.length,loop);setIndex(next.index);setPlaying(next.playing);},interval*1000);
    return ()=>clearTimeout(timer);
  },[playing,loading,confirmExit,visible,verified,error,index,slides.length,loop,interval]);
  useEffect(()=>{
    const keyboard=(event:KeyboardEvent)=>{
      wake();const target=event.target as HTMLElement|null;
      if(event.defaultPrevented||confirmExit)return;
      const action=shortcutAction(event.key,{repeat:event.repeat,modified:event.ctrlKey||event.altKey||event.metaKey,editable:!!target?.closest('input,textarea,select,[contenteditable="true"],[role="dialog"]'),button:!!target?.closest('button,a')});
      if(!action)return;
      if(action==='exit'){if(!document.fullscreenElement&&Date.now()-lastFullscreenExit.current>400){setPlaying(false);setConfirmExit(true);}return;}
      if(loading||!verified||error)return;
      event.preventDefault();if(action==='fullscreen')void toggleFullscreen();else if(action==='play')togglePlay();else go(action);
    };window.addEventListener('keydown',keyboard);return ()=>window.removeEventListener('keydown',keyboard);
  },[wake,go,toggleFullscreen,togglePlay,confirmExit,loading,verified,error]);
  const exit=async()=>{setPlaying(false);abort.current?.abort();snapshotRef.current=null;setSnapshot(null);if(document.fullscreenElement===container.current)await document.exitFullscreen().catch(()=>{});navigate(`/apresentacao?${settingsQuery(settings,true)}`);};
  const slide=slides[index];
  return <div className="presentation-player" ref={container} onPointerMove={wake} onPointerDown={wake}>
    <div className="orientation-hint">Para melhor leitura no celular, use a orientação horizontal.</div>
    {notice&&<div className="player-notice" role="status">{notice}<button aria-label="Fechar aviso" onClick={()=>setNotice('')}>×</button></div>}
    <div className="presentation-viewport" ref={viewport}>{loading?<div className="player-message" role="status">{snapshot?'Atualizando dados…':'Preparando apresentação…'}</div>:error?<div className="player-message" role="alert"><p>{error}</p><button onClick={()=>void refresh()}>Tentar novamente</button><Link to="/apresentacao">Voltar à configuração</Link></div>:!verified?<div className="player-message" role="alert"><p>Não foi possível confirmar sua sessão. A apresentação está pausada.</p><button onClick={()=>void refresh()}>Verificar acesso novamente</button></div>:!snapshot?.semana||!slide?<div className="player-message"><p>Nenhuma semana disponível para apresentação.</p><Link to="/apresentacao">Voltar à configuração</Link></div>:<div className="slide-frame" style={{width:1600*scale,height:900*scale}}><div className="scaled-slide" style={{transform:`scale(${scale})`}} key={slide.id}><SlideLayout slide={slide} snapshot={snapshot}><SlideRenderer slide={slide} snapshot={snapshot}/></SlideLayout></div></div>}</div>
    <PresentationControls index={index} total={slides.length} playing={playing} interval={interval} loop={loop} fullscreen={fullscreen} visible={controlsVisible||loading||!!error||!verified||confirmExit} busy={loading||!!error||!verified} go={go} togglePlay={togglePlay} setInterval={setIntervalSeconds} setLoop={setLoop} toggleFullscreen={()=>void toggleFullscreen()} refresh={()=>void refresh()} exit={()=>{setPlaying(false);setConfirmExit(true);}} wake={wake}/>
    {confirmExit&&<Modal title="Encerrar apresentação?" onClose={()=>setConfirmExit(false)}><p>Os dados temporários serão descartados. Você poderá iniciar outra apresentação pela configuração.</p><div className="form-actions"><button onClick={()=>setConfirmExit(false)}>Continuar apresentação</button><button className="primary" onClick={()=>void exit()}>Encerrar</button></div></Modal>}
  </div>;
}
