-- Exact normalized-name matching only: no fuzzy associations or customer master.
CREATE FUNCTION radar_nome_normalizado(valor TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT regexp_replace(lower(normalize(btrim(regexp_replace(valor, '\s+', ' ', 'g')), NFD)), U&'[\0300-\036f]', '', 'g')
$$;
CREATE INDEX contas_analise_categoria ON contas_radar(resposta_id,categoria,id) WHERE removida_em IS NULL;
CREATE INDEX contas_nome_normalizado ON contas_radar(radar_nome_normalizado(nome_conta),resposta_id) WHERE removida_em IS NULL;
CREATE INDEX contas_vinculo_origem ON contas_radar(conta_origem_id) WHERE conta_origem_id IS NOT NULL;
CREATE INDEX participantes_analise_executivo ON participantes_semana(executivo_id,semana_id);
CREATE INDEX semanas_analise_periodo ON semanas_comerciais(data_inicio DESC,id);
