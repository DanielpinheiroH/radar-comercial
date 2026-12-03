import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { transaction } from '../security.js';
import { type AutomationRuntime } from '../automation/runtime.js';
import { formCookie,authorizedParticipant,invalidAuthorization } from './authorization.js';
import { publicWeek,submit,weekById,syncWeeks } from './service.js';
import { groupsSchema } from './validation.js';
import { draftSchema,readDraft,saveDraft } from './drafts.js';
export async function registerIndividual(app:FastifyInstance,pool:Pool,runtime:AutomationRuntime){
  const cookie={httpOnly:true,secure:runtime.config.environment==='production',sameSite:'lax' as const,path:'/api/public/radar'};
  const rate={rateLimit:{max:30,timeWindow:'1 minute'}};
  app.get('/public/radar/modo',async()=>({modo:(await pool.query('SELECT modo_formulario FROM automacao_config WHERE id=1')).rows[0].modo_formulario}));
  const run=<T>(fn:Parameters<typeof transaction<T>>[1])=>transaction(pool,async db=>{
    if(!runtime.config.individualAllowed||!runtime.config.key||(await db.query('SELECT modo_formulario FROM automacao_config WHERE id=1')).rows[0].modo_formulario!=='INDIVIDUAL')throw invalidAuthorization();
    await syncWeeks(db,runtime.clock());return fn(db);
  });
  app.post('/public/radar/autorizar',{config:rate},async(request,reply)=>{
    const {token}=z.object({token:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).strict().parse(request.body);
    const auth=await run(db=>authorizedParticipant(db,token,runtime.clock()));
    reply.setCookie(formCookie,token,{...cookie,expires:new Date(auth.expira_em)});return {autorizado:true};
  });
  for(const method of ['GET','POST'] as const)app.route({method,url:'/public/radar/rascunho',config:rate,bodyLimit:1024*1024,handler:request=>run(async db=>{
    const auth=await authorizedParticipant(db,request.cookies[formCookie],runtime.clock());
    const scope=z.object({participante_id:z.string().uuid().optional(),semana_id:z.string().uuid().optional()}).strict().parse(request.query);
    if(scope.participante_id&&scope.participante_id!==auth.participante_id||scope.semana_id&&scope.semana_id!==auth.semana_id)throw invalidAuthorization();
    return method==='GET'?readDraft(db,auth.participante_id):saveDraft(db,auth.participante_id,draftSchema.parse(request.body));
  })});
  app.get('/public/radar/autorizacao',{config:rate},request=>run(async db=>{
    const auth=await authorizedParticipant(db,request.cookies[formCookie],runtime.clock());
    return {nome:auth.nome_snapshot,participante_id:auth.participante_id,semana:publicWeek(await weekById(db,auth.semana_id)),origem:null,contas:groupsSchema.parse({OPORTUNIDADES:[],CONTAS_TRAVADAS:[],POTENCIAL_INVESTIMENTO:[],NOVAS_CONTAS_RADAR:[]})};
  }));
  app.post('/public/radar/resposta-autorizada',{config:rate,bodyLimit:1024*1024},async(request,reply)=>{
    const input=z.object({contas:groupsSchema,confirmar_sem_contas:z.boolean().default(false),confirmar:z.literal(true),participante_id:z.string().uuid().optional(),semana_id:z.string().uuid().optional()}).strict().parse(request.body);
    const receipt=await run(async db=>{
      const now=runtime.clock();const auth=await authorizedParticipant(db,request.cookies[formCookie],now);
      if(input.participante_id&&input.participante_id!==auth.participante_id||input.semana_id&&input.semana_id!==auth.semana_id)throw invalidAuthorization();
      const result=await submit(db,{...input,semana_id:auth.semana_id,executivo_id:auth.executivo_id},null,false,{authorized:true,now});
      await db.query('UPDATE autorizacoes_formulario SET utilizado_em=$2 WHERE id=$1',[auth.id,now]);
      await db.query('UPDATE emails_fila SET segredo_temporario=NULL WHERE autorizacao_id=$1',[auth.id]);return result;
    });reply.clearCookie(formCookie,cookie);return reply.code(201).send(receipt);
  });
}
