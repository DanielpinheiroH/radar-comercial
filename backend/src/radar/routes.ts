import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { HttpError } from '../validation.js';
import { initializeWeekAutomation,shiftWeekAutomation } from '../automation/service.js';
import { reconcileEmailState } from '../email/queue.js';
import { draftSchema,draftParticipant,readDraft,saveDraft } from './drafts.js';
import { transaction } from '../security.js';
import { collections, selection } from './commercial.js';
import { commercialWorkbook } from './workbook.js';
import { commercialPdf } from './pdf.js';
import { defaultSchedule, localInstant } from './time.js';
import { confirmSchema, groupsSchema, localDateTime, newWeekSchema, submissionSchema } from './validation.js';
import { reusePrevious, audit, checkInterval, currentWeek, metrics, must, publicWeek, responseById, snapshot, submit, syncWeeks, weekById, weekColumns, writeAccounts } from './service.js';

type Guard = (request: FastifyRequest) => Promise<void>;
const uuid = z.string().uuid();
const params = (request: FastifyRequest) => z.object({ id: uuid, participanteId: uuid.optional(), respostaId: uuid.optional() }).parse(request.params);
const rate = { rateLimit: { max: 120, timeWindow: '1 minute' } };
export async function registerRadar(app: FastifyInstance, pool: Pool, guards: { admin: Guard; authenticate: Guard }) {
  const readWeek:Guard=async request=>{
    await guards.authenticate(request);
    if(!['ADMIN','CONSULTA'].includes(request.usuario!.perfil))throw new HttpError(403,'Acesso não permitido.');
  };
  const readCollection=<T>(fn:(db:PoolClient)=>Promise<T>,request:FastifyRequest)=>transaction(pool,async db=>{
    const role=request.usuario!.perfil;
    if(role==='ADMIN'){await syncWeeks(db);const result=await fn(db);await reconcileEmailState(db,new Date());return result;}
    if(role!=='CONSULTA')throw new HttpError(403,'Acesso não permitido.');
    return fn(db);
  },request,false);
  const run = <T>(fn: (db: PoolClient) => Promise<T>, request?: FastifyRequest, admin = true) => transaction(pool, async db => { await syncWeeks(db); const result=await fn(db); await reconcileEmailState(db,new Date()); return result; }, request, admin);
  for(const method of ['GET','POST'] as const)app.route({method,url:'/radar/rascunho/:id',preHandler:guards.authenticate,bodyLimit:1024*1024,handler:request=>run(async db=>{
    const user=request.usuario!;
    if(user.perfil!=='EXECUTIVO'||!user.executivo_id)throw new HttpError(403,'Rascunhos pertencem ao executivo autenticado.');
    const scope=z.object({executivo_id:uuid.optional()}).strict().parse(request.query);
    if(scope.executivo_id&&scope.executivo_id!==user.executivo_id)throw new HttpError(403,'O participante do rascunho não corresponde à sessão atual.');
    const participant=await draftParticipant(db,params(request).id,user.executivo_id,new Date());
    return method==='GET'?readDraft(db,participant):saveDraft(db,participant,draftSchema.parse(request.body));
  },request,false)});
  app.get('/public/radar/semana-atual', { config: rate }, () => run(async db => ({ semana: publicWeek(await currentWeek(db)) })));
  app.get('/public/radar/participantes', { config: rate }, () => run(async db => {
    const week = await currentWeek(db);
    if (week?.status !== 'ABERTA') return [];
    return (await db.query('SELECT executivo_id AS id,nome_snapshot AS nome FROM participantes_semana WHERE semana_id=$1 AND NOT dispensado ORDER BY nome_snapshot,executivo_id', [week.id])).rows;
  }));
  app.get('/public/radar/status/:executivoId', { config: rate }, request => run(async db => {
    const executive = z.object({ executivoId: uuid }).parse(request.params).executivoId;
    const weekId = z.object({ semana_id: uuid }).parse(request.query).semana_id;
    const result = await db.query(`SELECT p.dispensado,s.status,r.id AS resposta FROM participantes_semana p JOIN semanas_comerciais s ON s.id=p.semana_id
      LEFT JOIN respostas_semanais r ON r.participante_id=p.id WHERE p.semana_id=$1 AND p.executivo_id=$2`, [weekId,executive]);
    const item = result.rows[0];
    return { apto: !!item && !item.dispensado && item.status === 'ABERTA' && !item.resposta, respondeu: !!item?.resposta };
  }));
  app.post('/public/radar/respostas', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } }, bodyLimit: 1024 * 1024 }, async (request, reply) => {
    const input = submissionSchema.parse(request.body);
    return reply.code(201).send(await run(async db => { if((await db.query("SELECT modo_formulario FROM automacao_config WHERE id=1")).rows[0].modo_formulario!=='GERAL') throw new HttpError(403,'Acesse o link individual recebido por e-mail ou entre com sua conta de executivo.'); return submit(db,input,null); }));
  });
  for(const pdf of [false,true])app.get(pdf?'/semanas/exportar.pdf':'/semanas/exportar', { preHandler: readWeek, config: { rateLimit: { max: 15, timeWindow: '1 minute' } } }, async (request,reply) => {
    const filter=selection.parse(request.query);
    const report=await transaction(pool,db=>{if(!['ADMIN','CONSULTA'].includes(request.usuario!.perfil))throw new HttpError(403,'Acesso não permitido.');return collections(db,filter);},request,false);
    if(pdf)return reply.header('Cache-Control','private, no-store')
      .header('Content-Disposition','attachment; filename="'+report.filename.replace(/\.xlsx$/,'.pdf')+'"')
      .type('application/pdf').send(commercialPdf(report));
    const file=await commercialWorkbook(report);
    return reply.header('Cache-Control','private, no-store')
      .header('Content-Disposition', 'attachment; filename="'+report.filename+'"')
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(file);
  });
  app.get('/semanas', { preHandler: readWeek }, request => readCollection(async db => {
    const weeks = (await db.query(`SELECT ${weekColumns} FROM semanas_comerciais s ORDER BY s.data_inicio DESC`)).rows;
    const result=[];
    for(const week of weeks) result.push({...week,...await metrics(db,week.id)});
    return result;
  }, request));
  app.post('/semanas', { preHandler: guards.admin }, async (request, reply) => {
    const input = newWeekSchema.parse(request.body);
    return reply.code(201).send(await run(async db => {
      const config = must((await db.query('SELECT dia_envio,horario_envio::text,horario_encerramento::text,timezone FROM configuracoes WHERE id=1')).rows[0]);
      const schedule = defaultSchedule(input.data_referencia,config);
      if (input.abertura_local) schedule.abertura_em = localInstant(input.abertura_local,schedule.timezone);
      if (input.encerramento_local) schedule.encerramento_em = localInstant(input.encerramento_local,schedule.timezone);
      if ((await db.query('SELECT id FROM semanas_comerciais WHERE ano_iso=$1 AND semana_iso=$2', [schedule.ano_iso,schedule.semana_iso])).rowCount) throw new HttpError(409,'Esta semana comercial já foi cadastrada.');
      await checkInterval(db,schedule.abertura_em,schedule.encerramento_em);
      const result = (await db.query(`INSERT INTO semanas_comerciais(ano_iso,semana_iso,data_inicio,data_fim,abertura_em,encerramento_em,timezone,criado_por)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [schedule.ano_iso,schedule.semana_iso,schedule.data_inicio,schedule.data_fim,schedule.abertura_em,schedule.encerramento_em,schedule.timezone,request.usuario!.id])).rows[0];
      await initializeWeekAutomation(db,result.id);
      await syncWeeks(db);
      const week = await weekById(db,result.id);
      await audit(db,request.usuario!.id,week.id,'CRIAR_SEMANA',null,week);
      return week;
    },request));
  });
  app.get('/semanas/:id', { preHandler: readWeek }, request => readCollection(async db => { const week = await weekById(db,params(request).id); return { ...week, ...await metrics(db,week.id) }; },request));
  app.patch('/semanas/:id', { preHandler: guards.admin }, request => run(async db => {
    const input = z.object({ abertura_local: localDateTime, encerramento_local: localDateTime, confirmar: z.literal(true) }).strict().parse(request.body);
    const week = await weekById(db,params(request).id);
    if (!['PROGRAMADA','ABERTA'].includes(week.status)) throw new HttpError(409,'Use a ação de reabertura para uma coleta encerrada. Coletas canceladas não podem receber novos envios.');
    const start = localInstant(input.abertura_local,week.timezone); const end = localInstant(input.encerramento_local,week.timezone);
    if (week.status === 'ABERTA' && new Date(start) > new Date()) throw new HttpError(400,'Uma coleta aberta não pode retornar ao estado programado.');
    await checkInterval(db,start,end,week.id);
    await db.query('UPDATE semanas_comerciais SET abertura_em=$1,encerramento_em=$2 WHERE id=$3', [start,end,week.id]);
    await shiftWeekAutomation(db,week.id,week.abertura_em,start,end);
    await syncWeeks(db);
    const after = await weekById(db,week.id);
    await audit(db,request.usuario!.id,week.id,'ALTERAR_HORARIOS',week,after);
    return after;
  },request));
  for (const action of ['abrir','encerrar','reabrir','cancelar'] as const) app.post(`/semanas/:id/${action}`, { preHandler: guards.admin }, request => run(async db => {
    const input = confirmSchema.parse(request.body); const week = await weekById(db,params(request).id);
    if (week.status === 'CANCELADA') throw new HttpError(409,'A coleta está cancelada e não pode ser reaberta.');
    const now = (await db.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]!.now;
    if (action === 'abrir' || action === 'reabrir') {
      if (week.status !== (action === 'abrir' ? 'PROGRAMADA' : 'ENCERRADA')) throw new HttpError(409,'Ação incompatível com o estado atual da coleta.');
      const end = input.encerramento_local ? localInstant(input.encerramento_local,week.timezone) : week.encerramento_em;
      await checkInterval(db,now,end,week.id);
      await db.query("UPDATE semanas_comerciais SET abertura_em=$1,encerramento_em=$2,status='ABERTA' WHERE id=$3", [now,end,week.id]);
      await snapshot(db,week.id);
    } else if (action === 'encerrar') {
      if (week.status !== 'ABERTA') throw new HttpError(409,'Somente uma coleta aberta pode ser encerrada.');
      await db.query("UPDATE semanas_comerciais SET status='ENCERRADA',encerramento_em=$1 WHERE id=$2", [now,week.id]);
    } else await db.query("UPDATE semanas_comerciais SET status='CANCELADA' WHERE id=$1", [week.id]);
    const after = await weekById(db,week.id);
    await audit(db,request.usuario!.id,week.id,`${action.toUpperCase()}_COLETA`,week,after);
    return after;
  },request));
  app.get('/semanas/:id/participantes', { preHandler: readWeek }, request => readCollection(async db => {
    const week = await weekById(db,params(request).id);
    const query = z.object({ busca: z.string().max(160).default(''), status: z.enum(['Respondido','Pendente','Dispensado']).optional() }).parse(request.query);
    return (await db.query(`SELECT p.id,p.executivo_id,p.nome_snapshot,p.dispensado,r.id AS resposta_id,r.enviado_em,
      (SELECT count(*)::int FROM contas_radar c WHERE c.resposta_id=r.id AND c.removida_em IS NULL) AS quantidade_contas,
      CASE WHEN r.id IS NOT NULL THEN 'Respondido' WHEN p.dispensado THEN 'Dispensado' ELSE 'Pendente' END AS situacao
      FROM participantes_semana p LEFT JOIN respostas_semanais r ON r.participante_id=p.id
      WHERE p.semana_id=$1 AND p.nome_snapshot ILIKE $2 AND ($3::text IS NULL OR CASE WHEN r.id IS NOT NULL THEN 'Respondido' WHEN p.dispensado THEN 'Dispensado' ELSE 'Pendente' END=$3) ORDER BY p.nome_snapshot`, [week.id,`%${query.busca}%`,query.status ?? null])).rows;
  },request));
  app.post('/semanas/:id/participantes', { preHandler: guards.admin }, request => run(async db => {
    const input = z.object({ executivo_id: uuid, confirmar: z.literal(true) }).strict().parse(request.body);
    const week = await weekById(db,params(request).id);
    if (week.status !== 'ABERTA') throw new HttpError(409,'Participantes só podem ser incluídos em uma coleta aberta.');
    const executive = must((await db.query('SELECT nome,email,ativo FROM executivos WHERE id=$1', [input.executivo_id])).rows[0]);
    if (!executive.ativo) throw new HttpError(400,'Selecione um executivo ativo.');
    if ((await db.query('SELECT id FROM participantes_semana WHERE semana_id=$1 AND executivo_id=$2', [week.id,input.executivo_id])).rowCount) throw new HttpError(409,'Executivo já participante. Use a ação de reincluir se estiver dispensado.');
    const participant = (await db.query('INSERT INTO participantes_semana(semana_id,executivo_id,nome_snapshot,email_snapshot) VALUES($1,$2,$3,$4) RETURNING id,executivo_id,nome_snapshot,dispensado', [week.id,input.executivo_id,executive.nome,executive.email])).rows[0];
    await audit(db,request.usuario!.id,week.id,'INCLUIR_PARTICIPANTE',null,participant);
    return participant;
  },request));
  app.patch('/semanas/:id/participantes/:participanteId', { preHandler: guards.admin }, request => run(async db => {
    const input = z.object({ dispensado: z.boolean(), confirmar: z.literal(true) }).strict().parse(request.body);
    const path = params(request); const week = await weekById(db,path.id);
    if (week.status !== 'ABERTA') throw new HttpError(409,'Participantes só podem ser alterados em uma coleta aberta.');
    const before = must((await db.query('SELECT id,nome_snapshot,dispensado FROM participantes_semana WHERE id=$1 AND semana_id=$2', [path.participanteId,week.id])).rows[0]);
    const after = (await db.query('UPDATE participantes_semana SET dispensado=$1 WHERE id=$2 RETURNING id,nome_snapshot,dispensado', [input.dispensado,before.id])).rows[0];
    await audit(db,request.usuario!.id,week.id,input.dispensado ? 'DISPENSAR_PARTICIPANTE' : 'REINCLUIR_PARTICIPANTE',before,after);
    return after;
  },request));
  app.get('/semanas/:id/respostas', { preHandler: guards.admin }, request => run(async db => {
    const week = await weekById(db,params(request).id);
    return (await db.query('SELECT r.id,r.executivo_id,r.enviado_em,r.atualizado_em,p.nome_snapshot FROM respostas_semanais r JOIN participantes_semana p ON p.id=r.participante_id WHERE r.semana_id=$1 ORDER BY p.nome_snapshot', [week.id])).rows;
  },request));
  app.post('/semanas/:id/respostas', { preHandler: guards.admin, bodyLimit: 1024 * 1024 }, async (request, reply) => {
    const input = submissionSchema.extend({ confirmar: z.literal(true) }).parse(request.body);
    if (input.semana_id !== params(request).id) throw new HttpError(400,'Semana da resposta inválida.');
    return reply.code(201).send(await run(db => submit(db,input,request.usuario!.id),request));
  });
  app.get('/semanas/:id/respostas/:respostaId', { preHandler: readWeek }, request => readCollection(db => responseById(db,params(request).id,params(request).respostaId!),request));
  app.patch('/semanas/:id/respostas/:respostaId', { preHandler: guards.admin, bodyLimit: 1024 * 1024 }, request => run(async db => {
    const input = z.object({ contas: groupsSchema, confirmar: z.literal(true), atualizado_em: z.string().datetime(), autorizar_cancelada: z.boolean().optional(), motivo: z.string().trim().min(5).max(500).optional() }).strict().parse(request.body);
    const path = params(request); const week = await weekById(db,path.id); const before = await responseById(db,week.id,path.respostaId!);
    if (week.status === 'CANCELADA' && (!input.autorizar_cancelada || !input.motivo)) throw new HttpError(409,'Confirme explicitamente a correção da coleta cancelada e informe o motivo.');
    if (new Date(input.atualizado_em).getTime() !== new Date(before.atualizado_em).getTime()) throw new HttpError(409,'Esta resposta foi alterada por outro administrador. Recarregue antes de salvar.');
    // Preserve old account versions, including IDs referenced by later weeks.
    await db.query('UPDATE contas_radar SET removida_em=clock_timestamp() WHERE resposta_id=$1 AND removida_em IS NULL', [before.id]);
    await writeAccounts(db,before.id,before.executivo_id,week.id,input.contas,true);
    await db.query('UPDATE respostas_semanais SET atualizado_em=clock_timestamp(),atualizado_por=$1 WHERE id=$2', [request.usuario!.id,before.id]);
    const after = await responseById(db,week.id,before.id);
    await audit(db,request.usuario!.id,week.id,week.status === 'CANCELADA' ? 'EDITAR_RESPOSTA_CANCELADA' : 'EDITAR_RESPOSTA',before,{ ...after, motivo: input.motivo ?? null },before.id);
    return after;
  },request));
  app.get('/semanas/:id/auditoria', { preHandler: guards.admin }, request => run(async db => {
    await weekById(db,params(request).id);
    return (await db.query('SELECT a.*,u.nome AS usuario_nome FROM auditoria_radar a LEFT JOIN usuarios u ON u.id=a.usuario_id WHERE semana_id=$1 ORDER BY a.created_at DESC,a.id', [params(request).id])).rows;
  },request));
  app.get('/radar/reaproveitamento', { preHandler: guards.authenticate }, request => run(async db => {
    const query = z.object({ semana_id: uuid, executivo_id: uuid }).strict().parse(request.query);
    const user = request.usuario!;
    if (user.perfil !== 'ADMIN' && !(user.perfil === 'EXECUTIVO' && user.executivo_id === query.executivo_id)) throw new HttpError(403,'Acesso não permitido.');
    return reusePrevious(db,query.semana_id,query.executivo_id);
  },request,false));
  app.post('/radar/respostas', { preHandler: guards.authenticate, config: { rateLimit: { max: 20, timeWindow: '1 minute' } }, bodyLimit: 1024 * 1024 }, async (request,reply) => {
    const input = submissionSchema.parse(request.body);
    return reply.code(201).send(await run(db => {
      if (request.usuario!.perfil !== 'EXECUTIVO' || request.usuario!.executivo_id !== input.executivo_id) throw new HttpError(403,'O envio autenticado deve pertencer ao executivo vinculado.');
      return submit(db,input,request.usuario!.id,false);
    },request,false));
  });
}
