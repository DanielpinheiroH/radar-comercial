CREATE TABLE semanas_comerciais (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ano_iso INTEGER NOT NULL,
  semana_iso INTEGER NOT NULL CHECK (semana_iso BETWEEN 1 AND 53),
  data_inicio DATE NOT NULL,
  data_fim DATE NOT NULL,
  abertura_em TIMESTAMPTZ NOT NULL,
  encerramento_em TIMESTAMPTZ NOT NULL,
  timezone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PROGRAMADA' CHECK (status IN ('PROGRAMADA','ABERTA','ENCERRADA','CANCELADA')),
  participantes_registrados_em TIMESTAMPTZ,
  criado_por UUID REFERENCES usuarios(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(ano_iso,semana_iso),
  CHECK (encerramento_em > abertura_em),
  CHECK (extract(isodow FROM data_inicio)=1 AND data_fim=data_inicio+4),
  CHECK (extract(isoyear FROM data_inicio)=ano_iso AND extract(week FROM data_inicio)=semana_iso)
);
CREATE UNIQUE INDEX uma_coleta_aberta ON semanas_comerciais ((true)) WHERE status='ABERTA';
CREATE INDEX semanas_horarios ON semanas_comerciais(abertura_em,encerramento_em);
CREATE TABLE participantes_semana (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  semana_id UUID NOT NULL REFERENCES semanas_comerciais(id),
  executivo_id UUID NOT NULL REFERENCES executivos(id),
  nome_snapshot TEXT NOT NULL,
  email_snapshot TEXT NOT NULL,
  dispensado BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(semana_id,executivo_id),
  UNIQUE(id,semana_id,executivo_id)
);
CREATE TABLE respostas_semanais (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  semana_id UUID NOT NULL REFERENCES semanas_comerciais(id),
  executivo_id UUID NOT NULL REFERENCES executivos(id),
  participante_id UUID NOT NULL,
  enviado_em TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  atualizado_por UUID REFERENCES usuarios(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(semana_id,executivo_id),
  FOREIGN KEY(participante_id,semana_id,executivo_id) REFERENCES participantes_semana(id,semana_id,executivo_id)
);
CREATE TABLE contas_radar (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resposta_id UUID NOT NULL REFERENCES respostas_semanais(id),
  categoria TEXT NOT NULL CHECK (categoria IN ('OPORTUNIDADES','CONTAS_TRAVADAS','POTENCIAL_INVESTIMENTO','NOVAS_CONTAS_RADAR')),
  nome_conta TEXT NOT NULL CHECK(length(trim(nome_conta)) BETWEEN 1 AND 200),
  observacao TEXT CHECK(length(observacao)<=5000),
  valor_atual_mensal NUMERIC(16,2) CHECK(valor_atual_mensal>=0),
  valor_potencial_mensal NUMERIC(16,2) CHECK(valor_potencial_mensal>=0),
  valor_campanha NUMERIC(16,2) CHECK(valor_campanha>=0),
  conta_origem_id UUID REFERENCES contas_radar(id),
  ordem INTEGER NOT NULL CHECK(ordem>=0),
  removida_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK(valor_potencial_mensal IS NULL OR valor_atual_mensal IS NULL OR valor_potencial_mensal>=valor_atual_mensal),
  CHECK(categoria='POTENCIAL_INVESTIMENTO' OR (valor_atual_mensal IS NULL AND valor_potencial_mensal IS NULL AND valor_campanha IS NULL))
);
CREATE INDEX contas_resposta ON contas_radar(resposta_id,ordem) WHERE removida_em IS NULL;
CREATE INDEX respostas_executivo ON respostas_semanais(executivo_id,semana_id);
CREATE TABLE auditoria_radar (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id UUID REFERENCES usuarios(id),
  semana_id UUID REFERENCES semanas_comerciais(id),
  resposta_id UUID REFERENCES respostas_semanais(id),
  acao TEXT NOT NULL,
  dados_anteriores JSONB,
  dados_posteriores JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX auditoria_semana ON auditoria_radar(semana_id,created_at);
CREATE TRIGGER semanas_updated BEFORE UPDATE ON semanas_comerciais FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER respostas_updated BEFORE UPDATE ON respostas_semanais FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER contas_updated BEFORE UPDATE ON contas_radar FOR EACH ROW EXECUTE FUNCTION set_updated_at();
