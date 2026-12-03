-- Additive model: historical values and schedules remain unchanged.
ALTER TABLE semanas_comerciais ADD COLUMN versao_formulario SMALLINT NOT NULL DEFAULT 1 CHECK (versao_formulario IN (1,2));
ALTER TABLE semanas_comerciais ALTER COLUMN versao_formulario SET DEFAULT 2;
ALTER TABLE contas_radar DROP CONSTRAINT contas_radar_categoria_check;
ALTER TABLE contas_radar ADD CONSTRAINT contas_radar_categoria_check CHECK (categoria IN ('OPORTUNIDADES','PROJETOS_ESPECIAIS','CONTAS_TRAVADAS','POTENCIAL_INVESTIMENTO','NOVAS_CONTAS_RADAR'));
ALTER TABLE contas_radar ADD COLUMN modelo_financeiro SMALLINT NOT NULL DEFAULT 1 CHECK (modelo_financeiro IN (1,2));
ALTER TABLE contas_radar ADD COLUMN valor_atual NUMERIC(16,2) CHECK (valor_atual>=0);
ALTER TABLE contas_radar ADD COLUMN possivel_aumento NUMERIC(16,2) CHECK (possivel_aumento>=0);
ALTER TABLE contas_radar ADD CONSTRAINT contas_modelo_financeiro CHECK (
  (modelo_financeiro=1 AND valor_atual IS NULL AND possivel_aumento IS NULL) OR
  (modelo_financeiro=2 AND valor_atual_mensal IS NULL AND valor_potencial_mensal IS NULL AND valor_campanha IS NULL)
);
ALTER TABLE contas_radar ADD CONSTRAINT contas_financeiro_categoria CHECK (categoria='POTENCIAL_INVESTIMENTO' OR (valor_atual IS NULL AND possivel_aumento IS NULL));
CREATE TABLE projetos_anunciantes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conta_id UUID NOT NULL REFERENCES contas_radar(id),
  nome TEXT NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 200),
  nome_normalizado TEXT GENERATED ALWAYS AS (radar_nome_normalizado(nome)) STORED,
  ordem INTEGER NOT NULL CHECK (ordem>=0),
  UNIQUE(conta_id,nome_normalizado), UNIQUE(conta_id,ordem)
);
CREATE INDEX projetos_anunciantes_busca ON projetos_anunciantes(nome_normalizado);
CREATE TABLE rascunhos_radar (
  participante_id UUID PRIMARY KEY REFERENCES participantes_semana(id),
  conteudo JSONB NOT NULL CHECK (jsonb_typeof(conteudo)='object'),
  revisao INTEGER NOT NULL DEFAULT 1 CHECK (revisao>0),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
