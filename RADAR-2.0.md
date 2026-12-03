# Radar Comercial 2.0 — Etapa 01

## Diagnóstico e plano de execução

Base: React/Vite/TypeScript, Fastify, PostgreSQL com SQL e pg. A fila persistente usa chave de idempotência independente do assunto. Autorizações individuais são trocadas por cookie HttpOnly e validadas no servidor. Edições administrativas preservam versões anteriores dos registros. Consultas analíticas usam transação somente leitura e permissões por executivo.

Pontos de atenção: quatro categorias fixas; financeiro mensal/campanha; prazo padrão no dia de abertura; formulário integral; histórico com colunas financeiras genéricas; testes existentes carregam ambiente local. Docker indisponível na primeira inspeção. Nenhuma credencial ou banco existente será utilizado.

## Decisões

- Manter dados v1 e colunas antigas. Acrescentar versão do formulário e campos v2 separados; nunca converter valores mensais/campanhas em estimativas sem periodicidade.
- Projetos são registros comerciais com anunciantes vinculados; normalização é estimativa nominal, não identificação jurídica.
- Rascunhos ficam no PostgreSQL, vinculados ao participante, com autorização e prazo verificados em cada operação. Acesso geral anônimo não permite persistir/recuperar dados comerciais pelo nome selecionado.
- Preservar fila, chaves, destinatários e tokens. Novas semanas usam programação v2; semanas existentes não sofrem reprogramação automática.
- Construir wizard compartilhado com revisão, componentes de informação específicos por categoria e tokens visuais restritos às telas do escopo.
- Atualizar analíticos, exportação filtrada, coletas e compatibilidade da apresentação; testar com dados fictícios.

## Sequência

1. Inspeção e isolamento dos testes.
2. Migrations aditivas, validações e domínio versionado.
3. Agenda e rascunhos autorizados.
4. Wizard e componentes visuais.
5. Dashboard, histórico/exportação e gestão de coletas.
6. Compatibilidade, testes, revisão visual e homologação.

## Implantação e rollback (não executar nesta etapa)

Antes de publicar, validar migrations em cópia isolada e backup restaurável; registrar imagens anterior/nova. Pausar processamento de e-mails durante troca coordenada do backend/frontend. Aplicar migration incremental sem apagar dados. Validar readiness e permissões antes de liberar tráfego. Não executar seeds reais.

Não reprogramar semanas históricas. Semanas futuras devem ser listadas e aprovadas individualmente, excluindo exceções administrativas, autorizações emitidas, respostas e envios iniciados; reaplicar validação de sobreposição sob transação e registrar auditoria. Preservar habilitação do lembrete e chaves da fila.

Rollback exige versão compatível com o schema aditivo e com registros v2. Não remover colunas, projetos ou rascunhos para voltar ao código antigo. O readiness v1 compara a lista exata de migrations: rollback para imagem v1 sem adaptação não é seguro após migração. Manter dados e restaurar somente aplicação compatível; restauração de banco não é rollback de rotina.

## Entrega e validação — 02/12/2026

Implementação preservada e retomada sobre a árvore de trabalho existente. Escopo: wizard de seis etapas, projetos/anunciantes, financeiro v2, rascunhos autorizados, dashboard, histórico com Excel e coletas. Apresentação e e-mails receberam somente compatibilidade. Login, navegação, executivos, usuários, automação e configurações não receberam redesign.

Correções encontradas na regressão: impedir envio implícito ao trocar o último botão do wizard; preservar a etapa e os dados durante verificação após falha de rede; não sobrescrever reaproveitamento com rascunho antigo; cores herdadas com contraste insuficiente no tema escuro; separar valores históricos nos resumos financeiros. O autosave usa intervalo de 2,5 segundos para respeitar o limite de requisições do acesso individual.

As evidências finais ficam em `.test-artifacts/`, `test-results/` e `playwright-report/`. São arquivos locais ignorados pelo Git e pelo contexto Docker; não fazem parte da publicação. O ESLint ignora os relatórios gerados, não o código-fonte. Não usar `git add -f` nesses diretórios. Antes de futura publicação, repetir `git diff --cached --name-only` e verificar a lista explicitamente. O staging desta entrega permanece vazio.

## Resultados verificáveis

| Verificação | Resultado | Evidência local ignorada pelo Git |
| --- | --- | --- |
| Backend, integração e segurança | 128/128 aprovados, zero falhas e zero testes ignorados; execução em série com PostgreSQL isolado | `.test-artifacts/v2-tests-final.log` |
| Regressão E2E Chromium | 13/13 aprovados; autenticação, perfis, cadastros, formulários, rascunho, rede, duplicidade, coletas, apresentação, automação simulada e templates | `.test-artifacts/v2-e2e-final.log` |
| Responsividade E2E | 11 rotas em 8 resoluções, de 360 a 2560 pixels, sem overflow horizontal de página | `.test-artifacts/screenshots/` |
| Temas claro/escuro | 24 combinações de quatro telas × três larguras × dois temas; sem violações detectadas pelo axe nos critérios WCAG A/AA selecionados | `.test-artifacts/visual-v2/results.json` |
| Wizard preenchido | 12 combinações de projetos/revisão × três larguras × dois temas; sem violações detectadas ou overflow | `.test-artifacts/visual-v2/wizard-results.json` |
| Migration | Preservação de identidade, valores e horários históricos; rollback transacional ensaiado em schema fictício | `.test-artifacts/migration-v2.log` |
| Typecheck, lint e build | Aprovados | `.test-artifacts/*-final.log` |
| Dependências | 0 vulnerabilidades reportadas pelo npm audit do lockfile | `.test-artifacts/audit-final.json` |
| Carga e concorrência | 500 requisições sem erros HTTP; 50 tentativas de envio produziram 11 respostas únicas e 39 conflitos esperados, sem perda/duplicidade | `.test-artifacts/performance.json` |
| HTTP local | Frontend, health, database, readiness, login e sessão: 200; origem não autorizada: 403; cookie HttpOnly recebido | Validação HTTP direta na homologação |
| Publicação de temporários | Nenhum arquivo temporário rastreado; staging vazio; exclusões Git e Docker verificadas | `.test-artifacts/source-security-review.json` |

A auditoria automatizada de acessibilidade não substitui testes assistivos em aparelhos físicos. Capturas desktop, tablet e celular foram também inspecionadas visualmente. Não se trata de certificação de conformidade integral.

### Reprodução isolada

Não carregar `.env`. O banco exclusivo de testes deve estar disponível em 55433. Os cenários descartáveis usam schemas aleatórios diferentes do schema persistente de homologação:

```powershell
node --import ./scripts/isolated-env.mjs --import tsx --test --test-concurrency=1 backend/test/*.test.ts
node --import ./scripts/isolated-env.mjs node_modules/@playwright/test/cli.js test
node --import ./scripts/isolated-env.mjs --import tsx scripts/performance.ts
$env:RADAR_SKIP_ENV_FILE='1'
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
```

Executar as suítes de banco sequencialmente: os locks transacionais globais da aplicação são compartilhados entre schemas da mesma instância. O E2E desliga o timer de automação e testa os ciclos por disparos simulados explícitos, mantendo o transporte real indisponível.

## Acesso local

- URL: **http://localhost:5176**. Backend exclusivo: `127.0.0.1:3003`, acessado pelo proxy `/api` do Vite. Não usar o IP externo ou a API de produção.
- Banco exclusivo de testes PostgreSQL 16 em `127.0.0.1:55433`; schema persistente identificado em `.test-artifacts/homolog-v2.json`.
- Acessos de homologação são locais e foram entregues separadamente. Configurações, credenciais de teste e dados persistentes dessa homologação não integram a release.
- SMTP, fila de envio e agendamento automático desabilitados; o transporte lança erro se houver tentativa de envio. Nenhuma credencial real é carregada.
- Reiniciar, se necessário, com `node --import ./scripts/isolated-env.mjs --import tsx scripts/homolog-server.ts` na raiz. O script reutiliza o schema salvo e não executa reset de homologação existente. Não apagar o arquivo de estado nem o container/volume.
- Esses dois scripts são ferramentas locais ignoradas pelo Git e Docker; não estarão presentes em uma cópia nova do repositório. As suítes versionadas recebem um `TEST_DATABASE_URL` isolado fornecido pelo operador, com `RADAR_SKIP_ENV_FILE=1`, ambiente de teste e envio desabilitado. Os exemplos acima com o preload referem-se exclusivamente a esta máquina.
- Encerrar somente o processo de homologação (Ctrl+C no terminal que o iniciou). Isso não apaga os registros. As portas são locais, sem abertura de firewall.
- As datas das coletas fictícias não são prorrogadas silenciosamente: quando encerrarem, usar as ações administrativas da própria homologação para abrir uma nova coleta fictícia.
- Após o reinício final foram conferidos os mesmos 11 IDs de executivos, 64 respostas e quatro vínculos de anunciantes; automação permanece desabilitada.

## Procedimento de implantação futura — somente após autorização

Não executado nesta entrega. Não reutilizar os scripts de testes em produção. Não copiar `.test-artifacts`, credenciais fictícias, snapshots, screenshots ou bancos de teste para a VPS.

1. Registrar as imagens/digests em uso e o artefato frontend correspondente. Validar backup restaurável em ambiente isolado e retenção. Não imprimir variáveis/segredos nem substituir configurações locais.
2. Agendar a troca entre coletas, sem coleta v1 em andamento. Manter SMTP e automação desligados durante toda a janela. Bloquear acesso à aplicação durante a migração/troca para evitar frontend antigo enviando ao backend novo.
3. Revisar coletas futuras já cadastradas. A migration preserva suas datas e sua versão histórica. Para adotar o modelo v2 em uma coleta futura existente, exigir aprovação individual, ausência de respostas, autorizações individuais e mensagens de fila; revisar auditoria e exceções manuais. Alterar horários/versão sob transação e bloqueio, validar sobreposição e registrar antes/depois. Não executar UPDATE em massa nem alterar coletas históricas. A alternativa operacional é adiar a implantação até o encerramento dessas coletas na versão anterior. Não abrir coleta legada com o wizard v2 sem a revisão de versão aprovada.
4. Preparar imagem nova, identificada por tag imutável aprovada. Preservar o mesmo nome de projeto Compose, rede e volume. Os comandos abaixo são um roteiro, não foram executados; exigem a configuração local já existente da VPS e uma tag aprovada:

```sh
cd /opt/radar-comercial
export APP_VERSION='<tag-imutavel-aprovada>'
docker compose --env-file .env.vps -f docker-compose.vps.yml build backend
docker compose --env-file .env.vps -f docker-compose.vps.yml stop backend
docker compose --env-file .env.vps -f docker-compose.vps.yml --profile tools run --rm --no-deps migrate
docker compose --env-file .env.vps -f docker-compose.vps.yml up -d --no-deps backend
curl --fail http://127.0.0.1:8070/api/health
curl --fail http://127.0.0.1:8070/api/health/database
curl --fail http://127.0.0.1:8070/api/health/ready
```

O nome `.env.vps` é o caminho esperado pelo roteiro; confirmar o arquivo local efetivamente usado sem copiá-lo ou exibi-lo. Não executar `docker compose config` em logs públicos, pois expande segredos. Se o usuário de migrations não possuir os privilégios necessários, interromper e revisar o papel específico; não conceder superusuário à aplicação.

5. Publicar o frontend v2 correspondente somente na mesma janela autorizada. Manter proxy `/api`, origem HTTPS específica, cookies Secure/HttpOnly, CSRF e permissões. Validar login, leitura histórica, formulário v2, exportação e apresentação antes de reabrir acesso. Não habilitar e-mails automaticamente.
6. Conferir contagens/identidades de executivos, respostas, auditorias e filas antes/depois. Chaves de idempotência não mudaram. Nenhuma operação de migração reabre mensagens enviadas ou reprograma a fila. Eventual reativação operacional exige autorização separada.

## Compatibilidade e rollback

Validação adicional para o commit: o teste `v2: reiniciar aplicação compatível preserva schema, financeiro e projetos` abre e fecha duas instâncias da aplicação v2 sobre o mesmo schema 0005. Readiness retorna 200; snapshots de executivos, semanas, participantes, respostas, contas, anunciantes, rascunhos, fila, auditoria e checksums permanecem idênticos. Esse ensaio valida a reutilização do banco pelo código compatível; não representa um teste de imagem Docker na VPS nem torna a v1 compatível.

Na primeira implantação v2 não existe, por definição, uma versão v2 anterior já aprovada em produção. Preparar e guardar o digest da imagem v2 homologada e seu frontend correspondente como artefatos de recuperação. Se o problema for infraestrutura/publicação, reinstalar esses mesmos artefatos preservando o banco. Se o defeito estiver nesse código, manter manutenção e corrigir progressivamente; não recuperar tráfego com a v1. Para releases posteriores, registrar a última imagem v2 compatível como destino de rollback. A janela de implantação só pode ser liberada com essa estratégia e os artefatos identificados.

- `0001` a `0004` permanecem intactas. `0005_radar_v2.sql` é aditiva: preserva valores antigos, atribui modelo 1 aos registros existentes e usa modelo 2 para novas semanas. Colunas financeiras novas começam nulas. Não existe conversão automática mensal/campanha → estimativas v2.
- O executor verifica checksum, serializa migrations por advisory lock e aplica cada arquivo e seu registro em uma única transação. Falha antes do COMMIT desfaz somente aquela migration. Os ALTER TABLE exigem locks: planejar janela de manutenção, não tentar repetidamente sob tráfego.
- **A versão 1 publicada não é rollback compatível após 0005**: readiness exige a lista exata de migrations e o código antigo não compreende projetos/financeiro v2. Não apagar `schema_migrations` nem remover colunas/tabelas para forçar sua inicialização.
- Antes da migration, rollback é restaurar a imagem/frontend anterior, sem mudar o banco.
- Depois da migration, rollback rotineiro é voltar a uma imagem e frontend previamente ensaiados que aceitem 0005 e preservem os registros v2. Registrar seus digests antes da liberação. Se ainda não existir esse artefato compatível, manter a aplicação em manutenção e aplicar correção progressiva; não prometer retorno direto à v1.
- Somente trocar o serviço backend com `up -d --no-deps backend`; não usar `down -v`, prune, reset, seeds ou recriação de PostgreSQL. Preservar volume, configuração, auditoria, filas e histórico.
- Restauração de backup é recuperação de desastre, não rollback rotineiro. Exige autorização explícita e plano de reconciliação de qualquer escrita posterior ao backup.

## Limites e riscos operacionais

A revisão visual usa Chromium com emulação de viewport, não aparelhos físicos. Não houve ensaio na VPS, SMTP real, HTTPS de produção ou banco corporativo. Financeiro v2 contém estimativas sem periodicidade uniforme e pode incluir sobreposição nominal; a interface explicita essas limitações. Nomes normalizados não identificam pessoas jurídicas. A migração de coletas futuras e a seleção de artefato compatível para rollback são decisões da futura janela de implantação.

**Ressalva de desempenho:** todos os cenários usuais atingiram as metas locais. No conjunto de estresse (536 contas na semana), apresentação com 25 acessos simultâneos teve p95 de 2.850 ms; dashboard com 50, 1.766 ms; apresentação com 50, 6.222 ms. A meta dessas consultas era 1.500 ms. Não houve erros HTTP nem corrupção/duplicidade. Portanto, o teste funcional de carga passou, mas a meta de latência não foi integralmente atendida. Os resultados são de uma máquina local compartilhada, com uma onda por cenário; não comprovam capacidade da VPS. Antes de liberar uso em alta concorrência, repetir a carga no ambiente de destino autorizado e decidir sobre otimização. Nenhuma expansão de escopo para essa otimização foi realizada.

Somente o commit local foi autorizado para esta preparação. Push, deploy, migration em produção e envio real não foram executados. A homologação do usuário e a autorização de publicação permanecem etapas operacionais separadas.

## Vercel: compatibilidade e promoção coordenada

Revisão de release retomada em 03/12/2026: testes E2E afetados pela correção da tabela (gerenciamento de semanas e responsividade/acessibilidade) aprovados, 2/2; ensaios de migration e reinício compatível aprovados, 2/2. A correção limita a barra e o percentual à coluna de preenchimento. Configurações locais de homologação e seus scripts foram explicitamente excluídos pelo Git e Docker; somente testes sintéticos do código permanecem versionados, sem cópia do banco ou dados da sessão de homologação.

O `vercel.json` versionado direciona todo `/api` para a API de produção e publica o build de `frontend`. Não há nesse arquivo uma barreira que aguarde a migration/backend. A configuração real da integração Git no painel Vercel não foi acessada ou alterada nesta revisão. Um commit somente local não dispara essa integração; um futuro push/merge na branch de produção pode publicar automaticamente o frontend.

Antes de autorizar qualquer push, confirmar no painel a branch de produção e impedir a promoção automática. A Vercel permite preparar um deployment de produção sem atribuir os domínios e promovê-lo manualmente depois. A operação exata deve ser confirmada no projeto, inclusive para seu domínio `vercel.app`; não presumir que uma configuração local já a desabilitou. Referências oficiais: [Git](https://vercel.com/docs/git) e [promoção de deployments](https://vercel.com/docs/deployments/promoting-a-deployment).

Ordem recomendada: preparar artefatos sem liberar tráfego → manutenção e backup validado → aplicar 0005 uma única vez → iniciar backend v2 e validar readiness → promover frontend v2 correspondente → testar `/api` pelo domínio final, login, formulário individual e histórico → liberar acesso. Não deixar frontend v2 ativo contra API v1. Durante a troca, impedir também envios de páginas v1 ainda abertas até que os clientes recarreguem a versão nova. Previews que herdem o proxy de produção não devem ser usados para homologação com escritas.

Rollback da Vercel isoladamente para frontend v1 não é uma recuperação validada. Coordenar sempre frontend e backend compatíveis com 0005, sem reverter o banco. E-mails e automação permanecem desligados até autorização operacional separada. Nenhuma dessas ações de infraestrutura foi executada na preparação do commit.

## Manifesto dos arquivos da release

Lista explicita revisada para o commit local (53 arquivos). Os scripts locais ignorados, capturas, logs, dumps e database/migrations/.gitkeep ficam fora.

- `.dockerignore`
- `.gitignore`
- `RADAR-2.0.md`
- `backend/package.json`
- `backend/src/analytics/comparison.ts`
- `backend/src/analytics/filters.ts`
- `backend/src/analytics/routes.ts`
- `backend/src/analytics/service.ts`
- `backend/src/analytics/sql.ts`
- `backend/src/analytics/export.ts`
- `backend/src/config.ts`
- `backend/src/email/templates.ts`
- `backend/src/email/worker.ts`
- `backend/src/presentation/service.ts`
- `backend/src/radar/individual-routes.ts`
- `backend/src/radar/routes.ts`
- `backend/src/radar/service.ts`
- `backend/src/radar/time.ts`
- `backend/src/radar/validation.ts`
- `backend/src/radar/drafts.ts`
- `backend/test/analytics.test.ts`
- `backend/test/automation.test.ts`
- `backend/test/integration.test.ts`
- `backend/test/radar.test.ts`
- `backend/test/security.test.ts`
- `backend/test/v2.test.ts`
- `database/migrations/0005_radar_v2.sql`
- `e2e/radar.spec.ts`
- `eslint.config.js`
- `frontend/src/App.tsx`
- `frontend/src/analytics/Charts.tsx`
- `frontend/src/analytics/Dashboard.tsx`
- `frontend/src/analytics/History.tsx`
- `frontend/src/analytics/components.tsx`
- `frontend/src/analytics/model.ts`
- `frontend/src/analytics/Finance.tsx`
- `frontend/src/design/Surface.tsx`
- `frontend/src/design/tokens.css`
- `frontend/src/pages/Formulario.tsx`
- `frontend/src/pages/FormularioAutorizado.tsx`
- `frontend/src/pages/Semanas.tsx`
- `frontend/src/presentation/SlideRenderer.tsx`
- `frontend/src/presentation/model.ts`
- `frontend/src/presentation/slideBuilder.ts`
- `frontend/src/radar/AccountEditor.tsx`
- `frontend/src/radar/model.ts`
- `frontend/src/radar/Wizard.tsx`
- `frontend/src/ui.tsx`
- `frontend/vite.config.ts`
- `package-lock.json`
- `package.json`
- `scripts/e2e-server.ts`
- `scripts/performance.ts`
