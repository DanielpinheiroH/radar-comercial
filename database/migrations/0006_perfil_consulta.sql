ALTER TABLE usuarios DROP CONSTRAINT usuarios_perfil_check,
  ADD CONSTRAINT usuarios_perfil_check CHECK (perfil IN ('ADMIN','GESTOR','EXECUTIVO','CONSULTA'));
