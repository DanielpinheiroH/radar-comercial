# Radar Comercial | Metrópoles

**Implantação vigente:** frontend Vercel + API na VPS, conforme a seção [Preparação GitHub e produção Vercel + VPS](#preparação-github-e-produção-vercel--vps--escopo-vigente). Usar `docker-compose.vps.yml` nesse destino. Os procedimentos all-in-one e resultados das etapas anteriores abaixo são históricos/alternativos; não executá-los na VPS compartilhada. Commit, push e implantação aguardam autorização.

Aplicação de acompanhamento comercial semanal. A etapa 01 fornece infraestrutura e healthchecks. A etapa 02 acrescenta autenticação, permissões, gestão de executivos e usuários, configurações e dashboard administrativo provisório com dados reais do banco.

A etapa 03 acrescenta semanas comerciais, formulário público, participantes, respostas, reaproveitamento autenticado e auditoria. A etapa 04 acrescenta dashboard comercial, gráficos, comparativos e histórico com escopo por perfil. A etapa 05 acrescenta apresentação para reuniões; a etapa 06, automação e fila de e-mails com operação real desativada. A etapa 07 prepara a versão candidata 1.0.0 com testes de navegador, segurança, infraestrutura e recuperação. Exportações continuam fora do escopo.

## Tecnologias

React, Vite, TypeScript strict, Tailwind CSS, React Router, Lucide e Recharts 3; Node.js, Fastify, PostgreSQL 16, pg, Zod, Dotenv, bcryptjs (bcrypt, custo 12), cookies e rate limiting. npm workspaces, Docker e Compose. SQL parametrizado, migrations SQL versionadas, sem ORM.

## Pré-requisitos e inicialização

Node.js LTS 22 (22.12+) ou 24, npm 10+, Docker Desktop com engine Linux ativo no Windows, ou Docker Engine com Compose no Linux.

Execute na raiz. No Windows, se npm.ps1 for bloqueado, use `npm.cmd` em todos os comandos, sem alterar a política do PowerShell.

1. Instale: `npm ci`.
2. Copie o exemplo: PowerShell `Copy-Item .env.example .env`; Linux `cp .env.example .env`. Se já existir .env, preserve-o e acrescente somente as novas variáveis.
3. Configure a senha local do PostgreSQL em POSTGRES_PASSWORD e DATABASE_URL. Caracteres especiais na URL precisam de percent-encoding.
4. Execute `npm run db:up` e `npm run migrate`.
5. Prepare os seeds locais conforme abaixo e execute `npm run seed:all`.
6. Execute `npm run dev`.

Frontend: **http://localhost:5174/login**. API direta: **http://localhost:3001/api**. PostgreSQL: **localhost:55432**. No desenvolvimento, o navegador usa `/api` na própria origem do frontend, e o proxy Vite encaminha ao Fastify, sem remover nem duplicar o prefixo. A navegação HTML por 127.0.0.1:5174 redireciona para localhost:5174, mantendo uma origem única para cookies e CSRF.

Mantenha `npm run dev` em execução enquanto utiliza o sistema: o comando inicia Vite e Fastify juntos. Se o processo for encerrado, a API deixa de responder. O PostgreSQL em Docker é um processo separado. Para diagnosticar, abra http://localhost:5174/api/health e http://localhost:5174/api/health/database. Ambos devem retornar status ok.

O proxy lê HOST e PORT do ambiente da raiz e preserva o Origin enviado pelo navegador. CORS e CSRF continuam validados, inclusive em OPTIONS. O Vite permite explicitamente a origem http://localhost:5174 com credenciais. Não existe CORS curinga. Falhas de conexão e de proxy apresentam mensagens em português, sem detalhes técnicos.

As portas alternativas evitam os conflitos identificados no ambiente local. Se mudar a porta do frontend, atualize CORS_ORIGINS. Se mudar a porta do PostgreSQL, atualize POSTGRES_PORT e DATABASE_URL.

## Variáveis de ambiente

| Variável | Finalidade |
| --- | --- |
| NODE_ENV | development, test ou production; produção ativa cookie Secure |
| HOST / PORT | Interface e porta da API, padrão 127.0.0.1:3001 |
| LOG_LEVEL | Nível de log JSON do Fastify |
| CORS_ORIGINS | Origens exatas separadas por vírgula, sem barra final; exemplo http://localhost:5174 |
| POSTGRES_USER / POSTGRES_PASSWORD | Credenciais locais do container |
| POSTGRES_DB | radar_comercial |
| POSTGRES_PORT | 55432 no ambiente local |
| DATABASE_URL | Conexão privada do backend |
| VITE_API_URL | /api para mesma origem; em produção pode ser uma URL absoluta terminada em /api |
| TZ | America/Sao_Paulo, fuso do processo |
| SESSION_HOURS | Validade absoluta da sessão, de 1 a 168 horas; padrão 12 |
| ADMIN_NAME / ADMIN_EMAIL / ADMIN_PASSWORD | Dados locais para criação inicial do administrador |
| EMAIL_BASE_CC | E-mail inicial das configurações, lido pelo seed |
| TEST_DATABASE_URL | Banco isolado cujo nome termina em _test |

Backend e Vite leem o .env da raiz. Somente variáveis VITE_ são expostas ao navegador: nunca use esse prefixo para segredos. Reinicie o backend após mudar variáveis; refaça o build do frontend ao mudar a URL pública.

Em desenvolvimento o cliente sempre usa `/api` pelo Vite, evitando dependência do hostname da API no navegador. No build de produção, VITE_API_URL é respeitada; quando relativa, o servidor de publicação deve encaminhar `/api` ao backend. O proxy de desenvolvimento não substitui a configuração do servidor de produção. Para API em outra origem, mantenha a origem do frontend na lista CORS, HTTPS e a arquitetura same-site dos cookies. A configuração segue as opções oficiais de [proxy do Vite](https://vite.dev/config/server-options#server-proxy).

## Seeds locais

### Executivos

Copie `database/seeds/executivos.example.json` para `database/seeds/executivos.local.json`. O exemplo contém apenas dados fictícios. Preencha o arquivo local com uma lista de objetos nome e email aprovados para o ambiente e execute:

```sh
npm run seed:executivos
```

O script valida toda a lista antes da transação, normaliza e-mails, rejeita duplicidades no arquivo e insere somente registros inexistentes. Reexecuções não mudam nomes, e-mails, status ou vínculos existentes, nem reativam participantes. O log informa apenas quantidades inseridas e ignoradas. Nenhuma conta de usuário é criada automaticamente.

### Administrador inicial

Defina localmente, com os dados do responsável:

```dotenv
ADMIN_NAME=Administrador Exemplo
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=
```

Preencha ADMIN_PASSWORD diretamente no .env local usando um editor, com uma senha escolhida pelo responsável. Use pelo menos 12 caracteres e no máximo 72 bytes UTF-8 (limite do bcrypt). Não envie a senha em chat, logs ou argumentos de terminal. Se contiver # ou espaços, use a sintaxe de aspas do Dotenv. Execute:

```sh
npm run seed:admin
```

Sem senha, o script informa a pendência e termina com código 1. Não gera senha padrão. Se o e-mail já existir, preserva integralmente o usuário, inclusive senha e perfil. Depois da criação, remova ADMIN_PASSWORD do .env se não precisar mais executar esse seed. Alterações futuras de senha são realizadas na aplicação.

### Configurações

Configure `EMAIL_BASE_CC=comunicacoes@example.com` no .env e execute `npm run seed:config`. O registro único inicia com sexta-feira, 09:00, 18:00, 23:59 e America/Sao_Paulo. Convenção: **0=domingo, 1=segunda, 2=terça, 3=quarta, 4=quinta, 5=sexta, 6=sábado**.

O seed não sobrescreve configurações existentes. `npm run seed:all` executa executivos, configurações e administrador nessa ordem. Na ausência de senha administrativa, os dois primeiros seeds são concluídos e o comando informa o administrador pendente com código 1. Pode ser repetido sem duplicações.

## Perfis, páginas e regras

| Perfil | Acesso nesta etapa |
| --- | --- |
| ADMIN | Dashboard com contagens reais, executivos, usuários, configurações e meu perfil |
| GESTOR | Boas-vindas no dashboard e meu perfil |
| EXECUTIVO | Boas-vindas e meu perfil; vínculo obrigatório com executivo ativo para acesso |

Páginas: /login, /dashboard, /executivos, /usuarios, /configuracoes, /meu-perfil. A página pública / preserva a verificação de API/banco da etapa anterior e oferece acesso ao login. A identidade institucional é tipográfica provisória.

Executivos e usuários são cadastros independentes. Um executivo pode ter no máximo um usuário; ADMIN/GESTOR podem ter vínculo opcional. Não há cadastro público, exclusão física, recuperação por e-mail ou criação automática de usuários.

Inativar um executivo bloqueia o acesso vinculado e revoga suas sessões, preservando o status próprio do usuário. Reativar o executivo não reativa um usuário inativado separadamente. Mudanças de perfil, vínculo e status do usuário revogam sessões. Senhas novas e redefinidas revogam todas as sessões, inclusive a atual.

Alterações administrativas são serializadas por advisory lock em transação. As permissões são verificadas novamente após adquirir o lock. A inativação ou remoção do perfil do último administrador com acesso efetivo é recusada, inclusive em requisições concorrentes. O lock é compartilhado com login, troca de senha e seeds; alterações SQL externas não passam por essa proteção de aplicação.

## API

Todas as rotas têm prefixo /api. JSON de entrada utiliza os nomes dos campos do banco. PATCH aceita campos parciais e rejeita campos desconhecidos.

| Métodos e caminho | Permissão / finalidade |
| --- | --- |
| GET /health; GET /health/database | Públicos; disponibilidade da API e banco |
| POST /auth/login | Público; email, senha; cria sessão |
| POST /auth/logout | Revoga o cookie atual; idempotente |
| GET /auth/me | Usuário autenticado |
| POST /auth/change-password | Autenticado; senha_atual, nova_senha |
| GET /public/executivos | Público; somente id e nome, ativos em ordem alfabética |
| GET /dashboard | ADMIN; totais de executivos, ativos, inativos e usuários |
| GET, POST /executivos | ADMIN; consulta e cadastro |
| GET, PATCH /executivos/:id | ADMIN; consulta individual e edição |
| PATCH /executivos/:id/status | ADMIN; ativo booleano |
| GET, POST /usuarios | ADMIN; consulta e cadastro com senha inicial |
| GET, PATCH /usuarios/:id | ADMIN; consulta individual e edição sem senha |
| PATCH /usuarios/:id/status | ADMIN; ativo booleano |
| POST /usuarios/:id/reset-password | ADMIN; nova_senha |
| GET, PATCH /configuracoes | ADMIN; registro único |

Listagens administrativas aceitam busca (nome ou e-mail) e ativo=true|false; usuários também aceitam perfil=ADMIN|GESTOR|EXECUTIVO. Não há paginação nesta etapa. Não são retornados hashes de senhas ou tokens de sessão.

## Segurança e sessões

Sessões usam identificador aleatório de 256 bits e persistem somente SHA-256 no PostgreSQL. Cookies são HttpOnly, SameSite=Lax, Path=/api, sem Domain e com Max-Age configurável; Secure é obrigatório em produção. Frontend e API devem ser publicados no mesmo site, com HTTPS em produção. Domínios de sites diferentes não são suportados por essa configuração de cookie.

Requisições que alteram dados, incluindo login e logout, exigem **Origin exato em CORS_ORIGINS e cabeçalho X-Radar-CSRF: 1**. Esse padrão força preflight para origens externas; a API também valida a origem em cada mutação. O cliente HTTP já envia esse cabeçalho e credentials: include. Não há origem curinga ou tokens no localStorage/sessionStorage. Clientes HTTP externos ao navegador devem fornecer os mesmos cabeçalhos.

Login: 10 tentativas por IP em 15 minutos. Troca de senha: 10 em 15 minutos. Lista pública: 60 consultas por IP por minuto. O limitador em memória atende à instância única desta etapa e reinicia com o processo. Proxy confiável e limitação distribuída precisam de revisão antes de múltiplas instâncias. O Fastify não confia arbitrariamente em X-Forwarded-For.

Execute `npm run sessions:cleanup` para remover somente sessões expiradas ou revogadas. Não há agendamento automático. Usuários e executivos nunca são apagados por esse comando.

Validação Zod, SQL parametrizado, constraints, transações, Helmet, respostas sem detalhes internos e logs sem credenciais permanecem ativos. Não versionar .env, arquivos *.local.json, backups, tokens ou senhas. Dados corporativos de seed ficam exclusivamente no arquivo local ignorado e no banco local.

## Migrations e banco

`npm run migrate` usa schema_migrations, checksum SHA-256, lock de sessão e transação por arquivo. Não altere migrations já aplicadas. Crie arquivos novos como 0002_descricao.sql, sem BEGIN/COMMIT internos nem comandos incompatíveis com transações.

`0001_acessos_configuracoes.sql` cria executivos, usuarios, sessoes, configuracoes, índices, constraints e triggers de updated_at. Não contém dados corporativos. UUIDs são gerados pelo PostgreSQL. O volume Docker preserva dados; não remova volumes para reiniciar o ambiente. Alterar POSTGRES_PASSWORD no .env não muda a senha de um volume já inicializado.

## Testes e comandos

| Comando | Finalidade |
| --- | --- |
| npm run dev | Frontend 5174 e backend 3001 com recarga |
| npm run dev -w frontend / npm run dev -w backend | Cada workspace separadamente |
| npm run build | Compilar ambos |
| npm run typecheck | Verificação TypeScript |
| npm run lint | ESLint |
| npm test | Três testes de health e cinco testes do cliente HTTP, erros, cookies e prefixo |
| npm run test:integration | Testes da etapa 02 com PostgreSQL real isolado |
| npm run migrate | Aplicar migrations pendentes |
| npm run seed:executivos | Seed local de participantes |
| npm run seed:admin | Seed do administrador |
| npm run seed:config | Seed de configurações |
| npm run seed:all | Seeds em sequência |
| npm run sessions:cleanup | Remover sessões expiradas/revogadas |
| npm run db:up / npm run db:down | Iniciar/parar banco preservando volume |
| npm run start -w backend | Backend compilado |
| npm run preview -w frontend | Prévia na porta 4173; incluir origem em CORS_ORIGINS |

Para integração, crie uma vez um banco separado. No Docker local, com usuário exemplificativo radar:

```sh
docker compose exec postgres createdb -U radar radar_comercial_test
```

Se já existir, não recrie. Ajuste o usuário para seu POSTGRES_USER. Configure TEST_DATABASE_URL com a conexão local e nome de banco terminado em _test, diferente de DATABASE_URL. Os testes recusam o banco principal, criam um schema aleatório por execução e aplicam migrations nesse schema. Usam dados fictícios e não modificam os registros reais. Schemas são preservados para inspeção, sem remoção automática.

A suíte cobre autenticação, cookies, hash de sessão, CSRF, RBAC, expiração, logout, troca/redefinição de senha, rate limiting, executivos, usuários, vínculos, seeds, configurações e proteção concorrente do último administrador. Verifique registros reais separadamente por contagens e comparação com o arquivo local, sem imprimi-los em logs.

## Estrutura

```text
frontend/
  src/
    pages/              Login, Dashboard, Executivos, Usuarios, Configuracoes, MeuPerfil
    App.tsx             Rotas
    Home.tsx            Página de status preservada
    auth.tsx            Sessão e proteção de rotas
    layout.tsx          Sidebar, header e rodapé
    ui.tsx              Formulários, tabelas, modais e feedback
    api.ts, http.ts, types.ts
    main.tsx, styles.css, app.css
  index.html, vite.config.ts, tsconfig.json, package.json
backend/
  src/
    app.ts, server.ts, config.ts, database.ts
    routes.ts, security.ts, validation.ts
    migrate.ts, seeds.ts, seed.ts, cleanup-sessions.ts
  test/                 health.test.ts, http-client.test.ts e integration.test.ts
  tsconfig.json, package.json
database/
  migrations/0001_acessos_configuracoes.sql
  seeds/executivos.example.json
  seeds/executivos.local.json   (ignorado pelo Git)
docker-compose.yml
.env.example, .gitignore, eslint.config.js
package.json, package-lock.json, README.md
```

## Próximas etapas

Somente após autorização: dashboards comerciais, apresentação, consultas definitivas de histórico e automações de e-mail. A estratégia de autorização para reaproveitamento no acesso público permanece pendente, conforme a seção abaixo.

## Etapa 03: semanas e formulário comercial

A migration `0002_radar_semanal.sql` cria `semanas_comerciais`, `participantes_semana`, `respostas_semanais`, `contas_radar` e `auditoria_radar`. Execute `npm run migrate` antes de usar as novas rotas. Nenhuma semana ou resposta demonstrativa é criada no banco principal.

### Calendário e disponibilidade

A identificação usa ano e semana ISO 8601, inclusive na transição de anos; o período de referência sempre vai de segunda a sexta-feira. A dependência `@js-temporal/polyfill` converte horários locais no fuso persistido, sem depender do fuso do navegador. Horários inexistentes ou ambíguos em mudanças de horário de verão são rejeitados para revisão, conforme as regras de [Temporal](https://tc39.es/proposal-temporal/docs/plaindatetime.html).

Ao criar a semana, o backend copia o fuso, o dia de envio e os horários das configurações. O dia utiliza a convenção 0=domingo até 6=sábado. Alterações posteriores nas configurações não mudam semanas existentes. Horários alternativos permitem antecipar feriados sem alterar ano, número ou período comercial.

Abertura é inclusiva e encerramento exclusivo: `abertura_em <= horário do servidor < encerramento_em`. Cada operação do Radar reconcilia os status persistidos sob o mesmo lock transacional usado nas mudanças administrativas. PROGRAMADA passa a ABERTA ao atingir a abertura e a ENCERRADA no prazo. Se o primeiro acesso ocorrer após todo o intervalo, passa diretamente a ENCERRADA. Não depende de cron, sessão de navegador aberta ou ação manual do administrador. Quando não há acessos, o banco pode conservar o último status materializado; a disponibilidade efetiva sempre é recalculada antes da resposta da API.

Intervalos PROGRAMADA/ABERTA não podem se sobrepor. O lock serializa aberturas concorrentes e um índice único parcial impede duas linhas ABERTA. Encerramento manual fecha imediatamente. Reabertura exige novo prazo futuro e preserva os participantes. CANCELADA é terminal para novos envios; não há exclusão física. O histórico de horários e ações manuais fica na auditoria.

No formulário, a seleção de coleta prioriza a aberta, depois a próxima programada e, na ausência destas, a encerrada/cancelada mais recente. O envio sempre identifica explicitamente a semana e é revalidado, impedindo que uma página antiga envie dados para outra coleta.

### Participantes e indicadores

Na primeira abertura são copiados ID, nome e e-mail dos executivos ativos. Esse snapshot é transacional, idempotente e nunca é recriado na reabertura. Mudanças de executivos e seeds também reconciliam as aberturas antes de alterar cadastros; assim, mudanças posteriores ao horário programado não alteram retroativamente o snapshot. Alterações SQL externas à aplicação não seguem essa regra e devem ser evitadas.

Um participante que depois seja inativado no cadastro continua esperado nesta coleta até uma dispensa administrativa. O administrador pode incluir executivos ativos ou dispensar/reincluir participantes enquanto a coleta está aberta, sempre com confirmação e auditoria. Respostas enviadas nunca são removidas pela dispensa.

O denominador da taxa inclui participantes não dispensados e todos os participantes com resposta, mesmo dispensados posteriormente. Pendentes são não dispensados sem resposta. Resposta vazia conta como respondida. Sem participantes esperados, a taxa é 0%. Cadastros posteriores não alteram indicadores históricos.

### Formulário e dados financeiros

Endereço permanente: **http://localhost:5174/formulario**. Não exige login nem verificação de identidade. A seleção mostra somente nomes; a consulta de status retorna apenas `apto` e `respondeu`, sem conteúdo comercial. Após enviar, somente o administrador pode editar.

As quatro categorias são OPORTUNIDADES, CONTAS_TRAVADAS, POTENCIAL_INVESTIMENTO e NOVAS_CONTAS_RADAR. Cada conta tem nome obrigatório (até 200 caracteres) e observação opcional com múltiplas linhas (até 5.000 caracteres). Há adição, edição, remoção e aviso não bloqueante de nomes repetidos na mesma categoria. Não existe cadastro de anunciantes nem limite comercial de quantidade; o limite técnico do corpo JSON é 1 MiB.

Somente potencial de investimento aceita mensal atual, mensal potencial e campanha pontual, todos opcionais. A interface usa formato brasileiro, e a API recebe strings decimais com ponto, como `"1234.56"`, ou null. O banco usa NUMERIC(16,2); cálculos de centavos usam BigInt. Não são usados floats para valores monetários. Incremento mensal é potencial menos atual, somente quando ambos estão informados. Campanhas nunca são somadas aos valores mensais. Potencial inferior ao atual exige revisão; é possível deixar as estimativas vazias e registrar somente a observação.

O envio mostra confirmação com executivo, semana, quantidades por categoria e total. Um envio vazio exige confirmação explícita. Resposta e contas são gravadas em uma única transação. Unicidade por executivo/semana e chave estrangeira composta garantem consistência também sob concorrência. Falhas de comunicação preservam o rascunho em memória; em timeout, a interface consulta o status antes de liberar nova tentativa. Se essa consulta também falhar, o envio permanece bloqueado até verificar. Rascunhos não sobrevivem ao fechamento/recarregamento da página.

A confirmação de envio normal mostra nome, período, data/hora e quantidades, sem afirmar que houve envio de e-mail. Se a confirmação da requisição se perder e o status indicar resposta registrada, exibe a mensagem de já enviado sem recuperar publicamente seu conteúdo.

### Administração e reaproveitamento

Páginas ADMIN: `/semanas`, `/semanas/:id`, `/semanas/:id/respostas/:respostaId` e `/semanas/:id/preencher/:executivoId`. A sidebar possui Semanas comerciais; a área oferece abrir/copiar o link do formulário. Detalhes da semana mostram indicadores, busca, filtro de preenchimento, participantes, ações e auditoria.

O preenchimento administrativo de um participante pendente exige coleta aberta e registra o autor. A edição de resposta pode ocorrer após o encerramento, mantém enviado_em, atualiza responsável e data de alteração, e registra antes/depois. A comparação de atualizado_em detecta alterações concorrentes. Contas anteriores são preservadas como versões inativas, inclusive quando referenciadas por outra semana. Não são apagadas fisicamente. Em coleta cancelada, a edição exige autorização explícita e motivo, com ação específica na auditoria.

O reaproveitamento busca a última resposta enviada em uma semana de referência anterior, mesmo com lacunas. Copia categoria, nome, observação, valores e ordem, criando novos registros no envio. Não modifica a origem. O administrador pode reaproveitar no editor; um EXECUTIVO autenticado pode reaproveitar apenas seus próprios dados no formulário, e o envio autenticado confere novamente seu vínculo. GESTOR não tem acesso ao reaproveitamento nesta etapa. Respostas de semanas canceladas permanecem no histórico e podem ser fonte em contexto autorizado.

**Pendência de segurança:** o formulário anônimo não disponibiliza reaproveitamento nem consultas de histórico. Selecionar um nome não autentica a identidade e não impede completamente envio em nome de terceiros. Não há configuração que habilite exposição irrestrita. As opções a avaliar com o responsável são restrição à rede corporativa (reduz acesso externo, mas não identifica individualmente) ou link individual com autorização temporária e escopo limitado (exige gestão de expiração, revogação e encaminhamento). Nenhuma delas foi implementada unilateralmente; o acesso público continua funcional para novos preenchimentos.

### Novos endpoints

Todos os caminhos abaixo possuem prefixo `/api`.

| Método e caminho | Acesso |
| --- | --- |
| GET /public/radar/semana-atual | Público; metadados mínimos da coleta |
| GET /public/radar/participantes | Público; somente ID e nome |
| GET /public/radar/status/:executivoId?semana_id=UUID | Público; apenas apto/respondeu |
| POST /public/radar/respostas | Público; envio sem conteúdo histórico |
| GET, POST /semanas | ADMIN; listar/criar |
| GET, PATCH /semanas/:id | ADMIN; detalhe e horários |
| POST /semanas/:id/abrir | ADMIN |
| POST /semanas/:id/encerrar | ADMIN |
| POST /semanas/:id/reabrir | ADMIN |
| POST /semanas/:id/cancelar | ADMIN |
| GET, POST /semanas/:id/participantes | ADMIN; listar/incluir |
| PATCH /semanas/:id/participantes/:participanteId | ADMIN; dispensar/reincluir |
| GET, POST /semanas/:id/respostas | ADMIN; listar/preencher |
| GET, PATCH /semanas/:id/respostas/:respostaId | ADMIN; consultar/corrigir |
| GET /semanas/:id/auditoria | ADMIN |
| GET /radar/reaproveitamento?semana_id=UUID&executivo_id=UUID | ADMIN ou EXECUTIVO vinculado |
| POST /radar/respostas | EXECUTIVO vinculado; envio autenticado |

Criação recebe data_referencia (YYYY-MM-DD) e, opcionalmente, abertura_local/encerramento_local (YYYY-MM-DDTHH:mm no fuso das configurações). Edição dos horários e ações sensíveis exigem confirmar=true. Reabertura recebe encerramento_local futuro. Participante recebe executivo_id para incluir ou dispensado para alterar. Envio recebe semana_id, executivo_id e contas agrupadas pelas quatro chaves de categoria; envio vazio requer confirmar_sem_contas=true. Edição recebe contas, atualizado_em e confirmar=true; em coleta cancelada exige também autorizar_cancelada=true e motivo.

Consultas públicas têm limite de 120 por IP/minuto, envios públicos/autenticados 20 por IP/minuto. Origin e cabeçalho CSRF continuam exigidos nas mutações, inclusive no formulário público pela mesma origem do Vite. Respostas administrativas, versões de contas e auditoria nunca são disponibilizadas em endpoints públicos.

### Testar sem alterar o banco principal

`npm run test:integration` executa a etapa 02 e a suíte `backend/test/radar.test.ts`. Cada execução cria schemas aleatórios em TEST_DATABASE_URL, aplica migrations e usa somente dados fictícios. Cria semanas, abre/encerra, envia contas/vazios, testa concorrência, cópia, edição, permissões e auditoria. Os schemas ficam disponíveis para inspeção. Nenhuma resposta fictícia é inserida em DATABASE_URL.

Para testar manualmente a interface com dados fictícios, use um ambiente separado e mantenha a configuração principal intacta:

1. Crie uma cópia de trabalho para teste, sem copiar .env ou o seed corporativo.
2. Nessa cópia, configure DATABASE_URL apontando para um banco novo exclusivo de teste, distinto do principal e dos schemas de testes automatizados. Use portas locais livres e atualize as origens restritas do Vite/backend se forem diferentes de 5174.
3. Execute npm ci e npm run migrate. Use somente executivos.example.json como base do seed local, nome/e-mail administrativos exemplificativos e senha de teste definida por você. Execute os seeds.
4. Inicie npm run dev, autentique o administrador de teste e acesse /semanas.
5. Em Criar semana, escolha uma data de referência. Para teste imediato, informe abertura anterior ao horário atual e encerramento futuro, no fuso exibido; ou crie programada e use Abrir coleta.
6. Abra /formulario, selecione um participante fictício, adicione contas, confira os valores e confirme o envio. Teste também um participante sem contas.
7. Volte ao detalhe da semana, confira indicadores, visualize/edite a resposta e examine a auditoria. Repita o envio público para verificar o bloqueio de duplicidade.

Na instância principal, use /semanas apenas para coletas operacionais autorizadas. Para conferir a base sem registrar dados comerciais, abra /formulario sem criar coleta: será exibido o estado de nenhuma coleta disponível.

Novos arquivos: `backend/src/radar/{time,validation,service,routes}.ts`, `backend/test/radar.test.ts`, `frontend/src/radar/{model,AccountEditor}.tsx/ts`, `frontend/src/radar/radar.css`, `frontend/src/pages/Formulario.tsx` e `frontend/src/pages/Semanas.tsx`. A comunicação pelo proxy /api, as mensagens de erro em português e o login das etapas anteriores foram preservados.

## Etapa 04 — Dashboard comercial e histórico

### Telas e permissões

`/dashboard` apresenta a semana, quatro indicadores comerciais, estimativas financeiras, resumo determinístico, evolução comercial, distribuição por categoria, evolução mensal, campanhas pontuais, comparativo, top 5 por valor, acompanhamento por executivo e preenchimento. `/historico` oferece busca, filtros e paginação; `/historico/contas/:id` mostra a linha do tempo de uma conta; `/historico/semanas/:id` reutiliza o dashboard e acrescenta a listagem dos registros da semana.

ADMIN e GESTOR consultam o consolidado. Somente ADMIN recebe atalhos para os editores já existentes. GESTOR continua sem permissão para mutações administrativas. EXECUTIVO vê apenas o próprio vínculo, inclusive nos totais, opções de executivos, preenchimento, comparativos, histórico e valores financeiros. A API força esse escopo e rejeita outro executivo na URL; um ID de conta de terceiro retorna 404. Todos os endpoints analíticos exigem sessão. Nada foi acrescentado aos endpoints públicos de conteúdo comercial ou reaproveitamento.

### Definições e fórmulas

Os quatro indicadores contam **registros ativos de contas** nas categorias OPORTUNIDADES, CONTAS_TRAVADAS, POTENCIAL_INVESTIMENTO e NOVAS_CONTAS_RADAR, vinculados a respostas válidas. Versões removidas por edição administrativa não entram. O total não representa anunciantes únicos. O indicador complementar de nomes distintos usa caixa uniforme, espaços consolidados e remoção de acentos combinantes Unicode; é uma estimativa por denominação, sem cadastro mestre ou identificação jurídica.

Somente POTENCIAL_INVESTIMENTO participa das finanças:

- Mensal atual: `SUM(valor_atual_mensal)` entre os valores informados.
- Mensal potencial: `SUM(valor_potencial_mensal)` entre os valores informados.
- Incremento: `SUM(valor_potencial_mensal - valor_atual_mensal)` **somente para pares completos**. Não subtrai totais de conjuntos diferentes.
- Campanhas pontuais: `SUM(valor_campanha)`, separado dos valores mensais.

Cada indicador informa quantidade e cobertura sobre os registros da categoria; o incremento exige o par completo. Zero informado é diferente de NULL. Sem valores, a soma permanece NULL e a tela mostra “Sem valores informados”. Os somatórios são NUMERIC no PostgreSQL e chegam como strings; a formatação usa centavos BigInt. Somente coordenadas dos gráficos usam Number, com aproximação geométrica; tooltips mantêm a string decimal exata. Não há soma acumulada entre semanas, previsão, receita contratada ou deduplicação financeira automática. Um mesmo nome em executivos diferentes continua compondo registros separados, com aviso de sobreposição.

Preenchimento usa o snapshot histórico: previstos = não dispensados **ou** participantes com resposta; respondidos inclui respostas vazias; pendentes = não dispensados sem resposta. Dispensados são apresentados separadamente, inclusive os que já responderam. A taxa é respondidos / previstos × 100. Na camada analítica, denominador zero é NULL/“Não aplicável” (a tela administrativa legada da etapa 03 preserva sua convenção anterior). Categoria comercial nunca altera esse cálculo.

### Comparações e evolução

A base é a semana ISO **imediatamente anterior**, não a última coleta disponível. Diferença absoluta = atual − anterior; percentual = diferença / anterior × 100. Base anterior zero mantém a diferença e informa ausência de base percentual. Sem coleta ou resposta na base, o comparativo numérico fica indisponível. Coleta aberta é parcial; variações são neutras, sem inferência automática de desempenho.

Para comparar contas, somente executivos com respostas nas duas semanas geram recorrências, novas observações ou ausências. A prioridade é resolvida globalmente em três fases: vínculo explícito de origem válido na base, nome normalizado na mesma categoria, e nome normalizado entre categorias. Correspondências múltiplas ou disputadas são marcadas como ambíguas. Nenhuma aproximação textual é aplicada. Sem resposta anterior, os registros são primeiras observações disponíveis; sem resposta atual, os registros anteriores não são classificados como ausentes. “Não apareceu nesta resposta” não significa perda, venda ou encerramento. Mudanças de nome, categoria, observação e valores são identificadas. O filtro de categoria é aplicado depois da associação, considerando os dois lados da mudança.

A evolução gera um calendário somente na consulta, sem inserir semanas artificiais. Lacunas e semanas sem resposta ficam NULL; resposta válida sem contas é zero. Coletas canceladas são excluídas por padrão e só aparecem mediante filtro explícito. Cada ponto financeiro é o retrato corrigido daquela semana, sem acumulação. A linha do tempo por conta percorre vínculos de origem e complementa por nome exato normalizado, sempre dentro do mesmo executivo; informa o tipo de associação e mudanças observadas. Nomes homônimos podem ser ambíguos. Correções administrativas atuais se refletem no histórico; a auditoria existente permanece como rastreabilidade das versões anteriores.

O resumo utiliza somente regras determinísticas: cobertura de respostas, quantidades, coleta aberta, falta de pares financeiros, ausência de informações financeiras, nomes sobrepostos, crescimento de contas travadas e falta da base anterior. Cobertura inferior a 80% gera aviso informativo, sem avaliação de desempenho ou inferência de causas.

### Filtros e paginação

Filtros relevantes persistem na URL: `ano` (ISO), `semana_id`, `executivo_id`, `categoria`, `janela=4|8|12` (padrão 8), `inicio` e `fim` (intervalo personalizado, no máximo 104 semanas), `canceladas=1`, `situacao_coleta`, `busca`, `pagina`, `tamanho=25|50|100`, `ordem` e `direcao=asc|desc`. O acompanhamento também aceita `busca_executivo` e `situacao=Respondido|Pendente|Dispensado`; a listagem de potenciais pode usar `valor=potencial|incremento|campanha` para excluir valores ausentes.

A seleção automática prioriza a aberta, depois a coleta operacional mais recente já iniciada; não seleciona uma futura. Uma programada pode ser selecionada explicitamente. A janela padrão termina na semana selecionada; somente o intervalo personalizado muda isso. Intervalos são agrupados pela segunda-feira ISO. Limpar filtros restaura os padrões. Busca por conta usa substring normalizada, parametrizada, sem transformar caracteres SQL em comandos. Ordenação aceita apenas uma lista fechada, sempre com ID como desempate. O histórico usa LIMIT/OFFSET no servidor, 25 registros inicialmente; o frontend nunca recebe todo o histórico.

### Endpoints e estrutura

Todos abaixo são GET e possuem prefixo `/api`:

| Caminho | Conteúdo |
| --- | --- |
| `/dashboard/comercial` | Semana, indicadores, finanças, preenchimento, evolução, resumo, top 5 e primeira página do comparativo |
| `/dashboard/executivos` | Acompanhamento paginado e filtrável |
| `/dashboard/comparativo` | Comparativo paginado |
| `/historico` | Registros paginados |
| `/historico/filtros` | Anos, semanas e executivos permitidos |
| `/historico/semanas/:id` | Visão analítica de uma semana |
| `/historico/contas/:id` | Linha do tempo paginada, tipo de associação e alterações |

O antigo GET `/dashboard` mantém suas contagens administrativas para compatibilidade com a gestão de executivos. Indicadores relacionados foram consolidados em uma resposta para evitar múltiplas requisições por seção. A autorização é revalidada antes da consulta em uma transação READ ONLY com snapshot REPEATABLE READ. A reconciliação de horários das semanas ocorre antes, seguindo as regras existentes, sem alterar respostas comerciais.

Arquivos da etapa: `backend/src/analytics/{filters,sql,comparison,service,routes}.ts`, `backend/test/analytics.test.ts`, `frontend/src/analytics/{model,components,Charts,Dashboard,History}.ts/tsx`, `frontend/src/analytics/analytics.css`. Integração em `backend/src/routes.ts`, `frontend/src/{App,layout,main}.tsx`, scripts em `backend/package.json`, dependência em `frontend/package.json` e `package-lock.json`. O dashboard provisório de `frontend/src/pages/Dashboard.tsx` foi substituído pelo módulo analítico.

A migration `0003_indices_analiticos.sql` cria a função imutável `radar_nome_normalizado` e índices de categoria/resposta, nome normalizado, vínculo de origem, executivo/semana do participante e data/ID da semana. Não cria tabela de indicadores nem duplica dados. Agregações ficam no PostgreSQL; o comparativo utiliza apenas duas semanas, limitado a 10.000 registros, e pede filtro de executivo quando ultrapassado, sem truncamento silencioso. Opções de semanas retornam até 200 itens mais recentes; selecionar um ano permite consultar anos mais antigos. Consultas por substring não usam busca fuzzy e podem exigir varredura dentro do recorte. EXPLAIN ANALYZE é exercitado na suíte isolada; volumes de produção maiores ainda exigem medição representativa.

Gráficos e telas são carregados por importação dinâmica. Requisições obsoletas são canceladas/descartadas pelo hook existente. Não há Redis, filas ou novos serviços. A comunicação continua pelo proxy `/api`, com cookies, CORS restrito, CSRF e mensagens de erro em português.

### Validação e dados fictícios

Execute na raiz (no PowerShell, use npm.cmd):

```text
npm run migrate
npm test
npm run test:integration
npm run typecheck
npm run lint
npm run build
npm run dev
```

A suíte de integração inclui as etapas 02, 03 e 04. `backend/test/analytics.test.ts` exige TEST_DATABASE_URL com banco terminado em `_test`, diferente de DATABASE_URL. Cada execução cria um schema aleatório independente, aplica migrations e insere apenas dados fictícios nesse schema; ele é preservado para inspeção. A suíte cobre permissões, SQL inválido, paginação, normalização, prioridade de associações, snapshot de participantes, contagens, precisão monetária, valores zero/ausentes, ISO, lacunas, cancelamento, alterações e HTTP real. Nenhuma semana ou resposta de teste é inserida no banco principal.

Para validar visualmente com contas fictícias, siga o ambiente separado descrito na etapa 03. Depois de criar duas semanas consecutivas e respostas distintas, acesse `/dashboard`, teste todos os filtros e abra os links dos cards, `/historico`, uma conta e uma semana. Crie usuários fictícios GESTOR e EXECUTIVO na cópia isolada para conferir a navegação e tente alterar o executivo pela URL. Confira 390, 768, 1280 e 1920 px, tooltips e paginação. Não copie dados corporativos para fixtures versionadas.

Nesta execução, a ferramenta de navegador retornou timeout; a inspeção visual nessas resoluções não foi concluída. O layout responsivo foi implementado, mas precisa de conferência manual. A base principal permanece sem semanas/respostas fictícias, portanto apresenta estados vazios até uma coleta operacional real. O reaproveitamento público continua desabilitado e sua decisão de implantação permanece pendente. O modo apresentação da etapa 05 está documentado a seguir.

## Etapa 05 — Modo apresentação

### Acesso e configuração

Acesse **http://localhost:5174/apresentacao** após o login ou use Iniciar apresentação no dashboard. O atalho leva a semana atualmente exibida, executivo, ano ISO, janela histórica e inclusão explícita de canceladas. A configuração permite escolher ano, semana, visão consolidada/individual, seções, evolução de 4/8/12 semanas, navegação manual/automática, intervalo de 5/10/15/20/30 segundos e repetição explícita. O padrão é manual, 15 segundos, sem repetição, evolução de 8 semanas e todas as seções.

A seleção automática reutiliza a regra analítica: aberta, depois a operacional mais recente já iniciada; nunca uma futura automaticamente. A seleção explícita permite programadas. Canceladas exigem inclusão explícita e permanecem identificadas em todos os slides. A prévia informa período, status, respostas, preenchimento e quantidade estimada de slides usando o mesmo gerador do player. Pelo menos uma seção é obrigatória. Restaurar configurações padrão limpa a seleção; as configurações não sensíveis ficam na URL. Não se persistem apresentações ou snapshots no banco, localStorage ou sessionStorage.

O player autenticado fica em **/apresentacao/exibir** e usa um layout independente, sem sidebar ou ações administrativas. A composição base tem 1600 × 900 (16:9), escala uniforme e margens neutras. Usa texto METRÓPOLES, tema escuro institucional e rodapé discreto. Em retrato, recomenda orientação horizontal sem bloquear o uso.

### Seções e paginação

Ordem fixa: capa, panorama comercial, oportunidades, contas travadas, potencial de investimento, novas contas no radar, panorama financeiro, evolução comercial, comparativo, resumo executivo, preenchimento e encerramento. Desmarcar uma seção não muda a ordem das demais.

Contas são ordenadas no backend por nome histórico do executivo, ID do executivo, ordem registrada e ID da conta. A resposta contém todas as contas das categorias selecionadas, sem reutilizar o limite de 25 registros do histórico. O gerador mede texto em Arial por canvas no navegador, calcula linhas e altura na composição base e distribui até quatro contas textuais ou três financeiras por slide, reduzindo essa quantidade quando o conteúdo exige. Observações extensas geram continuações numeradas, com nome e executivo repetidos. Espaços, quebras de linha e grafemas Unicode são preservados; não há reticências ou truncamento de observações. O orçamento de altura reserva espaço para a identificação de continuação.

Categorias vazias têm um slide informativo, distinguindo ausência de respostas de resposta válida sem contas. Comparativos apresentam um registro por slide, com classificação, executivo e campos alterados; detalhes comerciais e financeiros permanecem nas categorias selecionadas. Resumos são divididos por quantidade de linhas; a lista de pendentes também considera o comprimento dos nomes. A numeração global e a numeração interna de cada seção são regeneradas juntas. Somente o slide atual é renderizado.

### Controles e reprodução

Controles: primeiro/anterior/próximo/último, reproduzir/pausar, intervalo, repetir, atualizar dados, tela cheia e encerrar. Há contador Slide X de Y e progresso. Os controles desaparecem após quatro segundos sem interação e reaparecem com ponteiro, toque, teclado ou foco; continuam acessíveis por Tab.

| Tecla | Ação |
| --- | --- |
| →, Page Down, Espaço | Próximo slide |
| ←, Page Up | Slide anterior |
| Home / End | Primeiro / último |
| F | Alternar tela cheia |
| P | Pausar ou retomar reprodução |
| Esc | Saída nativa da tela cheia; fora dela, opção de encerramento |

Atalhos não interceptam campos, links, botões ou diálogos com interação própria; repetição automática da tecla é ignorada. Listeners e temporizadores são removidos na desmontagem. A reprodução usa um único timeout por transição, para no último slide e só repete quando solicitado. Fica pausada durante atualização, confirmação de encerramento, perda de visibilidade ou falha de autorização. Ao voltar de outra aba, o acesso é verificado; a reprodução não é retomada automaticamente.

A Fullscreen API só é solicitada pelo botão ou pela tecla F, em interação explícita. `fullscreenchange` acompanha a situação real. Falha ou ausência de suporte gera mensagem em português e mantém o modo imersivo, sem afirmar que a tela cheia foi ativada. ResizeObserver recalcula a escala após redimensionamento ou rotação. Transições respeitam prefers-reduced-motion.

### Snapshot, sessão e permissões

Cada início consulta um snapshot comercial consistente. Navegar ou reproduzir slides não dispara consultas comerciais. Atualizar dados pausa a reprodução, busca novamente a mesma semana, substitui o snapshot completo e preserva a página/seção quando possível. Uma seção que ficou menor retorna à primeira página disponível dela. O horário da consulta é exibido em America/Sao_Paulo, conforme o fuso da semana. Falha de atualização não apresenta dados antigos como novos.

ADMIN e GESTOR possuem visualização consolidada ou individual, sem botões de edição no player. EXECUTIVO é fixado no próprio vínculo no backend: contas, finanças, comparativos e preenchimento permanecem individuais; nenhuma lista da equipe é enviada. O endpoint exige sessão e rejeita tentativas de ampliar o escopo pela URL. Não há apresentação ou conteúdo comercial público.

Durante a exibição, `/auth/me` é consultado a cada 30 segundos e ao retornar à aba/janela, sem substituir os dados comerciais. Sessão expirada dispara o fluxo de autenticação existente e desmonta o player; mudança de perfil/vínculo descarta os dados e retorna à configuração. Falha de verificação oculta o conteúdo e pausa. O intervalo de 30 segundos é o limite normal de detecção de revogação enquanto a aba permanece ativa, sujeito à execução dos timers pelo navegador. Ao sair, requisições são abortadas e referências ao snapshot, listeners e timers são descartados.

### API, consistência e limites

Novo endpoint: **GET /api/apresentacao**. Query parameters: `ano`, `semana_id`, `executivo_id`, `janela=4|8|12`, `canceladas=0|1`, `secoes` (IDs separados por vírgula). IDs de seções: `capa,panorama,oportunidades,travadas,potencial,novas,financeiro,evolucao,comparativo,resumo,preenchimento,encerramento`. Parâmetros desconhecidos, seções inválidas/duplicadas e seleção vazia são rejeitados por Zod. Reprodução é configuração local do player e não é enviada à API.

O endpoint reutiliza `backend/src/analytics/`: mesma seleção de semana, agregações, preenchimento histórico, evolução, resumo e comparação com a semana ISO imediatamente anterior. A sessão é revalidada e todas as consultas do snapshot usam uma transação REPEATABLE READ READ ONLY, após a reconciliação de horários existente. Só os conjuntos necessários às seções selecionadas são retornados; evolução e comparativo não são consultados quando desmarcados, e os top 5 do dashboard não são calculados para a apresentação.

As fórmulas financeiras são as mesmas da etapa 04: somas NUMERIC, incremento apenas para pares completos, NULL distinto de zero e campanhas separadas de valores mensais. A interface usa a formatação BigInt existente. Potencial não é receita contratada; não há deduplicação financeira automática. Gráficos mantêm lacunas sem conectar pontos e marcam coletas abertas com asterisco/aviso parcial. Legenda, eixos e pontos são visíveis sem depender de tooltip.

Limites explícitos por consulta: até **10.000 contas** nas categorias selecionadas, até **10.000 participantes** e **8 MiB de JSON**. Ao exceder, a API responde 413 com orientação para selecionar um executivo ou menos seções; não devolve as primeiras contas fingindo completude. O comparativo preserva seu limite de 10.000 registros entre duas semanas e informa indisponibilidade/refinamento quando ultrapassado. O snapshot é entregue em uma única resposta limitada para garantir consistência e evitar páginas de consultas em momentos diferentes. Apresentações próximas desses limites podem exigir tempo de preparação e memória; escolha seções e escopos adequados à reunião.

Não foram adicionadas dependências, migrations, tabelas, exportações, serviços externos ou funcionalidades de e-mail. Rate limiting de 120 requisições por IP/minuto, cookies, CORS restrito, CSRF e mensagens de comunicação em português permanecem preservados.

### Estrutura e testes

Arquivos novos: `backend/src/presentation/service.ts`; `frontend/src/presentation/{model,slideBuilder,PresentationSetup,PresentationPlayer,PresentationControls,SlideLayout,SlideRenderer}.ts/tsx`, `presentation.css` e `slides/EvolutionSlide.tsx`; `backend/test/presentation.test.ts`. Integrações em `backend/src/analytics/{routes,service}.ts`, `backend/test/analytics.test.ts`, `backend/package.json`, `frontend/src/{App,layout}.tsx`, `frontend/src/analytics/{Dashboard.tsx,analytics.css}`. O resumo, cálculos e permissões analíticas não foram reimplementados no frontend.

Execute na raiz:

```text
npm test
npm run test:integration
npm run typecheck
npm run lint
npm run build
npm run dev
```

No PowerShell, use npm.cmd quando necessário. A suíte `presentation.test.ts` valida funções puras de configuração, ordem, paginação, observações longas/Unicode, preservação de contas, alturas, numeração, valores zero/ausentes, navegação, parada/repetição e preservação de seção. Os cenários adicionais de PostgreSQL em `analytics.test.ts` cobrem ADMIN/GESTOR/EXECUTIVO, terceiros, autenticação, seleção de seções, consistência financeira, conteúdo além de 25 registros, semanas vazias/canceladas, HTTP real e recusa explícita dos limites. Todos usam schemas aleatórios de TEST_DATABASE_URL; dados fictícios não são inseridos no banco principal.

Para validação manual, prepare uma cópia isolada conforme a etapa 03, com uma semana anterior e outra atual, usuários fictícios de cada perfil, mais de 25 contas e observações de até 5.000 caracteres. Na cópia:

1. Abra `/apresentacao`, confira a prévia, alterne consolidado/individual, desmarque seções e confirme que nenhuma conta selecionada foi omitida.
2. Inicie `/apresentacao/exibir`, confira os slides vazios e preenchidos, valores nulos/zero, campanhas separadas, nomes longos e continuações de observações.
3. Valide 390×844, 768×1024, 1280×720, 1366×768, 1920×1080 e 2560×1440. Confira bordas, rodapé, contraste, foco, gráficos e ausência de conteúdo fora do quadro.
4. Use setas, Page Up/Down, Espaço, Home/End, F, P, Esc e Tab; confira saída nativa da tela cheia e fallback quando indisponível.
5. Teste reprodução em 5 segundos, pausa/retomada, parada final, repetição explícita, troca de aba e confirmação de encerramento.
6. Em outra aba da cópia isolada, corrija uma resposta. Os slides não devem mudar sozinhos; use Atualizar dados e confira a mesma seção e o novo horário.
7. Revogue a sessão de teste e confirme a interrupção na próxima verificação. Entre como EXECUTIVO e tente alterar executivo_id: a API deve rejeitar o acesso de terceiros.

A ferramenta de navegador voltou a retornar timeout nesta etapa. A inspeção visual nas seis resoluções e a operação real de teclado/tela cheia/reprodução no navegador permanecem pendentes; testes de funções puras e HTTP não substituem essa inspeção. O reaproveitamento no formulário geral continua indisponível; a Etapa 06 acrescenta uma opção individual cuja ativação depende de aprovação administrativa.

## Etapa 06 — Automação dos e-mails

### Estado seguro de entrega

O modo local permanece **DISABLED**, com SMTP, automação operacional e links individuais desativados. O formulário continua em **GERAL**. Nenhuma credencial SMTP foi inventada ou gravada em arquivos versionados. Nenhum e-mail real foi enviado; toda validação de envio usa transporte simulado, dados fictícios e schemas aleatórios no banco terminado em `_test`. O banco principal, os 11 executivos ativos, o administrador, sua senha e os dados corporativos foram preservados. Não houve implantação, commit, push ou avanço para a Etapa 07.

A migração `0004_automacao_emails.sql` adiciona `automacao_config`, `automacao_estado`, `autorizacoes_formulario`, `emails_fila`, `automacao_execucoes`, horários efetivos de disparo/lembrete, origem da semana, suspensão e bloqueio de mensagens por participante. Usa UUID, timestamptz, chaves estrangeiras compostas e índices para fila, leases, histórico e idempotência. O runner existente aplica cada arquivo uma vez e valida seu checksum; não recria o banco.

### Organização e dependências

- `backend/src/email/`: `config.ts` valida o ambiente e fornece apenas configuração pública; `transport.ts` integra Nodemailer e classifica erros; `templates.ts` gera HTML/texto; `crypto.ts` protege tokens temporários; `queue.ts` registra a outbox e reconcilia elegibilidade; `worker.ts` processa tarefas com lease persistente.
- `backend/src/automation/`: `service.ts` programa semanas, recupera tarefas e registra execuções; `runtime.ts` coordena ciclos e encerramento; `routes.ts` expõe controles ADMIN.
- `backend/src/radar/authorization.ts` e `individual-routes.ts`: autorização temporária restrita à semana e participante. `service.ts` e `routes.ts` reutilizam abertura, participantes, escrita, reaproveitamento e auditoria existentes.
- Integração em `backend/src/{app,routes,server}.ts`; testes novos em `backend/test/automation.test.ts`.
- `frontend/src/automation/{Automacao,Emails,WeekAutomation}.tsx`: monitoramento, configurações, histórico paginado, detalhes, reenvios, bloqueios e exceções. `pages/FormularioAutorizado.tsx` controla o modo individual; `pages/Formulario.tsx` preserva o modo geral e o executivo autenticado.
- Integrações em `App.tsx`, `layout.tsx`, `pages/{Configuracoes,Semanas}.tsx`, `radar/{AccountEditor.tsx,model.ts}` e `index.html`.
- Dependências adicionadas: `nodemailer` e `@types/nodemailer`; manifests e lockfile atualizados. Sem Redis, filas externas ou novo serviço obrigatório.

### Agendador e calendário

O processo normal iniciado por `npm run dev` ou `npm start -w backend` verifica tarefas no startup e a cada 60 segundos. O PostgreSQL é a fonte de verdade; o timer não carrega agendamentos em memória. Cada ciclo usa o lock transacional compartilhado com a administração. A criação verifica a semana ISO atual e a próxima, sem recriar semanas existentes/canceladas, alterar programas manuais ou criar coletas retroativas em massa. A referência comercial continua segunda–sexta mesmo em exceções de feriado. Transições ISO e fuso são calculados com Temporal.

O dia/horário/fuso vêm de `configuracoes`. Uma semana recém-programada recebe horários próprios; mudanças no padrão afetam somente semanas ainda não criadas. Alterações individuais são explícitas e auditadas. `Alterar horários` também desloca o disparo/lembrete; `Exceções da automação` permite definir abertura, disparo, lembrete, encerramento, suspensão e desativação do lembrete separadamente. Não há consulta automática a calendário de feriados.

O ciclo abre coletas elegíveis reutilizando o snapshot de participantes existente, enfileira solicitações individuais, enfileira lembretes só para pendentes e encerra a janela. SMTP incompleto não impede abertura, dashboard, formulário ou apresentação. Pausar a automação impede novos disparos; a validação de prazo continua no backend. No encerramento, solicitações/lembretes pendentes são cancelados e autorizações invalidadas, preservando respostas e histórico. Confirmações válidas podem ser processadas após o encerramento.

Recuperação: dentro da janela e antes do lembrete, processa a solicitação inicial pendente. Após o horário de lembrete, substitui solicitações ainda pendentes por apenas um lembrete por participante elegível. Um lembrete automático aguarda no mínimo 30 minutos após uma solicitação aceita. Após o prazo, não envia cobranças atrasadas. Uma tarefa sem início de envio e com lease abandonado há cinco minutos volta à fila; uma tarefa com envio iniciado fica **ENVIO_INDETERMINADO**. Reabertura não ressuscita tokens revogados nem repete chaves de disparos anteriores; o ADMIN pode solicitar novo envio manual.

### Fila, confirmação e confiabilidade

Uma tarefa por mensagem, destinatário e finalidade. Os endereços vêm exclusivamente do snapshot do participante e da configuração corporativa; formulários não aceitam e-mail de confirmação. O worker revalida prazo, suspensão, atividade do executivo, dispensa, bloqueio e existência de resposta antes de enviar. No modo TEST, substitui **todo** o envelope por `SMTP_TEST_RECIPIENTS` e remove CC original. TEST exige tanto a URL configurada quanto o banco efetivamente conectado terminando em `_test`; use somente dados fictícios nesse banco, nunca uma cópia de dados corporativos.

Chaves únicas cobrem solicitação por semana/participante, lembrete por semana/participante e confirmação por resposta. A reivindicação usa `FOR UPDATE SKIP LOCKED`; marca o início antes de liberar a transação para SMTP. Não mantém transação aberta durante a comunicação externa. Uma resposta e sua tarefa de confirmação são gravadas na mesma transação. Falha de SMTP não desfaz o preenchimento. Edição administrativa não cria confirmação automática adicional.

A confirmação referencia as versões originais das contas, preservadas pela edição administrativa existente, em vez de duplicar o conteúdo comercial na fila. Lista todas as contas, categorias vazias, observações e valores; distingue mensal atual, mensal potencial, incremento por par e campanha pontual. Não contém token. Templates usam estilos inline, HTML escapado, texto simples, sem scripts, fontes externas, tracking ou imagens externas. Compatibilidade real com Outlook/Gmail/mobile ainda requer teste autorizado nesses clientes.

Falhas transitórias anteriores à aceitação têm no máximo cinco tentativas, com intervalos de 5, 15, 30 e 60 minutos. Rejeição permanente não é repetida. Falha de autenticação SMTP bloqueia os disparos até correção e verificação administrativa bem-sucedida. Erro após possível aceitação ou aceitação parcial fica indeterminado e nunca é repetido automaticamente. SMTP não oferece entrega exatamente uma vez. **ENVIADO** significa aceito pelo servidor, não entregue à caixa de entrada. `message_id` estável permite investigar no provedor; um reenvio manual é uma nova tarefa auditada.

O ADMIN pode cancelar pendências, reenviar solicitações/lembretes/confirmar a resposta atual ou reprocessar falhas. A tela mostra executivo, destinatário, CC, semana, finalidade e situação, exige motivo e confirmação. Resultado indeterminado exige reconhecimento explícito de reconciliação e risco de duplicidade. A API fixa o destinatário, revalida elegibilidade e impede repetição da mesma solicitação manual. Não permite envio de cobrança em coleta fechada ou para respondido.

### Autorização individual e reaproveitamento

O caminho permanente é `/formulario`. **GERAL** mantém seleção de nome e não comprova identidade; não oferece consulta pública de respostas anteriores. **INDIVIDUAL** exige link válido ou sessão de EXECUTIVO vinculada ao próprio cadastro. O backend bloqueia o endpoint anônimo geral nesse modo; não basta esconder a seleção no frontend.

O link usa `/formulario#token=...`, com 256 bits aleatórios. O fragmento não é enviado ao servidor HTTP. A página captura o token em memória e remove a credencial da URL com `replaceState`, sem localStorage. O POST de troca valida o escopo e define cookie HttpOnly, SameSite=Lax, `Secure` em produção, com path `/api/public/radar` e expiração no encerramento. A tabela de autorização armazena apenas SHA-256. O token necessário para uma tentativa de e-mail fica temporariamente criptografado com AES-256-GCM, contexto da tarefa e chave externa ao banco; é removido quando deixa de ser necessário. Logs HTTP omitem query strings; respostas usam no-store e Referrer-Policy no-referrer. Não são adicionados scripts de terceiros ao formulário.

Abrir o link não consome a autorização. Ela é invalidada transacionalmente somente após resposta registrada, ou por prazo, revogação, suspensão/cancelamento, bloqueio, dispensa ou inativação. Uma nova emissão revoga autorizações anteriores do participante. Requisições concorrentes resultam em uma só resposta. APIs temporárias não aceitam IDs de outro executivo/semana e não retornam histórico de terceiros.

O formulário individual carrega a última resposta anterior do próprio executivo, inclusive com lacunas entre semanas, pelo mesmo serviço de reaproveitamento do acesso autenticado. Preserva origem, ordem, categorias, observações e valores. Permite revisar, mover categoria, editar, remover e adicionar; ao sair da categoria financeira, informa que os valores serão removidos do rascunho. Mantém o histórico intacto e exige confirmação explícita, inclusive para envio vazio.

Risco residual: posse do link concede acesso limitado; encaminhamento ou comprometimento da caixa de e-mail pode permitir preenchimento indevido e leitura da resposta anterior desse participante. Não equivale a autenticação forte. A ativação requer `INDIVIDUAL_LINKS_ENABLED=true`, chave válida e confirmação ADMIN do modo INDIVIDUAL. Essa decisão operacional permanece pendente; o sistema deve permanecer fora de produção até aprovação.

### Endpoints e permissões

Todos os caminhos abaixo têm prefixo `/api`. Controles de automação, SMTP, fila, participantes e exceções exigem ADMIN; GESTOR e EXECUTIVO não recebem acesso administrativo. CORS continua restrito à origem configurada, cookies e proteção CSRF continuam obrigatórios. A autorização temporária não concede sessão administrativa.

| Métodos | Caminho | Finalidade |
|---|---|---|
| GET | `/automacao` | Estado, indicadores, SMTP público e próximas semanas |
| PATCH | `/automacao/configuracao` | Pausar/retomar, lembrete, modo do formulário, com confirmação |
| POST | `/automacao/executar` | Ciclo manual sujeito a todas as regras e flags |
| GET | `/automacao/execucoes` | Logs paginados, 25 por página |
| GET | `/smtp/configuracao` | Configuração sem segredos |
| POST | `/smtp/verificar` | Verificação de conexão/TLS/autenticação, sem mensagem |
| POST | `/smtp/testar` | Enfileirar teste fictício para destinatários autorizados |
| GET | `/emails`, `/emails/:id` | Indicadores, filtros, histórico e detalhes seguros |
| POST | `/emails/:id/cancelar`, `/emails/:id/reprocessar` | Cancelamento e reprocessamento auditados |
| GET, POST, PATCH | `/participantes/:id/email` | Prévia, envio manual e bloqueio individual |
| PATCH | `/semanas/:id/automacao` | Horários e exceções administrativas |
| GET | `/public/radar/modo` | Modo operacional sem dados comerciais |
| POST | `/public/radar/autorizar` | Troca de token por cookie restrito |
| GET | `/public/radar/autorizacao` | Participante/semana autorizados e reaproveitamento próprio |
| POST | `/public/radar/resposta-autorizada` | Resposta única no escopo temporário |

Histórico aceita `pagina`, `semana_id`, `ano`, `executivo_id`, `tipo`, `status`, `origem`, `busca`, `inicio`, `fim`. Período usa datas inclusivas no fuso America/Sao_Paulo; paginação é no backend, 25 itens, ordenação estável por data e ID. Não retorna payload, lista de contas da confirmação, hash, token ou material criptografado. Logs operacionais não incluem observações comerciais.

### Configuração SMTP posterior — sem ativação nesta entrega

Preencha os parâmetros apenas após obter os dados do provedor autorizado. Não há pressuposto de Gmail ou Microsoft 365. Variáveis em `.env.example` são fictícias ou vazias:

- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_REQUIRE_TLS`: endpoint e TLS conforme provedor. Validação de certificado permanece obrigatória; LIVE exige TLS obrigatório.
- `SMTP_USER`, `SMTP_PASS`: autenticação no servidor/gerenciador de segredos; nunca no frontend ou Git.
- `SMTP_FROM_NAME`, `SMTP_FROM_EMAIL`, `SMTP_REPLY_TO`: remetente autorizado e resposta opcional.
- `SMTP_ENABLED=false`, `EMAIL_MODE=disabled`: padrões seguros. TEST é exclusivo do banco isolado; LIVE exige NODE_ENV=production e URL pública HTTPS.
- `PUBLIC_APP_URL`: origem pública do formulário; local `http://localhost:5174`.
- `SMTP_TEST_RECIPIENTS`: lista explícita de endereços aprovados para teste. A API não aceita um destinatário arbitrário.
- `AUTOMATION_ENABLED=false`: autorização do ambiente; ainda exige `habilitada=true` na configuração administrativa para operação automática.
- `INDIVIDUAL_LINKS_ENABLED=false` e `EMAIL_ENCRYPTION_KEY`: permissão e chave criptográfica para ativação individual futura. Gere 32 bytes aleatórios em Base64 por um canal seguro, mantenha fora do banco e do repositório. Alterar a chave com tarefas cifradas pendentes impede sua recuperação; pause, reconcilie/cancele e reemita de forma controlada.

Depois da configuração autorizada, use primeiro **Verificar conexão, sem enviar**. Somente com autorização de destinatários e ambiente apropriado use **Enviar mensagem fictícia de teste** e confira o resultado na fila. A aceitação pelo SMTP não comprova chegada à caixa de entrada. Ativar LIVE e habilitar automação é uma decisão posterior, não parte da execução destes testes. Referência de transporte: [Nodemailer SMTP](https://nodemailer.com/smtp) e [classificação de erros](https://nodemailer.com/errors).

### Retenção, limites e operação

Histórico de tarefas, autorizações e auditoria não são apagados automaticamente. Tokens cifrados são eliminados em estado terminal ou autorização inválida. Referências transitórias às versões originais da confirmação são limpas 30 dias após conclusão/cancelamento/falha definitiva; as contas e a auditoria originais permanecem nas tabelas comerciais. Após essa retenção, solicite reenvio da resposta atual pela tela do participante, em vez de tentar reconstruir confirmação antiga. Leases indeterminadas não voltam à fila por tempo decorrido. Planejar arquivamento/retenção do histórico com autorização corporativa antes do crescimento em produção; a aplicação pagina consultas e não faz expurgo de auditoria por conta própria.

O worker processa até 25 mensagens por ciclo, sequencialmente por instância, com timeouts SMTP de conexão/saudação de 10 segundos e socket de 15 segundos. Isso atende a operação atual de 11 executivos sem infraestrutura adicional; ciclos demorados não se sobrepõem na mesma instância. Várias instâncias compartilham locks e chaves. Entre a última validação transacional e o envio externo existe uma pequena janela inevitável de alteração de estado; SMTP e banco não oferecem transação distribuída. Não é possível recolher mensagem já aceita pelo provedor.

### Validação e uso local

Com PostgreSQL disponível em `55432`, execute na raiz:

```text
npm.cmd run migrate
npm.cmd test
npm.cmd run test:integration
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
npm.cmd run dev
```

`npm.cmd run test:integration` inclui todas as etapas anteriores e `automation.test.ts`. A nova suíte usa banco `_test`, schemas aleatórios, relógio controlado e transporte injetado; não abre conexão SMTP. Abrange criação atual/próxima, flags, concorrência, TEST sem CC original, criptografia, cookie, token não consumido por GET, escopo/reaproveitamento, envio único, invalidação, rollback da outbox, snapshot de confirmação, lembretes, indisponibilidade, retentativas, falha de autenticação, indeterminação, leases, elegibilidade, permissões, testes SMTP simulados, reenvio/cancelamento, feriado/suspensão, paginação/filtros, reabertura e HTTP real.

Validação HTTP local confirma `/api/health`, `/api/health/database`, login, `/api/auth/me` repetido com cookie, `/api/dashboard`, `/api/automacao` e preflight OPTIONS. A comunicação continua pelo proxy `/api`, sem prefixo duplicado. URL correta: **http://localhost:5174**. Telas: `/automacao`, `/emails`, `/configuracoes`, `/semanas` e `/formulario`; API direta em `http://127.0.0.1:3001/api`. Use sempre o mesmo hostname para a sessão local.

Para experimentar fluxos com dados fictícios, use somente uma instalação isolada conectada a um banco `_test`, sem copiar dados corporativos, configure TEST com destinatários aprovados ou transporte local e autorize flags apenas nessa instalação. A suíte automatizada já exercita os fluxos sem precisar habilitar nada no banco principal. No sistema principal, é possível navegar nas telas, verificar estados desativados e inspecionar configurações incompletas sem realizar disparos.

Pendências: dados e autorização do provedor SMTP, destinatários de teste, URL HTTPS definitiva e decisão formal sobre modo individual/ativação operacional. A ferramenta de navegador retornou timeout novamente na Etapa 06; inspeção visual responsiva e testes em clientes de e-mail reais permanecem pendentes. Não declarar entrega de e-mail ou revisão visual com base apenas em testes HTTP. Os servidores locais podem ficar disponíveis enquanto a sessão de execução permanecer ativa.

Resultado da validação em 25/11/2026: **8 testes gerais e 103 testes/agrupadores de integração aprovados** (78 anteriores + 25 da Etapa 06), sem falhas ou testes ignorados. Typecheck, lint e builds de frontend/backend aprovados; o carregamento sob demanda das novas telas mantém os chunks abaixo do alerta de 500 kB do Vite. Migração aplicada e runner reexecutável. HTTP: login 200, `/auth/me` repetido 200, dashboard 200, automação 200, logout 200 e sessão posterior 401; OPTIONS 204 com origem permitida `http://localhost:5174`; health/API/banco 200. Comparação SHA-256 dos registros e colunas originais antes/depois confirmou preservação integral, incluindo administrador e dados corporativos: 11 executivos ativos, zero semanas/respostas fictícias e zero e-mails no banco principal. Flags finais: DISABLED, SMTP desativado, automação desabilitada e formulário GERAL.

## Etapa 07 — versão candidata 1.0.0

Preparação local para homologação, sem implantação externa, commit, tag ou ativação operacional. Os resultados das etapas anteriores acima são registros históricos; a revisão visual automatizada passou a ser executada nesta etapa com Playwright/Chromium. SMTP, LIVE e automação real continuam desativados; o formulário principal permanece GERAL.

### Auditoria e correções

| Severidade | Achado | Correção / decisão |
|---|---|---|
| Alta, disponibilidade | `lazy()` era chamado antes da importação React ser inicializada; navegador exibia página vazia apesar de HTTP 200 | Declarações movidas após o import em `frontend/src/App.tsx`; autenticação e navegação verificadas no navegador |
| Alta, autorização | Identidade usada por operações podia ficar desatualizada entre preHandler e transação | Sessão/usuário revalidados sob lock; autorização de envio autenticado executada dentro da transação |
| Alta, implantação | Rede de produção podia colidir com rede automática e backend ocupar IP reservado ao proxy | Sub-rede configurável separada, IPs distintos e explícitos para backend/proxy; somente o IP do proxy é confiável |
| Média | Verificação após falha de rede apagava o erro do formulário | Feedback português preservado com rascunho e consulta de confirmação para evitar reenvio indevido |
| Média | Consultas analíticas adquiriam lock exclusivo e reconciliavam fila em toda leitura | Sincronização transacional somente quando há transição de semana vencida; snapshot REPEATABLE READ e revalidação da sessão mantidos |
| Média | Contraste de textos auxiliares e falta de título em templates HTML | Cores ajustadas, título escapado, movimento reduzido, rolagem da navegação e margens dos painéis |
| Média | Preparação operacional incompleta | Readiness com checksums, validação de ambiente de produção, logs sanitizados, encerramento gracioso, imagens e rotinas de backup |
| Residual | Formulário GERAL não comprova identidade | Comportamento preservado por exigência; modo individual exige decisão administrativa posterior |

Revisão inclui cookies HttpOnly/SameSite, Secure em produção, expiração e revogação, bcrypt, CSRF/Origin, CORS restrito, SQL parametrizado, escopo por executivo, limites de payload e brute force, links individuais, escaping, logs sem credenciais e proteção contra IP encaminhado forjado. Não equivale a pentest independente. Nenhuma migração adicional foi necessária: permanecem 0001–0004, com verificação de integridade.

Dependências de desenvolvimento adicionadas: `@playwright/test` e `@axe-core/playwright`; versões exatas no lockfile. Versão de aplicação 1.0.0 nos três manifests e lockfile. Arquivos principais criados: `backend/src/readiness.ts`, `backend/test/security.test.ts`, `backend/test/support/scenario.ts`, `e2e/radar.spec.ts`, `playwright.config.ts`, `scripts/e2e-server.ts`, `scripts/performance.ts`, `scripts/production-smoke.mjs`, `scripts/security-scan.mjs`, `scripts/backup.sh`, `scripts/backup-loop.sh`, `scripts/restore.sh`, `scripts/retention.py`, `scripts/monitor.sh`, Dockerfiles, `docker-compose.prod.yml`, `.env.production.example`, `.dockerignore`, configurações Nginx e `.github/workflows/ci.yml`. Modificações principais: app/config/security/server, rotas radar/analytics/automação, runtime da automação, templates, App/Formulario/Automacao frontend, CSS, manifests e este README.

### Testes reproduzíveis

No Windows, feche os servidores deste projeto antes de `npm.cmd ci`: o Vite pode manter a biblioteca nativa Lightning CSS aberta e provocar EPERM. Não remova arquivos manualmente para contornar esse bloqueio.

```text
npm.cmd ci
npm.cmd test
npm.cmd run test:integration
npm.cmd run test:security
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
npm.cmd audit
npm.cmd run security:scan
npx.cmd playwright install chromium
npm.cmd run test:e2e
npm.cmd run test:performance
```

E2E inicia API 3002 e Vite 5175, usa exclusivamente TEST_DATABASE_URL terminado em `_test`, schema aleatório, usuários fictícios, relógio controlado e transporte de e-mail em memória. Não habilita SMTP real. As suítes de integração/segurança também isolam schemas. Capturas, traces e relatórios ficam em `.test-artifacts/`, `test-results/` e `playwright-report/`, ignorados no Git. Não publicar traces operacionais reais, pois podem conter cookies e conteúdo de requisições.

Matriz E2E: login ADMIN/GESTOR/EXECUTIVO, logout, persistência, expiração/inativação, troca de senha fictícia; CRUD e proteção do último administrador; quatro categorias e valores; falha de rede e duplicidade; formulário individual, reaproveitamento próprio, token expirado/uso único; resposta vazia explícita; dashboard/histórico e acesso direto; encerramento/reabertura/dispensa/cancelamento; apresentação, teclado, autoplay, refresh e fullscreen headless; automação simulada e três templates. Responsividade: 360×800, 390×844, 768×1024, 1024×768, 1280×720, 1366×768, 1920×1080, 2560×1440, em 11 telas. Axe executado no desktop e nos templates, com bloqueio de achados críticos/graves. A aprovação automática não declara conformidade WCAG completa: leitor de tela, navegação assistiva extensa, projetor/TV e clientes de e-mail reais ainda exigem homologação humana.

Desempenho usa 11 executivos, seis semanas, 536 contas na semana atual, ondas de 25/50 requisições concorrentes e 50 submissões concorrentes (11 distintas e 39 conflitos esperados). Não reduz dados, remove validações nem usa cache compartilhado entre perfis para atender metas. Relatório registra p95, erros, CPU, memória, conexões e plano SQL. É uma amostra local, não um SLA de produção; repetir na VPS aprovada com carga sustentada.

### Arquitetura de produção preparada

Internet HTTPS → Nginx estático + proxy `/api` → Fastify compilado → PostgreSQL privado. O frontend usa `/api` na mesma origem; não contém segredo de banco/SMTP. Apenas Nginx publica portas 80/443. Backend e banco não publicam portas. PostgreSQL usa volume persistente; builds multi-stage usam `npm ci`, runtime backend roda como `node`, frontend como `nginx`, sistema de arquivos somente leitura e privilégios reduzidos. Logs Docker têm rotação de 10 MiB × 3. Fixar digests aprovados das imagens base e registrar SBOM/varredura de imagens na liberação definitiva; tags de base recebem atualizações e não garantem identidade binária entre datas.

`/api/health` verifica processo; `/api/health/database` verifica conexão; `/api/health/ready` exige banco e todos os checksums das migrations. Ausência de SMTP não derruba a aplicação nem readiness. Shutdown SIGTERM/SIGINT interrompe novos ciclos, aguarda trabalho em andamento e fecha pool/servidor; limite 45 s, graça Compose 50 s. Mensagem cujo envio começou e perdeu confirmação fica indeterminada, sem repetição automática.

Copiar `.env.production.example` para arquivo protegido fora do Git. Definir senha forte única e URL com senha codificada, PUBLIC_HOST, PUBLIC_APP_URL HTTPS sem barra final, diretórios TLS/backup e IPs/sub-rede sem conflito. `PROXY_IP` é também TRUSTED_PROXIES, exclusivamente o endereço exato do Nginx; `BACKEND_IP` deve ser outro endereço da mesma sub-rede. Nunca usar trustProxy irrestrito. Nginx substitui cabeçalhos encaminhados recebidos do cliente. Configuração de produção recusa HTTP, origens divergentes e senha de banco ausente/fraca/de exemplo. Variáveis SMTP e flags continuam false/disabled até aprovação.

TLS exige `fullchain.pem` e `privkey.pem` legíveis somente pelos responsáveis e pelo UID/grupo do contêiner Nginx. Certificado público, DNS e renovação devem ser providenciados no domínio autorizado. O teste local usa certificado autoassinado exclusivamente em loopback; isso não valida um domínio público. Somente depois de HTTPS e renovação comprovados habilitar `HSTS_ENABLED=true`. CSP restringe scripts/conexões à origem; estilos inline são necessários ao layout e gráficos. HTTP redireciona para HTTPS; API preserva prefixo `/api`; rotas SPA funcionam por fallback. Não executar o servidor Vite em produção.

### Implantação, atualização e rollback — somente após autorização

1. Aprovar VPS/domínio, responsáveis, firewall, acesso SSH, destino externo de backup, retenção e guarda da chave age. Liberar 80/443 e SSH restrito; não expor 5432/3001.
2. Preparar `.env.production`, certificados, diretórios e permissões. Verificar ausência de segredos no Git. Registrar versão/digest e backup recuperável antes de alterações.
3. Validar configuração e construir as imagens; iniciar banco, aplicar migrações explicitamente e iniciar aplicação. Nunca apagar volumes ou recriar o banco para resolver falhas.

```sh
docker compose --env-file .env.production -f docker-compose.prod.yml config --quiet
docker compose --env-file .env.production -f docker-compose.prod.yml build
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --wait postgres
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm migrate
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --wait backend frontend
```

4. Validar HTTPS, readiness, login, cookie Secure, sessão persistente, permissões, dashboard/histórico e logs. Seeds de executivos/administrador só mediante revisão dos dados e autorização específica; nunca redefinir senha em atualização.
5. Atualização: backup e teste de restauração, revisão da compatibilidade das migrations, construção/identificação de nova imagem, migração controlada, substituição do backend/frontend, smoke tests e observação. Rollback de aplicação: retornar imagens anteriores somente se compatíveis com o schema atual. Não reverter migrations ou restaurar banco sobre dados atuais automaticamente; restauração implica decisão de recuperação, janela de perda e destino novo.

### Backup, recuperação e monitoramento

Backup lógico `pg_dump` custom, verificação de catálogo, criptografia age e SHA-256. A chave pública pode ficar no serviço; a privada deve ser guardada fora do host de aplicação e do Git, com acesso restrito e recuperação testada. O serviço opcional `backup` roda diariamente às 03h America/Sao_Paulo. Um backup manual é `docker compose --env-file .env.production -f docker-compose.prod.yml run --rm backup once`. Iniciar agendamento somente após configuração aprovada com `--profile backup up -d backup`.

Retenção GFS sugerida: 7 diários, 4 semanais, 3 mensais; desativada por padrão, requer `BACKUP_RETENTION_APPROVED=true`. Não confundir retenção de backup com exclusão de histórico corporativo. Cópia externa requer destino SSH aprovado, credencial/known_hosts protegidos e conectividade específica; scripts suportam `BACKUP_REMOTE_APPROVED`/`BACKUP_REMOTE`, mas a rede privada do Compose não concede saída automaticamente. Preparar integração de cópia no host ou rede controlada somente após aprovação. Sem cópia externa comprovada, a recuperação contra perda total do host está pendente.

`scripts/restore.sh` aceita apenas banco **novo** terminado em `_restore_test`, com RESTORE_ACK igual ao destino, arquivo cifrado/checksum válidos e AGE_IDENTITY_FILE. `createdb` falha se o banco já existe. Após importar, bloqueia automação/SMTP no banco, revoga sessões e autorizações e reconcilia envios iniciados como indeterminados. Não sobrescreve o banco principal. Validar migrations, contagens, valores financeiros, login, dashboard, histórico e apresentação antes de qualquer decisão de recuperação. RPO de 24 horas e RTO de 4 horas são objetivos propostos, dependentes de volume, host, cópia externa e ensaio operacional; não constituem garantia.

`scripts/production-smoke.mjs` exercita contêineres locais, certificados de teste, backup e restauração de dados fictícios; grava relatório em `.test-artifacts/production-smoke/report.json`. Encerra apenas seu próprio projeto Compose e preserva seus volumes. Nenhuma informação principal é copiada. Antes de repetir, confira portas 8087/8447 e sub-rede de teste disponíveis.

Monitorar readiness/5xx/latência, CPU/RAM/disco, conexões PostgreSQL, idade e cópia externa do backup. `scripts/monitor.sh` exige HTTPS, alerta em disco ≥85% e backup/cópia externa com mais de 25 h; deve ser conectado ao mecanismo de alerta aprovado. `/automacao` mostra último ciclo, próximo ciclo, último processamento, próxima tentativa e fila; alerta para ausência de ciclo >3 min ou mensagem atrasada >15 min quando habilitada. Logs estruturados registram falhas e conclusão dos ciclos, sem destinatários, conteúdo comercial, tokens ou senhas. Alertas externos, destinatários e escala de atendimento ainda precisam de definição. Não habilitar operação sem responsável por acompanhar falhas/indeterminações.

### CI e versionamento posterior

Workflow GitHub Actions preparado para PR e main: Node 24, PostgreSQL isolado, instalação limpa, migrations, testes gerais/integração/segurança/E2E/carga, typecheck, lint, build, auditoria e imagens. Permissão somente leitura, sem secrets de produção ou deploy automático; artefatos fictícios retidos sete dias. A execução remota depende de autorização para versionar/publicar o repositório e ainda não ocorreu.

O repositório local não tem commit inicial; os arquivos estão não rastreados. Nenhum commit, push, tag ou release foi realizado. Após aprovação, revisar `git status`, `npm.cmd run security:scan` e a lista explícita de arquivos; só então preparar commit e tag v1.0.0. Não usar inclusão indiscriminada de `.env`, dumps, arquivos `*.local.json`, chaves ou artefatos de teste. Comandos de commit/tag são ações futuras, não executadas nesta etapa.

### Evidências e limites da validação — 26/11/2026

Instalação limpa concluída com `npm.cmd ci` após encerrar os processos que bloqueavam Lightning CSS no Windows. Testes gerais: **8/8**; integração: **103/103** testes/agrupadores; segurança: **7/7** testes/agrupadores. Typecheck, lint e build aprovados. `npm.cmd audit`: **zero vulnerabilidades**, inclusive altas/críticas. Scanner de fontes, bundle e arquivos candidatos ao Git: zero segredos encontrados; não existe histórico de commits local para auditar. Isso não substitui análise de dependências das imagens, varredura independente ou revisão de segredos fora do repositório.

Builds Docker backend/frontend/backup aprovados. Compose e `nginx -t` aprovados, com backend e Nginx não root. Teste real de HTTPS local e cookies Secure/HttpOnly/SameSite, persistência, dashboard e rejeição de origem hostil aprovado. Backup cifrado, checksum, restauração em banco novo e retenção GFS em arquivos fictícios aprovados. Último ensaio: backup **2,316 s**, restauração **4,112 s**; contagens preservadas de 11 executivos fictícios, 11 respostas e 11 contas, total potencial **1.650,00**, auditoria e fila; login/readiness/dashboard/histórico/apresentação retornaram 200. Envios iniciados restaurados como indeterminados e automação bloqueada. Estes tempos medem um conjunto pequeno e não comprovam RTO para o volume futuro de produção.

| Cenário HTTP / p95 | Usual, 25 simultâneos | 536 contas, 25 simultâneos | 536 contas, 50 simultâneos |
|---|---:|---:|---:|
| Health | 101 ms | 17 ms | 34 ms |
| Health database | 103 ms | 19 ms | 28 ms |
| Dashboard comercial | 423 ms | 449 ms | 871 ms |
| Histórico | 105 ms | 96 ms | 183 ms |
| Apresentação completa | 282 ms | 1.187 ms | **2.721 ms** |

Foram 500 requisições HTTP medidas, **zero erros inesperados** na execução final. Submissões concorrentes adicionais: 50 solicitações, 11 criadas, 39 conflitos esperados, nenhuma perda/duplicidade. Host Windows, Node 22.20.0, Intel i7-13620H, 16 CPUs lógicas e 16 GiB RAM, PostgreSQL 16 em Docker; outros serviços locais podem consumir recursos. Pico RSS do processo de teste **255 MiB**, CPU usuário **5.906 ms**, medição total aproximadamente **7,96 s**; pool máximo 10. Valores são observações, não benchmarks controlados de VPS. A aquisição de conexão passou de 3 para 10 s para absorver rajadas sem encerrar pedidos antes de uma vaga; execução SQL continua limitada a 5 s. Um ensaio intermediário teve timeout de aquisição; não foi descartado como sucesso.

**Risco residual de desempenho, médio:** apresentação completa com 50 requisições simultâneas permanece acima de 1,5 s. O cenário usual atende a meta. Não houve truncamento de contas, redução de segurança nem cache entre perfis. Antes de liberar operação com essa simultaneidade, medir no host aprovado e dimensionar/otimizar a geração de apresentações; não anunciar atendimento à meta no estresse máximo.

A inspeção visual incluiu dashboard desktop, histórico mobile com observação extensa, slides e templates mobile/desktop. Textos de teste com `<script>` aparecem como texto, sem execução. Foram capturados 61 slides e 88 telas nas oito resoluções, além de seis capturas dos templates. Tabelas largas possuem rolagem interna; observações extensas podem produzir páginas altas. Não houve overflow horizontal da página na matriz. Achados de contraste e título foram corrigidos. Fullscreen foi exercitado em Chromium headless; validar projetor/tela física antes de reuniões. Entrega/renderização em Outlook/Gmail e leitores de tela reais continuam pendentes, pois nenhum e-mail foi enviado.

No banco principal, comparação SHA-256 de todos os registros das nove tabelas corporativas com o baseline confirmou preservação integral, incluindo senha hash do administrador. Permanecem **11 executivos ativos**, **1 administrador ativo**, zero semanas/respostas fictícias e zero e-mails. O login com a senha existente passou. Configuração efetiva: `EMAIL_MODE=disabled`, `SMTP_ENABLED=false`, `AUTOMATION_ENABLED=false`, autorização individual false, automação no banco false, formulário **GERAL**. Não houve redefinição de senha, ativação, envio real ou cópia de dados corporativos para testes.

HTTP local via Vite: `/`, `/api/health`, `/api/health/database`, `/api/health/ready`, login, `/api/auth/me` repetido e dashboard retornaram **200**. OPTIONS direto à API retornou **204**, origem `http://localhost:5174` e credenciais permitidas. Logout retornou 200 e uso posterior do cookie, 401. Frontend **http://localhost:5174**, API **http://127.0.0.1:3001/api**, PostgreSQL **55432**. O comando `npm.cmd run dev` inicia frontend/backend; os processos dependem de a sessão/máquina permanecer ativa.

### Checklist de homologação e liberação

- [x] Versão candidata 1.0.0, instalação por lockfile, verificações de código e dependências.
- [x] Autenticação, perfis, dados comerciais, formulários, histórico, apresentação e automação simulada preservados.
- [x] Testes de isolamento de dados, CSRF, escopo, revogação, injeção, tamanho e brute force.
- [x] Containers locais, Nginx/TLS de teste, backup cifrado e restauração em banco novo.
- [x] Dados principais e configurações operacionais preservados; nenhum envio real.
- [ ] Homologação manual pelo responsável usando os três perfis e cenários comerciais reais autorizados.
- [ ] Avaliar/aceitar ou resolver latência da apresentação com 50 acessos simultâneos no host final.
- [ ] Aprovar VPS, domínio, DNS, certificado público/renovação, firewall e responsáveis.
- [ ] Separar credenciais operacionais do banco da conta de bootstrap/superusuário antes de produção; conceder somente privilégios necessários e testar migrations com papel administrativo separado. O ensaio de recuperação usa credencial administrativa apenas no banco fictício isolado.
- [ ] Aprovar destino externo, chave de recuperação, retenção e ensaio de perda do host; validar RPO/RTO no volume esperado.
- [ ] Conectar monitoramento a alertas e responsáveis, testar falhas e escalonamento.
- [ ] Validar acessibilidade assistiva, projetor e clientes reais de e-mail.
- [ ] Configurar e aprovar SMTP, destinatários, remetente, autenticação do domínio e ativação posterior.
- [ ] Autorizar commit/tag/push, executar CI remoto e auditar imagens/digests da liberação.
- [ ] Autorizar implantação externa e ativação operacional em decisões separadas.

Classificação: **DESENVOLVIMENTO CONCLUÍDO COM PENDÊNCIAS**. A candidata está disponível para avaliação local; **não está homologada nem liberada para produção**. Permanecem a limitação de estresse descrita e as decisões/validações operacionais acima. Não foram encontrados defeitos críticos abertos na suíte executada, mas essa evidência não elimina riscos fora da cobertura.

Depois de autorização expressa, os comandos de versionamento sugeridos são:

```sh
# Revisar arquivos e resultados antes de executar; nenhum destes comandos foi aplicado.
git add .gitattributes .dockerignore .gitignore .env.example .env.production.example .github README.md backend database/migrations database/seeds/executivos.example.json docker-compose.yml docker-compose.prod.yml e2e eslint.config.js frontend infra package.json package-lock.json playwright.config.ts scripts
git diff --cached --stat
npm run security:scan
git commit -m "Prepare Radar Comercial 1.0.0 for homologation"
git tag -a v1.0.0 -m "Radar Comercial 1.0.0"
```

Push, publicação de release, implantação e habilitação LIVE permanecem ações futuras sujeitas à autorização. O README concentra procedimentos e relatório; evidências locais detalhadas estão nos diretórios ignorados indicados acima.

E2E final: **12 cenários validados**, incluindo reexecuções direcionadas. A execução completa teve 11 aprovados e uma falha de sincronização do teste de teclado; após aguardar a renderização e estabelecer o foco inicial, os três cenários de login/formulários foram reexecutados e aprovados. Essa reexecução também acrescentou 24 capturas: login, formulário geral preenchido e formulário individual nas oito resoluções. Axe não encontrou violações críticas/graves nesses estados; as 11 telas principais ficaram sem violações na seleção WCAG analisada. Total de capturas de telas da matriz: **112**, mais 61 slides e seis templates. Os testes com falha intermediária estão registrados nos logs locais; não são apresentados como uma execução única integralmente verde.

## Preparação GitHub e produção Vercel + VPS — escopo vigente

Esta seção substitui as propostas anteriores de hospedagem para a próxima implantação. A homologação LAN foi cancelada. O Compose all-in-one anterior continua disponível para ensaios isolados; **não é a configuração a instalar na VPS compartilhada**. Nenhum acesso SSH, deploy, alteração de Nginx remoto, firewall, DNS ou visibilidade do GitHub foi executado nesta preparação.

Arquitetura aprovada para preparação:

- Frontend: `https://radar-comercial.vercel.app`, projeto Vercel com **Root Directory na raiz do repositório**.
- URL pública dos formulários e origem CORS/CSRF: **`https://radar-comercial.vercel.app`**, sem barra final ou curingas.
- Navegador chama somente `/api`; `vercel.json` encaminha para `https://radar-comercial.duckdns.org/api/...`, sem duplicar o prefixo.
- API: VPS Hostinger, Nginx do host terminando HTTPS e encaminhando para **127.0.0.1:8070**.
- Compose específico: `docker-compose.vps.yml`, diretório futuro `/opt/radar-comercial`, projeto `radar-comercial-vps`, volume próprio `radar_data`. PostgreSQL 16 não publica porta alguma.
- Nginx específico: `infra/nginx/radar-vps.conf`. Adicionar como site separado; nunca substituir nginx.conf ou arquivos de outros sistemas. Certificado Let's Encrypt e renovação ainda precisam ser configurados/validados no host mediante autorização.

Na Vercel, definir `VITE_API_URL=/api` ou deixá-la ausente (padrão). Nunca colocar DATABASE_URL, senha SMTP, senha administrativa ou chave de criptografia nas variáveis `VITE_*`. Instalação `npm ci`, build `npm run build -w frontend`, saída `frontend/dist`. Cookies são emitidos sem Domain, com Path `/api` (ou subcaminho individual), HttpOnly/Secure/SameSite=Lax em produção; pelo proxy passam a pertencer à origem do frontend. Não mudar SameSite para None para contornar integração. O backend mantém exigência de Origin exata e X-Radar-CSRF em mutações. Previews Vercel com URLs diferentes não estão autorizados a consumir esta API; usar proteção de previews e ambiente isolado, sem ampliar CORS.

Referências consultadas: [rewrites externas da Vercel](https://vercel.com/docs/routing/rewrites) e [configuração de projeto](https://vercel.com/docs/project-configuration). O JSON foi validado contra as propriedades oficiais efetivamente utilizadas. O schema completo upstream mistura drafts em definições experimentais de functions que este projeto não usa; por isso não foi declarado como validado integralmente. Build/deploy real da Vercel e forwarding efetivo de cookies devem ser confirmados no ambiente publicado autorizado.

### Preparação do banco e runtime

Copiar `.env.vps.example` para arquivo protegido `.env.vps`, fora do Git. Senhas de bootstrap e aplicação devem ser fortes, distintas e geradas no ambiente autorizado. `DATABASE_URL` usa `radar_app` e a senha de aplicação codificada para URL; não usa o papel de bootstrap. O script `infra/postgres/init-app.sh` cria o papel de aplicação sem SUPERUSER, CREATEDB, CREATEROLE ou REPLICATION **somente na inicialização de volume novo**. Ele não transforma bancos existentes. A aplicação é proprietária de seu banco/schema para migrations; separar ainda o papel de migration do runtime é endurecimento posterior, sem conceder superusuário ao backend.

O ensaio `scripts/vps-smoke.mjs` inicializou um volume fictício local, executou todas as migrations com esse papel, confirmou readiness 200 e verificou todos os quatro privilégios especiais como false. Nenhum dado corporativo foi usado. Os volumes de ensaio foram preservados e os contêineres do próprio ensaio encerrados. Nenhuma porta do host foi publicada nesse ensaio.

Backend: filesystem somente leitura, usuário node, sem capabilities adicionais, memória 768 MiB/1 CPU, shutdown 50 s, reinício unless-stopped, healthcheck de processo/banco/checksums. PostgreSQL: volume exclusivo, memória 1 GiB/1 CPU, healthcheck e rede interna. Backup: perfil opt-in, memória 256 MiB, credencial da aplicação para leitura/dump. A restauração em banco novo exige papel de recuperação autorizado com CREATEDB, separado do runtime; o papel `radar_app` deliberadamente não pode criá-lo. Rotação de logs dos contêineres: 10 MiB × 3. Configurar rotação do log Nginx do site no host.

O Compose novo fixa **SMTP_ENABLED=false, EMAIL_MODE=disabled, AUTOMATION_ENABLED=false, INDIVIDUAL_LINKS_ENABLED=false** e não injeta credenciais SMTP locais. A configuração administrativa do banco também deve permanecer desativada. Não foi enviada mensagem nem alterada a credencial Gmail local. Ativação futura requer alteração revisada e autorização explícita, seguida de teste controlado.

Antes de iniciar na VPS, verificar capacidade disponível, porta 8070, sub-rede `10.204.80.0/24` e gateway `10.204.80.1` sem colisões. Ambos são configuráveis no arquivo de ambiente; TRUSTED_PROXIES recebe somente o gateway exato, nunca curinga ou toda a rede. Confirmar o endereço observado do Nginx ao atravessar o mapeamento Docker. O site sobrescreve X-Forwarded-For com o peer real, preservando a proteção contra IP forjado.

**Limitação a homologar:** o peer externo pode ser um IP de saída compartilhado da Vercel, agregando o rate limit de vários usuários. Não confiar em X-Forwarded-For arbitrário nem desabilitar o limite. Validar a cadeia real e, se necessário, implementar identidade de proxy autenticada/assinada antes de ajustar a chave de limitação. A preparação do Git não certifica comportamento de uma cadeia Vercel/Nginx ainda não publicada.

Sequência futura, apenas depois de autorização e revisão do host:

```sh
# Executar em /opt/radar-comercial, sem modificar outros projetos Docker.
docker compose --env-file .env.vps -f docker-compose.vps.yml config --quiet
docker compose --env-file .env.vps -f docker-compose.vps.yml build backend backup
docker compose --env-file .env.vps -f docker-compose.vps.yml up -d --wait postgres
docker compose --env-file .env.vps -f docker-compose.vps.yml run --rm migrate
docker compose --env-file .env.vps -f docker-compose.vps.yml up -d --wait backend
```

Não executar `down -v`, prune, reset ou seeds reais automáticos. Configurar primeiro o certificado do site de API; validar toda a configuração Nginx com `nginx -t` antes de reload. Não reiniciar indiscriminadamente serviços do host. Validar frontend → rewrite → HTTPS API → loopback 8070 → contêiner, health/readiness, login, cookie persistente, logout, CSRF, CORS e ausência de cache de respostas autenticadas. Backup externo e recuperação continuam pré-requisitos operacionais; não há cópia externa configurada/autorizada nesta etapa.

### Auditoria do conteúdo a publicar

Diagnóstico: branch local `main`, remote `origin` apontando para `https://github.com/DanielpinheiroH/radar-comercial`, nenhum commit inicial local e nenhuma referência de branch retornada por `git ls-remote`. Portanto, não havia histórico acessível para inspecionar nem divergência para resolver. Isso não certifica ausência de material em commits anteriormente removidos e inacessíveis.

A varredura comparou candidatos a publicação com segredos reais locais, senha extraída das URLs do banco, nomes/e-mails do cadastro local, padrões de chaves privadas e tokens; relatou apenas caminho/linha/tipo. Não encontrou esses valores no conteúdo candidato. `.env` contém configuração e credencial SMTP real e **deve permanecer exclusivamente local**. `database/seeds/executivos.local.json` contém dados pessoais e **não será publicado**. Logs, dumps, chaves, artefatos de teste, diretórios temporários e metadados `.vercel` também estão excluídos. O script específico do piloto LAN cancelado permanece local e ignorado. Nenhum arquivo foi apagado para preparar esta publicação.

`.gitignore` e `.dockerignore` foram ampliados; arquivos `.env.example`, `.env.production.example` e `.env.vps.example` contêm apenas exemplos/placeholders e URLs públicas aprovadas. O scanner também verifica o conteúdo já preparado no index. Antes deste staging não havia arquivos rastreados que exigissem remoção do index. Não foi necessária rotação de credenciais por exposição detectada, nem limpeza de histórico; qualquer descoberta posterior exige interromper publicação e revogar/substituir o segredo antes de remediar o histórico.

Recomenda-se tornar o repositório **privado antes da publicação**, por se tratar de aplicação corporativa interna. A visibilidade não foi alterada. Uma varredura sem achados não substitui revisão independente ou autorização da organização para publicar seu código.

Validações desta preparação: lint/typecheck/build frontend e backend aprovados; **8 testes gerais, 103 de integração e 7 de segurança aprovados**, sem testes ignorados. Auditoria npm: zero vulnerabilidades. Três configurações Compose válidas. Nginx do novo site validado com `nginx -t` em contêiner local, usando certificado fictício; não foi validado o certificado real da VPS. Ensaio de papel PostgreSQL/migrations/readiness/flags desativadas aprovado. Testes existentes não foram enfraquecidos nem modificados para obter aprovação. O backup/restauração da etapa anterior permanece documentado como evidência daquela etapa; E2E e carga foram repetidos no fechamento abaixo.

Arquivos específicos desta preparação: `.gitignore`, `.dockerignore`, `scripts/security-scan.mjs`, `README.md`; novos `.env.vps.example`, `vercel.json`, `docker-compose.vps.yml`, `infra/nginx/radar-vps.conf`, `infra/postgres/init-app.sh`, `scripts/vps-smoke.mjs`. O commit inicial incluirá também o código/testes/migrations/configurações seguros das etapas anteriores, manifests e lockfile; exclui dados locais e credenciais. Como não há commit-base, todo arquivo no staging é adição. A lista exata fica no index (`git diff --cached --name-only`) e na evidência local `.test-artifacts/release-staging-manifest.txt`.

Classificação desta auditoria de repositório: **APROVADO COM RESSALVAS**. Conteúdo seguro preparado para revisão, mas commit e push aguardam autorização. A classificação não autoriza implantação nem operação real. Pendências: repositório privado por decisão do responsável, aceite do diff, primeiro commit/push, execução remota do CI, homologação da cadeia de cookies e rate limits Vercel/Nginx, capacidade/rede da VPS, certificado/renovação, monitoramento, backup externo e recuperação. Permanece a ressalva de latência da apresentação sob carga extrema registrada anteriormente.

Mensagem de commit preparada, **não executada**: `feat: release Radar Comercial v1.0.0`. Não foram realizados commit, push, tag, deploy, acesso à VPS ou envio real de e-mail. A autorização deve distinguir publicação do código, implantação e ativação SMTP.

Complemento de logs para a VPS: carregar `infra/nginx/00-radar-log-format.conf` no contexto `http` antes do site dedicado (por exemplo, `/etc/nginx/conf.d/00-radar-log-format.conf`). O access log JSON usa `$uri`, sem query string/cookies/corpo. O error log do site fica em nível crítico para evitar registro automático da linha completa da requisição em erros de upstream; monitorar 5xx pelo access log e healthchecks. A combinação dos dois arquivos foi testada com `nginx -t` local. Configurar rotação de ambos os logs sem modificar a política dos outros sites.

Fechamento desta preparação: **12/12 cenários E2E aprovados em execução completa**, sem alteração de testes. O teste de carga também foi executado novamente: zero erros HTTP, 11 respostas persistidas e 39 conflitos esperados nas 50 submissões, sem perda ou duplicidade. A apresentação completa com 50 consultas simultâneas registrou p95 de **4,373 s** nesta máquina compartilhada, acima da meta de 1,5 s; a aprovação para publicar o código não declara essa meta atendida. A imagem `radar-backend:release-check` foi construída com sucesso, preservando as quatro migrations. O staging contém **130 arquivos** revisados; nenhum commit ou push foi criado.
A medição de estresse também excedeu a meta em apresentação com 25 concorrentes (**2,483 s**) e dashboard com 50 (**1,663 s**). O cenário usual atendeu às metas. Todos esses desvios permanecem registrados, sem redução de validações ou omissão de resultados.
