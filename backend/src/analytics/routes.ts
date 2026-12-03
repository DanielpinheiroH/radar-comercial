import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { sessionUser, transaction } from '../security.js';
import { HttpError } from '../validation.js';
import { syncWeeks } from '../radar/service.js';
import { parseFilters, type Filters } from './filters.js';
import { comparison, dashboard, history, monitor, options, selectedWeek, timeline } from './service.js';
import { presentation } from '../presentation/service.js';
import { exportHistory } from './export.js';

export async function registerAnalytics(app:FastifyInstance,pool:Pool,authenticate:(request:FastifyRequest)=>Promise<void>) {
  const run=async <T>(request:FastifyRequest,fn:(db:PoolClient,filters:Filters)=>Promise<T>,query:unknown=request.query)=>{
    // Ordinary reads need no exclusive write lock or outbox reconciliation.
    // Synchronize due transitions under the existing lock before taking the snapshot.
    const due=await pool.query<{due:boolean}>(`SELECT EXISTS(SELECT 1 FROM semanas_comerciais
      WHERE (status='ABERTA' AND encerramento_em<=clock_timestamp())
      OR (status='PROGRAMADA' AND NOT suspensa AND origem='MANUAL' AND abertura_em<=clock_timestamp())) AS due`);
    if(due.rows[0]?.due) await transaction(pool,db=>syncWeeks(db),request,false);
    const db=await pool.connect();
    try {
      await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const user=request.sessionHash?await sessionUser(db,request.sessionHash):undefined;
      if(!user) throw new HttpError(401,'Sessão inválida ou expirada.');
      request.usuario=user;
      const result=await fn(db,parseFilters(query,user));
      await db.query('COMMIT');return result;
    } catch(error) { await db.query('ROLLBACK');throw error; } finally { db.release(); }
  };
  const config={preHandler:authenticate,config:{rateLimit:{max:120,timeWindow:'1 minute'}}};
  app.get('/apresentacao',config,request=>run(request,db=>presentation(db,request.query,request.usuario!),{}));
  app.get('/dashboard/comercial',config,request=>run(request,dashboard));
  app.get('/dashboard/executivos',config,request=>run(request,monitor));
  app.get('/dashboard/comparativo',config,request=>run(request,async(db,f)=>{
    const week=await selectedWeek(db,f);return week?comparison(db,week,f):{total:0,itens:[]};
  }));
  app.get('/historico/filtros',config,request=>run(request,(db,f)=>options(db,{...f,executivo_id:request.usuario!.perfil==='EXECUTIVO'?f.executivo_id:undefined})));
  app.get('/historico',config,request=>run(request,history));
  app.get('/historico/exportar',config,async(request,reply)=>{
    const file=await run(request,exportHistory);
    return reply.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').header('Content-Disposition','attachment; filename="radar-comercial.xlsx"').send(file);
  });
  app.get('/historico/semanas/:id',config,request=>run(request,(db,f)=>dashboard(db,{...f,semana_id:z.object({id:z.string().uuid()}).parse(request.params).id})));
  app.get('/historico/contas/:id',config,request=>run(request,(db,f)=>timeline(db,z.object({id:z.string().uuid()}).parse(request.params).id,f)));
}
