import type { Pool } from 'pg';
import { transaction } from '../security.js';
import { readMailConfig, type MailConfig } from '../email/config.js';
import { smtpTransport, type MailTransport } from '../email/transport.js';
import { processOne } from '../email/worker.js';
import { automationCycle } from './service.js';
export interface AutomationOptions {config?:MailConfig;transport?:MailTransport;clock?:()=>Date;startScheduler?:boolean;onEvent?:(event:{event:string;processed?:number;sent?:number;deferred?:number;cancelled?:number;failed?:number})=>void}
export function createAutomation(pool:Pool,options:AutomationOptions={}){
  const config=options.config??readMailConfig();const transport=options.transport??smtpTransport(config);const clock=options.clock??(()=>new Date());
  let running:Promise<unknown>|null=null;let timer:ReturnType<typeof setInterval>|undefined;let stopped=false;
  const execute=async()=>{
    try{const result=await transaction(pool,db=>automationCycle(db,config,clock()));const counts={sent:0,deferred:0,cancelled:0,failed:0};const visited=new Set<string>();for(let n=0;n<25&&!stopped;n++){const outcome=await processOne(pool,config,transport,clock(),visited);if(!outcome)break;counts[outcome]++;}options.onEvent?.({event:'automation_cycle_completed',processed:counts.sent+counts.failed,...counts});return result;}
    catch{options.onEvent?.({event:'automation_cycle_failed'});await pool.query("UPDATE automacao_estado SET ultimo_erro='Falha no ciclo. Verifique a disponibilidade do banco e a configuração.',proximo_ciclo_em=$1 WHERE id=1",[new Date(clock().getTime()+60000)]).catch(()=>{});return {executada:false,motivo:'Falha no ciclo de automação.'};}
  };
  const tick=()=>{if(!running)running=execute().finally(()=>{running=null;});return running;};
  return {config,transport,clock,tick,start(){if(timer)return;stopped=false;void tick();timer=setInterval(()=>void tick(),60000);timer.unref();},async stop(){stopped=true;if(timer)clearInterval(timer);await running;}};
}
export type AutomationRuntime=ReturnType<typeof createAutomation>;
