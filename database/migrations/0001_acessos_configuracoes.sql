CREATE TABLE executivos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 160),
  email TEXT NOT NULL UNIQUE CHECK (email = lower(trim(email))),
  ativo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX executivos_email_ci ON executivos (lower(email));
CREATE TABLE usuarios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 160),
  email TEXT NOT NULL UNIQUE CHECK (email = lower(trim(email))),
  senha_hash TEXT NOT NULL,
  perfil TEXT NOT NULL CHECK (perfil IN ('ADMIN', 'GESTOR', 'EXECUTIVO')),
  executivo_id UUID UNIQUE REFERENCES executivos(id),
  ativo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (perfil <> 'EXECUTIVO' OR executivo_id IS NOT NULL)
);
CREATE UNIQUE INDEX usuarios_email_ci ON usuarios (lower(email));
CREATE TABLE sessoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id UUID NOT NULL REFERENCES usuarios(id),
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  CHECK (expires_at > created_at)
);
CREATE INDEX sessoes_usuario ON sessoes(usuario_id);
CREATE INDEX sessoes_expiracao ON sessoes(expires_at);
CREATE TABLE configuracoes (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  email_base_cc TEXT NOT NULL CHECK (email_base_cc = lower(trim(email_base_cc))),
  dia_envio SMALLINT NOT NULL CHECK (dia_envio BETWEEN 0 AND 6),
  horario_envio TIME NOT NULL,
  horario_lembrete TIME NOT NULL,
  horario_encerramento TIME NOT NULL,
  timezone TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (horario_envio < horario_lembrete AND horario_lembrete < horario_encerramento)
);
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;
CREATE TRIGGER executivos_updated BEFORE UPDATE ON executivos FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER usuarios_updated BEFORE UPDATE ON usuarios FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER configuracoes_updated BEFORE UPDATE ON configuracoes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
