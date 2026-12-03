# Radar Comercial 2.0.1 — correções pós-homologação

## Escopo e causas

| Item | Causa | Correção |
| --- | --- | --- |
| BUG-001 | O worker aplicava `disparo_em` às mensagens manuais; reprogramações também moviam tarefas manuais. | Horário automático restrito à origem automática. Solicitações manuais continuam exigindo coleta aberta, prazo, participante elegível, autorização e controles SMTP existentes. Uma solicitação manual autorizada substitui a automática pendente, mantendo seu registro cancelado e motivo. |
| BUG-002 | Adiamento devolvia a tarefa sem alterar a próxima tentativa. | Reagendamento para o horário elegível ou pelo menos 60 segundos; conjunto de IDs já visitados por ciclo; tentativas incrementadas somente ao iniciar SMTP. Eventos distinguem enviados, adiados, cancelados e falhos. |
| BUG-003 | Chaves distintas de envio automático e manual não representavam a obrigação inicial já cumprida. | Agendador consulta envios existentes; worker revalida a obrigação; solicitações iniciais do mesmo participante são serializadas entre workers. Uma pendência manual tem precedência sobre a automática. Envio indeterminado exige reconciliação, sem substituição automática. Reenvio manual posterior e autorizado continua disponível. |
| BUG-004 | A autorização individual consultava a resposta anterior e o frontend a aplicava automaticamente. O estado do formulário geral também precisava acompanhar a identidade e a semana. | Autorização retorna grupos vazios, mantendo compatibilidade com o frontend 2.0. Somente o endpoint de rascunhos recupera conteúdo da semana/participante atual. Frontend reinicia estado por escopo; requisições incluem identidade esperada, validada contra a sessão/cookie. Histórico e reaproveitamento explicitamente solicitado pelo executivo autenticado permanecem disponíveis. |
| UX-001 | Revisão em texto corrido, sem resumo e hierarquia. | Revisão com cinco indicadores, cartões das cinco categorias, anunciantes, finanças separadas, edição por categoria, proteção contra múltiplos cliques, temas e layout responsivo. |

Não há armazenamento de respostas em LocalStorage/SessionStorage no código do frontend. O autosave continua no PostgreSQL, com revisão otimista. Os campos opcionais de escopo da API permitem transição do frontend anterior; o frontend 2.0.1 sempre os envia. Não substituem a autenticação nem permitem selecionar outro participante.

## Dados e segurança

- Nenhuma migration nova ou alteração de `0001`–`0005`. O schema vigente com `0005_radar_v2.sql` é preservado.
- Nenhuma conversão ou exclusão de respostas, rascunhos, fila, auditoria, participantes ou configurações existentes.
- Idempotência, destinatários, CC, finalidade, criptografia dos tokens, cookies, CSRF, autorização, rate limits e recuperação de leases continuam ativos.
- Testes usam apenas banco isolado, schemas descartáveis próprios e transporte simulado. O schema persistente de homologação é separado e não é resetado pelos testes.
- Arquivos de ambiente e credenciais reais não foram lidos. O scanner legado que lê `.env` não é adequado a esta tarefa; a revisão usa análise dos arquivos candidatos, testes de segurança isolados e inspeção do diff, sem comparar com segredos reais.
- Artefatos, logs, capturas, relatórios e helpers locais permanecem ignorados pelo Git. `database/migrations/.gitkeep`, já não rastreado antes desta atualização, não faz parte da entrega.
- Inter é servida localmente apenas na revisão, sem requisição de fonte a terceiros pelo navegador. Origem: [projeto oficial Inter](https://rsms.me/inter/); licença SIL OFL 1.1 incluída junto ao arquivo WOFF2. Grafite substitui o cinza em pequenos rótulos sobre fundo cinza para atender contraste AA.

## Arquivos da atualização

- `backend/src/automation/routes.ts`, `runtime.ts`, `service.ts`.
- `backend/src/email/worker.ts`.
- `backend/src/radar/individual-routes.ts`, `routes.ts`.
- `backend/test/automation.test.ts`, `v2.test.ts`.
- `frontend/src/pages/Formulario.tsx`, `FormularioAutorizado.tsx`.
- `frontend/src/radar/Wizard.tsx`, `model.ts`, `Review.tsx`, `review.css`.
- `frontend/src/radar/fonts/InterVariable.woff2` e `frontend/public/fonts/Inter-LICENSE.txt`.
- `e2e/radar.spec.ts` e este relatório.

## Atualização de produção — somente após autorização

1. Registrar a imagem/digest do backend 2.0 atualmente aprovado e o deployment do frontend correspondente. Preparar artefatos 2.0.1 sem promover tráfego. Confirmar no painel Vercel que um futuro push não promoverá o frontend antes do backend. Previews com proxy de produção não são ambientes de teste.
2. Agendar janela curta de manutenção do formulário e pausar processamento de e-mails pelos controles operacionais existentes. Aguardar tarefas em andamento; resultados indeterminados precisam de reconciliação com o provedor, sem reenvio automático. Não manter workers antigos e novos simultaneamente.
3. Realizar e verificar o backup pelo procedimento operacional já aprovado. Preservar o PostgreSQL 16 exclusivo, volumes, arquivos locais, configurações SMTP e histórico. Registrar a configuração operacional anterior para retomada autorizada.
4. Construir a imagem 2.0.1 usando o checkout aprovado. Usar os mesmos arquivos Compose, overrides e projeto já utilizados na VPS; não substituir configurações locais pela configuração padrão do repositório. O Compose versionado mantém os envios desabilitados e pode não representar os overrides operacionais atuais.
5. Parar e substituir **somente backend**, com `--no-deps`, sem executar migrations. A migration 0005 deve estar previamente aplicada pela implantação 2.0; readiness valida sua compatibilidade. Se não estiver, interromper: não tratar a implantação inicial 2.0 como patch 2.0.1.
6. Validar `http://127.0.0.1:8070/api/health/ready` na VPS e `/api/health/ready` pelo proxy do frontend. Promover então o frontend 2.0.1. A nova submissão individual contém campos de escopo que a API 2.0 antiga rejeita: **backend primeiro** é obrigatório.
7. Solicitar recarga das páginas abertas antes da liberação. Validar login, rascunho atual, semana vazia, revisão, histórico e confirmação registrada na fila. Não realizar disparos reais como teste sem autorização específica.
8. Retomar acesso e controles operacionais somente após aprovação. Esta atualização não autoriza ativação de automação, alteração de SMTP ou envio real.

Exemplo de comandos a adaptar à invocação Compose já aprovada (não executados):

```bash
cd /opt/radar-comercial
# DC deve conter os mesmos arquivos/overrides/projeto atualmente usados na VPS.
DC=(docker compose --env-file .env.vps -f docker-compose.vps.yml)
APP_VERSION=2.0.1 "${DC[@]}" build backend
"${DC[@]}" stop backend
APP_VERSION=2.0.1 "${DC[@]}" up -d --no-deps --no-build backend
curl --fail --silent --show-error http://127.0.0.1:8070/api/health/ready
```

Não executar `down -v`, recriar PostgreSQL, restaurar banco indiscriminadamente, editar migrations aplicadas ou imprimir `docker compose config` com segredos expandidos.

## Rollback

Durante manutenção, manter envios pausados, parar o backend 2.0.1 e recuperar a imagem 2.0 previamente registrada com `up -d --no-deps --no-build backend`, usando a tag que identifica o digest aprovado. Recuperar o frontend 2.0 correspondente antes de reabrir acesso e exigir recarga dos navegadores. Não combinar frontend 2.0.1 com API 2.0.

O banco continua em 0005, sem down migration e sem restaurar volumes: respostas, rascunhos e auditoria produzidos após o patch são preservados. Estados cancelados/adiados da fila continuam registrados e não devem ser reativados em massa. A versão 1.0 não é destino compatível.

O rollback para 2.0 reintroduz os defeitos corrigidos, inclusive carga automática de histórico e risco de duplicidade. Manter o formulário e a automação em manutenção até avaliação; preferir correção progressiva. Restauração de backup é recuperação de desastre, exige aprovação e reconciliação de escritas posteriores.

## Limitações operacionais

- Não é possível distinguir retroativamente um rascunho legítimo da semana atual de um rascunho que a versão anterior tenha criado a partir de dados históricos e depois autosalvado. Esses rascunhos são preservados e devem ser conferidos pelo participante; não são apagados silenciosamente.
- SMTP não oferece garantia universal de entrega exatamente uma vez. Resultado desconhecido ou parcial continua exigindo reconciliação manual. O patch evita duplicidade conhecida da obrigação inicial, sem prometer eliminar ambiguidades do provedor.
- Auditoria visual usa Chromium e emulação de viewport, não aparelhos físicos. VPS, HTTPS e SMTP real não são acessados nesta entrega.
- Nenhum commit, push, deploy ou alteração no banco de produção faz parte desta execução.

## Validação concluída em 03/12/2026

| Verificação | Resultado | Evidência local ignorada pelo Git |
| --- | --- | --- |
| Suíte completa backend: unitários, integração, segurança e regressão | **137 aprovados**, zero falhas/ignorados | `.test-artifacts/v201-backend-tests.log` |
| Suíte E2E completa em Chromium | **13 aprovados** | `.test-artifacts/v201-e2e.log` |
| Reexecução após ajuste final da revisão e capturas | **2 aprovados**: rascunho privado/isolamento e formulário completo/revisão/envio | `.test-artifacts/v201-review-final.log` |
| `npm run typecheck`, `npm run lint`, `npm run build` | Aprovados | Saída da execução local; fonte e licença presentes no build |
| Revisão nos temas claro e escuro | Oito resoluções por tema, sem overflow horizontal; capturas inspecionadas em desktop, tablet e celular | `.test-artifacts/screenshots/review-only-*` |
| Axe WCAG 2 A/AA e 2.1 AA | Zero violações reportadas na revisão clara e escura; zero nas 11 telas da regressão | `.test-artifacts/accessibility-formulario-preenchido.json`, `accessibility-revisao-201-escuro.json`, `accessibility.json` |
| Revisão de candidatos ao versionamento | Sem padrões de segredos detectados; staging vazio; nenhuma migration modificada | `.test-artifacts/v201-security-review.json` |
| Reinício da homologação | Dados das nove tabelas de negócio/fila/auditoria comparados por hash e preservados | `.test-artifacts/v201-homolog-validation.json` |
| HTTP local | 200 em `/`, `/formulario`, `/api/health`, `/api/health/database`, `/api/health/ready` | `.test-artifacts/v201-homolog-validation.json` |

Os testes de regressão cobrem envio manual antecipado, automático no horário, fechamento/elegibilidade, adiamento sem tentativas, avanço do relógio, métricas, manual/automático simultâneos, SMTP em andamento, bloqueio de reprocessamento concorrente, reenvio intencional, reconciliação, cookies/tokens, rascunhos isolados, histórico preservado, edição das cinco categorias, confirmação simulada e falha de rede.

A primeira execução E2E detectou contraste 4,39:1 em rótulos pequenos sobre fundo cinza. A correção usa grafite nesses rótulos; a repetição passou sem violações. A inspeção visual também motivou posicionar as ações depois dos cartões, eliminando sobreposição do conteúdo.

Homologação persistente disponível em **http://localhost:5176/formulario**, coleta aberta e formulário v2. API somente em `127.0.0.1:3003`, acessada pelo navegador via proxy `/api` do Vite. SMTP e scheduler permanecem desabilitados; nenhuma mensagem real foi enviada. Não há alteração de firewall ou exposição de porta para a rede local nesta entrega.

Capturas principais:

- [Desktop claro](.test-artifacts/screenshots/review-only-formulario-preenchido-1366x768.png)
- [Tablet claro](.test-artifacts/screenshots/review-only-formulario-preenchido-768x1024.png)
- [Desktop escuro](.test-artifacts/screenshots/review-only-revisao-201-escuro-1366x768.png)
- [Celular escuro](.test-artifacts/screenshots/review-only-revisao-201-escuro-390x844.png)

Pendente apenas a homologação humana e eventual autorização posterior de publicação. A execução não alterou staging nem criou commit.

## Ajuste direcionado após homologação — anunciantes de projetos

O texto digitado no campo de anunciantes permanecia em estado local até Enter/Adicionar. Agora ele é incorporado à lista ao sair do campo, inclusive ao avançar ou voltar. A inclusão explícita permanece disponível; nomes equivalentes por espaços, caixa ou acentos não são duplicados. Projetos incompletos indicam o nome ou anunciante faltante. Categoria sem projetos continua opcional. Nenhum layout ou regra de outra categoria foi alterado.

Alterações: `frontend/src/radar/AccountEditor.tsx`, validação de projetos em `frontend/src/radar/model.ts` e dois cenários em `e2e/radar.spec.ts`. Tema claro padrão preservado.

Validação exclusiva desta correção: **2 E2E aprovados** (`--grep 'projetos:'`), typecheck do frontend e lint dos arquivos alterados aprovados. Os cenários cobrem o clique direto em Próximo sem Enter/Adicionar, campos incompletos, categoria vazia, anunciantes múltiplos, deduplicação, projetos múltiplos, navegação sem perda, revisão, persistência dos vínculos no PostgreSQL isolado e conteúdo HTML/texto da confirmação via transporte simulado. A suíte completa não foi repetida. Evidência: `.test-artifacts/projects-fix-e2e.log`.

Novo acesso individual local preparado para participante fictício sem resposta e sem dados preenchidos; dados anteriores de homologação preservados. SMTP real e automação continuam desabilitados. Nenhum commit, push ou deploy.
