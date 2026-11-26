CREATE TABLE automacao_config (
  id INTEGER PRIMARY KEY CHECK(id=1),
  habilitada BOOLEAN NOT NULL DEFAULT false,
  lembrete_habilitado BOOLEAN NOT NULL DEFAULT true,
  modo_formulario TEXT NOT NULL DEFAULT 'GERAL' CHECK(modo_formulario IN ('GERAL','INDIVIDUAL')),
  bloqueio_smtp BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO automacao_config(id) VALUES(1);
CREATE TABLE automacao_estado (
  id INTEGER PRIMARY KEY CHECK(id=1),ultimo_ciclo_em TIMESTAMPTZ,proximo_ciclo_em TIMESTAMPTZ,ultimo_erro TEXT
);
INSERT INTO automacao_estado(id) VALUES(1);
ALTER TABLE semanas_comerciais ADD COLUMN origem TEXT NOT NULL DEFAULT 'MANUAL' CHECK(origem IN ('MANUAL','AUTOMATICA'));
ALTER TABLE semanas_comerciais ADD COLUMN disparo_em TIMESTAMPTZ;
ALTER TABLE semanas_comerciais ADD COLUMN lembrete_em TIMESTAMPTZ;
ALTER TABLE semanas_comerciais ADD COLUMN lembrete_habilitado BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE semanas_comerciais ADD COLUMN suspensa BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE participantes_semana ADD COLUMN envio_bloqueado BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE participantes_semana ADD CONSTRAINT participante_semana_par UNIQUE(id,semana_id);
CREATE TABLE autorizacoes_formulario (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  semana_id UUID NOT NULL REFERENCES semanas_comerciais(id),
  participante_id UUID NOT NULL REFERENCES participantes_semana(id),
  token_hash TEXT NOT NULL UNIQUE,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  expira_em TIMESTAMPTZ NOT NULL,
  utilizado_em TIMESTAMPTZ,revogado_em TIMESTAMPTZ,motivo_revogacao TEXT,
  UNIQUE(id,semana_id,participante_id),
  FOREIGN KEY(participante_id,semana_id) REFERENCES participantes_semana(id,semana_id)
);
CREATE INDEX autorizacoes_participante ON autorizacoes_formulario(participante_id) WHERE utilizado_em IS NULL AND revogado_em IS NULL;
CREATE TABLE emails_fila (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  semana_id UUID REFERENCES semanas_comerciais(id),
  participante_id UUID REFERENCES participantes_semana(id),
  resposta_id UUID REFERENCES respostas_semanais(id),
  autorizacao_id UUID REFERENCES autorizacoes_formulario(id),
  tipo TEXT NOT NULL CHECK(tipo IN ('SOLICITACAO_PREENCHIMENTO','LEMBRETE_PREENCHIMENTO','CONFIRMACAO_RESPOSTA','REENVIO_MANUAL','TESTE_SMTP')),
  finalidade TEXT NOT NULL CHECK(finalidade IN ('SOLICITACAO_PREENCHIMENTO','LEMBRETE_PREENCHIMENTO','CONFIRMACAO_RESPOSTA','TESTE_SMTP')),
  origem TEXT NOT NULL DEFAULT 'AUTOMATICA' CHECK(origem IN ('AUTOMATICA','MANUAL')),
  destinatario TEXT NOT NULL,copia TEXT,
  assunto TEXT NOT NULL,
  contas_ids UUID[] NOT NULL DEFAULT '{}',
  segredo_temporario TEXT,
  status TEXT NOT NULL DEFAULT 'PENDENTE' CHECK(status IN ('PENDENTE','PROCESSANDO','ENVIADO','FALHA_TEMPORARIA','FALHA_DEFINITIVA','ENVIO_INDETERMINADO','CANCELADO')),
  prioridade INTEGER NOT NULL DEFAULT 10,
  agendado_em TIMESTAMPTZ NOT NULL,proxima_tentativa_em TIMESTAMPTZ NOT NULL,
  quantidade_tentativas INTEGER NOT NULL DEFAULT 0 CHECK(quantidade_tentativas BETWEEN 0 AND 5),
  maximo_tentativas INTEGER NOT NULL DEFAULT 5 CHECK(maximo_tentativas BETWEEN 1 AND 5),
  chave_idempotencia TEXT NOT NULL UNIQUE,
  bloqueado_em TIMESTAMPTZ,bloqueado_por UUID,envio_iniciado_em TIMESTAMPTZ,
  enviado_em TIMESTAMPTZ,message_id TEXT,ultimo_erro TEXT,
  usuario_id UUID REFERENCES usuarios(id),motivo TEXT,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),atualizado_em TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(participante_id,semana_id) REFERENCES participantes_semana(id,semana_id),
  FOREIGN KEY(autorizacao_id,semana_id,participante_id) REFERENCES autorizacoes_formulario(id,semana_id,participante_id)
);
CREATE INDEX emails_pendentes ON emails_fila(proxima_tentativa_em,prioridade,id) WHERE status IN ('PENDENTE','FALHA_TEMPORARIA');
CREATE INDEX emails_historico ON emails_fila(criado_em DESC,id);
CREATE INDEX emails_semana ON emails_fila(semana_id,participante_id,finalidade);
CREATE INDEX emails_bloqueados ON emails_fila(bloqueado_em) WHERE status='PROCESSANDO';
CREATE TABLE automacao_execucoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),semana_id UUID REFERENCES semanas_comerciais(id),
  tipo_tarefa TEXT NOT NULL,chave_idempotencia TEXT NOT NULL UNIQUE,
  agendado_em TIMESTAMPTZ,iniciado_em TIMESTAMPTZ NOT NULL,concluido_em TIMESTAMPTZ,
  status TEXT NOT NULL CHECK(status IN ('CONCLUIDA','IGNORADA','FALHA')),
  quantidade_processada INTEGER NOT NULL DEFAULT 0,quantidade_ignorada INTEGER NOT NULL DEFAULT 0,quantidade_falhas INTEGER NOT NULL DEFAULT 0,
  erro_resumido TEXT,criado_em TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX execucoes_historico ON automacao_execucoes(criado_em DESC,id);
